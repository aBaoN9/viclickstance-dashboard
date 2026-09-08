import { processingMembers } from "@/lib/project-personnel";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const activeRunStatuses = ["READY", "PROCESSING", "REVIEW", "RUNNING", "READY_FOR_ANNOTATION"];
const queryPageSize = 1000;
const inFilterChunkSize = 100;

function chunkValues<T>(values: T[], size = inFilterChunkSize) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}

async function getActiveRuns() {
  const rows: any[] = [];
  for (let from = 0; ; from += queryPageSize) {
    const { data, error } = await supabaseAdmin!
      .from("processing_runs")
      .select("id, run_code, collection_batch_id, raw_snapshot_id, handoff_type, run_sequence, input_count, assigned_processor_code, status, started_at, run_note")
      .in("status", activeRunStatuses)
      .not("collection_batch_id", "is", null)
      .order("started_at", { ascending: false })
      .range(from, from + queryPageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < queryPageSize) return rows;
  }
}

async function getCollectionBatches(batchIds: string[]) {
  const rows: any[] = [];
  for (const batchIdChunk of chunkValues(batchIds)) {
    const { data, error } = await supabaseAdmin!
      .from("collection_batches")
      .select("crawl_batch_id, project_batch_id, source_id, batch_month, project_category, assignee_code, target_count")
      .in("crawl_batch_id", batchIdChunk);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function getProjectBatches(projectBatchIds: string[]) {
  const rows: any[] = [];
  for (const projectBatchIdChunk of chunkValues(projectBatchIds)) {
    const { data, error } = await supabaseAdmin!
      .from("project_batches")
      .select("id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, deadline, status")
      .in("id", projectBatchIdChunk);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function getProcessedSampleStatuses(runIds: string[]) {
  const rows: Array<{ processing_run_id: string; sample_id: string; overall_status: string }> = [];
  for (const runIdChunk of chunkValues(runIds)) {
    for (let from = 0; ; from += queryPageSize) {
      const { data, error } = await supabaseAdmin!
        .from("processed_samples")
        .select("processing_run_id, sample_id, overall_status")
        .in("processing_run_id", runIdChunk)
        .order("processing_run_id")
        .order("sample_id")
        .range(from, from + queryPageSize - 1);
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
      if (!data || data.length < queryPageSize) break;
    }
  }
  return rows;
}


async function getActiveProcessors() {
  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);

  const processorUsers = (usersData.users ?? [])
    .map((user) => ({ id: user.id, code: user.email?.split("@")[0]?.toUpperCase() ?? "", email: user.email ?? null }))
    .filter((user) => /^P\d{2}$/.test(user.code));
  if (!processorUsers.length) return [];

  const { data: profiles, error: profilesError } = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .in("id", processorUsers.map((user) => user.id));
  if (profilesError) throw new Error(profilesError.message);

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return processorUsers
    .map((user) => ({ ...user, profile: profileById.get(user.id), roster: processingMembers.find((member) => member.code === user.code) }))
    .filter((user) => user.profile?.role === "PROCESSING_MEMBER" && user.profile?.is_active && user.roster)
    .map((user) => ({ ...user.roster!, name: user.profile?.full_name || user.roster!.name, email: user.email ?? user.roster!.email }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

function getProfileCode(fullName: string | null, email: string | null) {
  const nameCode = fullName?.match(/^[A-Z]\d{2}/)?.[0];
  const emailCode = email?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase();
  return nameCode ?? emailCode ?? null;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  let allRuns: any[] = [];
  let activeProcessors = [] as Awaited<ReturnType<typeof getActiveProcessors>>;
  try {
    [allRuns, activeProcessors] = await Promise.all([getActiveRuns(), getActiveProcessors()]);
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được batch xử lý." }, { status: 500 });
  }
  const profileCode = getProfileCode(auth.profile.full_name, auth.profile.email);
  const visibleRuns = auth.profile.role === "PROCESSING_MEMBER"
    ? allRuns.filter((run) => {
      const assignee = (run.assigned_processor_code ?? "").toUpperCase();
      return assignee === profileCode || (!assignee && run.status === "READY");
    })
    : allRuns;

  const batchIds = [...new Set(visibleRuns.map((run) => run.collection_batch_id).filter(Boolean))];
  let batches: any[] = [];
  try {
    batches = batchIds.length ? await getCollectionBatches(batchIds as string[]) : [];
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được batch thu thập liên quan." }, { status: 500 });
  }

  const batchMap = new Map(batches.map((batch) => [batch.crawl_batch_id, batch]));
  const sourceIds = [...new Set(batches.map((batch) => batch.source_id).filter(Boolean))];
  const { data: sourceStates, error: sourceStatesError } = sourceIds.length
    ? await supabaseAdmin!.from("official_sources").select("source_id, is_active").in("source_id", sourceIds)
    : { data: [], error: null };
  if (sourceStatesError) return Response.json({ success: false, message: sourceStatesError.message }, { status: 500 });
  const sourceStateMap = new Map((sourceStates ?? []).map((source) => [source.source_id, source.is_active !== false]));
  const projectBatchIds = [...new Set(batches.map((batch) => batch.project_batch_id).filter(Boolean))];
  let projectBatches: any[] = [];
  try {
    projectBatches = projectBatchIds.length ? await getProjectBatches(projectBatchIds as string[]) : [];
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được batch lớn liên quan." }, { status: 500 });
  }
  const projectBatchMap = new Map(projectBatches.map((batch) => [batch.id, batch]));
  let processedSampleStatuses: Array<{ processing_run_id: string; sample_id: string; overall_status: string }> = [];
  try {
    processedSampleStatuses = allRuns.length ? await getProcessedSampleStatuses(allRuns.map((run) => run.id)) : [];
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được thống kê xử lý." }, { status: 500 });
  }
  const countMap = new Map<string, { runId: string; valid: number; review: number; rejected: number }>();
  for (const sample of processedSampleStatuses) {
    const counts = countMap.get(sample.processing_run_id) ?? { runId: sample.processing_run_id, valid: 0, review: 0, rejected: 0 };
    if (sample.overall_status === "VALID") counts.valid += 1;
    else if (sample.overall_status === "REVIEW") counts.review += 1;
    else if (sample.overall_status === "REJECTED") counts.rejected += 1;
    countMap.set(sample.processing_run_id, counts);
  }
  const processorStats = processingMembers.filter((member) => member.availability === "Đang hoạt động").map((member) => {
    const memberRuns = allRuns.filter((run) => (run.assigned_processor_code ?? "").toUpperCase() === member.code);
    const heldRuns = memberRuns.filter((run) => run.status === "PROCESSING" || run.status === "RUNNING");
    const valid = memberRuns.reduce((sum, run) => sum + (countMap.get(run.id)?.valid ?? 0), 0);
    const review = memberRuns.reduce((sum, run) => sum + (countMap.get(run.id)?.review ?? 0), 0);
    const rejected = memberRuns.reduce((sum, run) => sum + (countMap.get(run.id)?.rejected ?? 0), 0);
    return {
      code: member.code,
      name: member.name,
      assigned: memberRuns.length,
      processing: heldRuns.length,
      heldBatches: heldRuns.length,
      heldRaw: heldRuns.reduce((sum, run) => sum + Number(run.input_count ?? 0), 0),
      submitted: memberRuns.filter((run) => run.status === "READY_FOR_ANNOTATION" || run.status === "PROCESSED").length,
      valid,
      review,
      rejected,
      processed: valid + review + rejected
    };
  });

  return Response.json({
    success: true,
    totalActiveRuns: allRuns.length,
    visibleRunCount: visibleRuns.length,
    processors: processingMembers.filter((member) => member.availability === "Đang hoạt động"),
    processorStats,
    assignments: visibleRuns.map((run) => {
      const batch = run.collection_batch_id ? batchMap.get(run.collection_batch_id) : null;
      const projectBatch = batch?.project_batch_id ? projectBatchMap.get(batch.project_batch_id) : null;
      const runCounts = countMap.get(run.id);
      return {
        id: run.run_code ?? run.id,
        processingRunId: run.id,
        runCode: run.run_code,
        rawBatch: run.run_code ?? run.id,
        collectionBatchId: run.collection_batch_id,
        projectBatchId: batch?.project_batch_id ?? null,
        projectBatchCode: projectBatch?.project_batch_code ?? batch?.project_batch_id ?? null,
        projectBatchTitle: projectBatch?.batch_title ?? null,
        projectBatchTarget: projectBatch?.target_count ?? null,
        projectBatchStatus: projectBatch?.status ?? null,
        projectBatchDeadline: projectBatch?.deadline ?? null,
        handoffType: run.handoff_type,
        runSequence: run.run_sequence,
        rawSnapshotId: run.raw_snapshot_id,
        assignee: run.assigned_processor_code ?? "",
        collector: batch?.assignee_code ?? "",
        input: run.input_count ?? 0,
        valid: runCounts?.valid ?? 0,
        review: runCounts?.review ?? 0,
        rejected: runCounts?.rejected ?? 0,
        status: run.status,
        source: batch?.source_id ?? "--",
        sourceActive: batch?.source_id ? sourceStateMap.get(batch.source_id) !== false : true,
        sourceSuspendedReason: batch?.source_id && sourceStateMap.get(batch.source_id) === false ? "Nguồn đang tạm dừng theo quyết định PM." : null,
        month: batch?.batch_month ?? "--",
        category: batch?.project_category ?? "--",
        target: batch?.target_count ?? 0
      };
    })
  });
}

