import { z } from "zod";
import { after } from "next/server";
import { syncAssignmentDriveManifests } from "@/lib/assignment-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";
import { ensureCollectionRawDriveStructure, findDriveFileByPath, isGoogleDriveConfigured, trashDriveFile, uploadDeletedBatchBackupToDrive } from "@/lib/google-drive";
import { logOperationalEvent } from "@/lib/operations";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { OFFICIAL_SOURCE_ID_PATTERN, officialSourceById, sourceCategoryAllowed, sourceMatchesGuide } from "@/lib/viclickstance-schema";

type Stage = "COLLECTION" | "PROCESSING" | "ANNOTATION";

export const runtime = "nodejs";
export const maxDuration = 300;

type MemberChoice = {
  code: string;
  profileId: string | null;
};

const POSTGREST_FILTER_CHUNK_SIZE = 50;

const createBatchSchema = z.object({
  totalTarget: z.number().int().min(1).max(15000),
  sourceIds: z.array(z.string().regex(OFFICIAL_SOURCE_ID_PATTERN)).min(1).max(10),
  categoryCodes: z.array(z.string().min(1).max(64)).min(1).max(10),
  monthStart: z.string().regex(/^\d{4}-\d{2}$/),
  monthEnd: z.string().regex(/^\d{4}-\d{2}$/),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  collectors: z.array(z.string().regex(/^C\d{2}$/i)).min(1).max(4),
  processors: z.array(z.string().regex(/^P\d{2}$/i)).min(1).max(4),
  annotators: z.array(z.string().regex(/^A\d{2}$/i)).min(1).max(7),
  note: z.string().trim().max(500).optional()
});

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean)));
}

function chunkValues<T>(values: T[], size = POSTGREST_FILTER_CHUNK_SIZE) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function buildMonthRange(startMonth: string, endMonth: string) {
  const [startYear, startIndex] = startMonth.split("-").map(Number);
  const [endYear, endIndex] = endMonth.split("-").map(Number);
  const startDate = new Date(startYear, startIndex - 1, 1);
  const endDate = new Date(endYear, endIndex - 1, 1);
  if (!startYear || !startIndex || !endYear || !endIndex || startDate > endDate) return [];
  const months: string[] = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate && months.length < 12) {
    months.push(cursor.getFullYear() + "-" + String(cursor.getMonth() + 1).padStart(2, "0"));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function splitRange(total: number, codes: MemberChoice[], startAt = 1) {
  if (!codes.length || total <= 0) return [];
  const base = Math.floor(total / codes.length);
  let start = startAt;
  return codes.map((member, index) => {
    const count = index === codes.length - 1 ? total - base * (codes.length - 1) : base;
    const end = start + Math.max(0, count) - 1;
    const range = { ...member, rangeStart: start, rangeEnd: end, target: Math.max(0, count) };
    start = end + 1;
    return range;
  }).filter((range) => range.target > 0);
}

function batchPrefix(sourceId: string, month: string, category: string) {
  return `COL_${sourceId}_${month.replace("-", "")}_${category}`;
}


function rawSequenceKey(sourceId: string, month: string) {
  return `${sourceId}:${month.replace("-", "")}`;
}

function rawSequenceFromId(rawId: string) {
  const match = rawId.match(/^VCS_(SRC(?:0[1-9]|1[0-2]))_(\d{6})_(\d{5})$/);
  if (!match) return null;
  return { key: `${match[1]}:${match[2]}`, sequence: Number(match[3]) };
}

function maxRawSequences(rows: Array<{ raw_id: string }>) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const parsed = rawSequenceFromId(row.raw_id);
    if (!parsed) continue;
    map.set(parsed.key, Math.max(map.get(parsed.key) ?? 0, parsed.sequence));
  }
  return map;
}

function maxAssignedSequences(rows: Array<{ source_id: string; batch_month: string; range_end: number | null }>) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = rawSequenceKey(row.source_id, row.batch_month);
    const sequence = Number(row.range_end ?? 0);
    if (!Number.isFinite(sequence) || sequence <= 0) continue;
    map.set(key, Math.max(map.get(key) ?? 0, sequence));
  }
  return map;
}

function mergeSequenceMax(...maps: Array<Map<string, number>>) {
  const merged = new Map<string, number>();
  for (const map of maps) {
    for (const [key, value] of map) merged.set(key, Math.max(merged.get(key) ?? 0, value));
  }
  return merged;
}
function nextBatchNumber(existingIds: string[], prefix: string) {
  const usedNumbers = existingIds
    .map((id) => id.match(new RegExp(`^${prefix}_B(\\d+)$`))?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number)
    .filter((value) => Number.isInteger(value) && value > 0);
  return Math.max(0, ...usedNumbers) + 1;
}

function nextProjectBatchCode(existingCodes: string[]) {
  const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const prefix = `VCS_BATCH_${today}_`;
  const usedNumbers = existingCodes
    .map((code) => code.match(new RegExp(`^${prefix}(\\d+)$`))?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number);
  return `${prefix}${String(Math.max(0, ...usedNumbers) + 1).padStart(3, "0")}`;
}

async function getActiveMembers(rolePrefix: "C" | "P" | "A", selectedCodes: string[]) {
  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const selected = new Set(selectedCodes.map((code) => code.toUpperCase()));
  const users = usersData.users
    .map((user) => ({ id: user.id, email: user.email ?? null, code: user.email?.split("@")[0]?.toUpperCase() ?? "" }))
    .filter((user) => user.code.startsWith(rolePrefix) && selected.has(user.code));
  if (!users.length) return [];

  const { data: profiles, error: profilesError } = await supabaseAdmin!
    .from("profiles")
    .select("id, role, is_active")
    .in("id", users.map((user) => user.id));
  if (profilesError) throw new Error(profilesError.message);

  const expectedRole = rolePrefix === "C" ? "COLLECTION_MEMBER" : rolePrefix === "P" ? "PROCESSING_MEMBER" : "ANNOTATION_MEMBER";
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return users
    .filter((user) => {
      const profile = profileById.get(user.id);
      return profile?.is_active && profile.role === expectedRole;
    })
    .map((user) => ({ code: user.code, profileId: user.id }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

function stageFolder(projectBatchCode: string, stage: Stage, memberCode: string) {
  return `00_Project_Management/Assignment_Batches/${projectBatchCode}/${stage}/${memberCode}`;
}

function stageManifest(projectBatchCode: string, stage: Stage, memberCode: string) {
  const root = stageFolder(projectBatchCode, stage, memberCode);
  const driveSync = { status: "PENDING", queuedAt: new Date().toISOString() };
  if (stage === "COLLECTION") {
    return {
      folder: root,
      guideBasis: "01 - Data Collection Guideline",
      expectedOutputs: ["assignment_scope.csv"],
      files: [`${root}/assignment_scope.csv`],
      driveSync
    };
  }
  if (stage === "PROCESSING") {
    return {
      folder: root,
      guideBasis: "02 - Data Processing Guideline",
      expectedOutputs: ["raw snapshot", "schema reports", "quality reports", "dedup report", "master_annotation_ready.csv", "hidden metadata"],
      files: [
        `${root}/01_Raw_Snapshot/raw_snapshot_manifest.csv`,
        `${root}/02_Schema_Validation/schema_reports/schema_validation_report.csv`,
        `${root}/03_Metadata_Normalization/metadata_normalized.csv`,
        `${root}/04_Text_Quality/text_quality_reports/text_quality_report.csv`,
        `${root}/05_Image_Processing/images_original_valid/`,
        `${root}/05_Image_Processing/images_standardized/`,
        `${root}/05_Image_Processing/images_for_annotation/`,
        `${root}/05_Image_Processing/invalid_images/`,
        `${root}/05_Image_Processing/image_reports/image_quality_report.csv`,
        `${root}/06_Deduplication/dedup_report.csv`,
        `${root}/07_Annotation_Ready/master_annotation_ready.csv`,
        `${root}/07_Annotation_Ready/pilot_batches/`,
        `${root}/07_Annotation_Ready/main_batches/`,
        `${root}/07_Annotation_Ready/hidden_metadata/annotation_hidden_metadata.csv`,
        `${root}/08_Processing_Logs/processing_issue_log.csv`
      ],
      driveSync
    };
  }
  return {
    folder: root,
    guideBasis: "03 - Annotation Guideline",
    expectedOutputs: ["annotation_assignments.csv", "annotation_drafts.csv", "annotation_submissions.csv", "annotation_decision_log.csv"],
    files: [`${root}/annotation_assignments.csv`, `${root}/annotation_drafts.csv`, `${root}/annotation_submissions.csv`, `${root}/annotation_decision_log.csv`],
    driveSync
  };
}

function csvEscape(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toBatchResponse(
  batch: any,
  assignments: any[] = [],
  collectionBatches: any[] = [],
  rawByCollectionBatch = new Map<string, any[]>(),
  processingRuns: any[] = [],
  processedByRun = new Map<string, any[]>()
) {
  const collectionBatchIds = new Set(collectionBatches.map((item) => item.crawl_batch_id));
  const batchProcessingRuns = processingRuns.filter((run) => collectionBatchIds.has(run.collection_batch_id));
  const processorCodes = Array.from(new Set([
    ...assignments.filter((assignment) => assignment.stage === "PROCESSING").map((assignment) => assignment.member_code),
    ...batchProcessingRuns.map((run) => run.assigned_processor_code)
  ].filter(Boolean))).sort();

  return {
    id: batch.id,
    code: batch.project_batch_code,
    title: batch.batch_title,
    target: batch.target_count,
    sourceIds: batch.source_ids ?? [],
    categoryCodes: batch.category_codes ?? [],
    monthStart: batch.month_start,
    monthEnd: batch.month_end,
    deadline: batch.deadline,
    status: batch.status,
    note: batch.note,
    createdAt: batch.created_at,
    assignments: assignments.map((assignment) => ({
      id: assignment.id,
      stage: assignment.stage,
      memberCode: assignment.member_code,
      rangeStart: assignment.range_start,
      rangeEnd: assignment.range_end,
      target: assignment.target_count ?? Math.max(0, assignment.range_end - assignment.range_start + 1),
      status: assignment.status,
      dueDate: assignment.due_date,
      folderPath: assignment.folder_path,
      fileManifest: assignment.file_manifest
    })),
    collectionBatches: collectionBatches.map((collectionBatch) => {
      const rawRows = rawByCollectionBatch.get(collectionBatch.crawl_batch_id) ?? [];
      const excludedRawRows = rawRows.filter((raw) => raw.page_status !== "valid" || String(raw.collection_note ?? "").includes("DQ_EXCLUDED:OUT_OF_SCOPE_MONTH"));
      const excludedRawIds = new Set(excludedRawRows.map((raw) => raw.raw_id));
      const eligibleRawRows = rawRows.filter((raw) => !excludedRawIds.has(raw.raw_id));
      return {
        id: collectionBatch.crawl_batch_id,
        sourceId: collectionBatch.source_id,
        month: collectionBatch.batch_month,
        category: collectionBatch.project_category,
        target: collectionBatch.target_count,
        assignee: collectionBatch.assignee_code,
        rangeStart: collectionBatch.range_start,
        rangeEnd: collectionBatch.range_end,
        status: collectionBatch.status,
        rawCount: eligibleRawRows.length,
        storedRawCount: rawRows.length,
        excludedRawCount: excludedRawRows.length,
        lastSavedAt: rawRows[0]?.created_at ?? null,
        recentRaw: eligibleRawRows.slice(0, 3).map((raw) => ({
          rawId: raw.raw_id,
          headline: raw.headline_raw,
          url: raw.article_url,
          createdAt: raw.created_at,
          collectorId: raw.collector_id
        }))
      };
    }),
    processingProgress: processorCodes.map((code) => {
      const runs = batchProcessingRuns.filter((run) => run.assigned_processor_code === code);
      const samples = Array.from(new Map(
        runs.flatMap((run) => processedByRun.get(run.id) ?? []).map((sample) => [sample.sample_id, sample])
      ).values());
      const plannedTarget = assignments
        .filter((assignment) => assignment.stage === "PROCESSING" && assignment.member_code === code)
        .reduce((sum, assignment) => sum + Number(assignment.target_count ?? 0), 0);
      const lastActivityAt = [
        ...samples.map((sample) => sample.created_at),
        ...runs.map((run) => run.completed_at ?? run.started_at)
      ].filter(Boolean).sort((left, right) => String(right).localeCompare(String(left)))[0] ?? null;

      return {
        code,
        plannedTarget,
        runCount: runs.length,
        activeRuns: runs.filter((run) => run.status === "PROCESSING").length,
        submittedRuns: runs.filter((run) => run.status === "READY_FOR_ANNOTATION").length,
        input: runs.reduce((sum, run) => sum + Number(run.input_count ?? 0), 0),
        processed: samples.length,
        valid: samples.filter((sample) => sample.overall_status === "VALID").length,
        review: samples.filter((sample) => sample.overall_status === "REVIEW").length,
        rejected: samples.filter((sample) => sample.overall_status === "REJECTED").length,
        lastActivityAt,
        runs: runs.map((run) => {
          const runSamples = processedByRun.get(run.id) ?? [];
          return {
            id: run.id,
            code: run.run_code,
            collectionBatchId: run.collection_batch_id,
            status: run.status,
            input: Number(run.input_count ?? 0),
            processed: runSamples.length,
            valid: runSamples.filter((sample) => sample.overall_status === "VALID").length,
            review: runSamples.filter((sample) => sample.overall_status === "REVIEW").length,
            rejected: runSamples.filter((sample) => sample.overall_status === "REJECTED").length
          };
        })
      };
    })
  };
}
export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;

  const profileCode = auth.profile.email?.split("@")[0]?.toUpperCase() ?? "";
  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  const { data: batches, error } = await supabaseAdmin!
    .from("project_batches")
    .select("id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, deadline, status, note, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return Response.json({ success: false, message: error.message }, { status: 500 });
  }

  if (!batches?.length) return Response.json({ success: true, batches: [] });

  const batchIds = batches.map((batch) => batch.id);
  const { data: assignments, error: assignmentError } = await supabaseAdmin!
    .from("batch_stage_assignments")
    .select("id, project_batch_id, stage, member_code, range_start, range_end, target_count, status, due_date, folder_path, file_manifest")
    .in("project_batch_id", batchIds)
    .order("stage")
    .order("range_start");
  if (assignmentError) return Response.json({ success: false, message: assignmentError.message }, { status: 500 });

  const visibleBatchIds = new Set(isManager ? batchIds : (assignments ?? []).filter((assignment) => assignment.member_code === profileCode).map((assignment) => assignment.project_batch_id));
  const visibleBatches = batches.filter((batch) => visibleBatchIds.has(batch.id));
  const visibleIds = visibleBatches.map((batch) => batch.id);

  const { data: collectionBatches, error: collectionError } = visibleIds.length ? await supabaseAdmin!
    .from("collection_batches")
    .select("crawl_batch_id, project_batch_id, source_id, batch_month, project_category, target_count, assignee_code, range_start, range_end, status")
    .in("project_batch_id", visibleIds)
    .order("crawl_batch_id") : { data: [], error: null };
  if (collectionError) return Response.json({ success: false, message: collectionError.message }, { status: 500 });

  const crawlBatchIds = Array.from(new Set((collectionBatches ?? []).map((batch: any) => batch.crawl_batch_id).filter(Boolean)));
  const rawArticles: any[] = [];
  const rawArticleResults = await Promise.all(chunkValues(crawlBatchIds).map((crawlBatchIdChunk) => supabaseAdmin!
    .from("raw_articles")
    .select("raw_id, crawl_batch_id, collector_id, headline_raw, article_url, page_status, collection_note, created_at")
    .in("crawl_batch_id", crawlBatchIdChunk)
    .order("created_at", { ascending: false })));
  for (const { data, error: rawError } of rawArticleResults) {
    if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });
    rawArticles.push(...(data ?? []));
  }
  rawArticles.sort((left, right) => String(right.created_at ?? "").localeCompare(String(left.created_at ?? "")));

  const rawByCollectionBatch = new Map<string, any[]>();
  for (const raw of rawArticles) {
    const rows = rawByCollectionBatch.get(raw.crawl_batch_id) ?? [];
    rows.push(raw);
    rawByCollectionBatch.set(raw.crawl_batch_id, rows);
  }

  const processingRuns: any[] = [];
  const processingRunResults = await Promise.all(chunkValues(crawlBatchIds).map((crawlBatchIdChunk) => supabaseAdmin!
    .from("processing_runs")
    .select("id, run_code, collection_batch_id, assigned_processor_code, status, input_count, started_at, completed_at")
    .in("collection_batch_id", crawlBatchIdChunk)));
  for (const { data, error: processingRunError } of processingRunResults) {
    if (processingRunError) return Response.json({ success: false, message: processingRunError.message }, { status: 500 });
    processingRuns.push(...(data ?? []));
  }

  const processingRunIds = Array.from(new Set(processingRuns.map((run: any) => run.id).filter(Boolean)));
  const processedSamples: any[] = [];
  const processedSampleResults = await Promise.all(chunkValues(processingRunIds).map((processingRunIdChunk) => supabaseAdmin!
    .from("processed_samples")
    .select("sample_id, processing_run_id, overall_status, created_at")
    .in("processing_run_id", processingRunIdChunk)));
  for (const { data, error: processedError } of processedSampleResults) {
    if (processedError) return Response.json({ success: false, message: processedError.message }, { status: 500 });
    processedSamples.push(...(data ?? []));
  }

  const processedByRun = new Map<string, any[]>();
  for (const sample of processedSamples) {
    const rows = processedByRun.get(sample.processing_run_id) ?? [];
    rows.push(sample);
    processedByRun.set(sample.processing_run_id, rows);
  }

  return Response.json({
    success: true,
    batches: visibleBatches.map((batch) => toBatchResponse(
      batch,
      (assignments ?? []).filter((assignment) => assignment.project_batch_id === batch.id),
      (collectionBatches ?? []).filter((collectionBatch: any) => collectionBatch.project_batch_id === batch.id),
      rawByCollectionBatch,
      processingRuns,
      processedByRun
    ))
  });
}
export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;

  const parsed = createBatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Thông tin batch chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const months = buildMonthRange(parsed.data.monthStart, parsed.data.monthEnd);
  if (!months.length) return Response.json({ success: false, message: "Khoảng tháng chưa hợp lệ." }, { status: 400 });

  const sourceIds = uniqueValues(parsed.data.sourceIds);
  const categoryCodes = uniqueValues(parsed.data.categoryCodes);

  const [collectors, processors, annotators] = await Promise.all([
    getActiveMembers("C", uniqueValues(parsed.data.collectors)),
    getActiveMembers("P", uniqueValues(parsed.data.processors)),
    getActiveMembers("A", uniqueValues(parsed.data.annotators))
  ]);

  if (!collectors.length || !processors.length || !annotators.length) {
    return Response.json({ success: false, message: "Cần chọn nhân sự đang bật cho cả 3 khâu." }, { status: 400 });
  }

  const [sourceResult, categoryResult, projectCodeResult, existingCollectionResult, existingRawResult] = await Promise.all([
    supabaseAdmin!.from("official_sources").select("source_id, source_name, source_domain, is_active").in("source_id", sourceIds),
    supabaseAdmin!.from("project_categories").select("project_category").in("project_category", categoryCodes),
    supabaseAdmin!.from("project_batches").select("project_batch_code"),
    supabaseAdmin!.from("collection_batches").select("crawl_batch_id, source_id, batch_month, range_end"),
    supabaseAdmin!.from("raw_articles").select("raw_id").in("source_id", sourceIds)
  ]);

  const validationError = sourceResult.error ?? categoryResult.error ?? projectCodeResult.error ?? existingCollectionResult.error ?? existingRawResult.error;
  if (validationError) return Response.json({ success: false, message: validationError.message }, { status: 500 });

  const activeSourceIds = new Set((sourceResult.data ?? []).filter((source) => source.is_active !== false).map((source) => source.source_id));
  const validCategoryCodes = new Set((categoryResult.data ?? []).map((category) => category.project_category));
  const validSources = sourceIds.filter((sourceId) => activeSourceIds.has(sourceId));
  const validCategories = categoryCodes.filter((category) => validCategoryCodes.has(category));
  if (!validSources.length || !validCategories.length) {
    return Response.json({ success: false, message: "Nguồn hoặc category chưa hợp lệ." }, { status: 400 });
  }

  const sourceRows = new Map((sourceResult.data ?? []).map((source) => [source.source_id, source]));
  const misalignedSources = validSources.flatMap((sourceId) => {
    const current = sourceRows.get(sourceId);
    const expected = officialSourceById(sourceId);
    if (!current || !expected || sourceMatchesGuide(sourceId, current.source_domain)) return [];
    return [{ sourceId, currentName: current.source_name, currentDomain: current.source_domain, expectedName: expected.name, expectedDomain: expected.domain }];
  });
  if (misalignedSources.length) {
    const detail = misalignedSources.map((source) => `${source.sourceId}: ${source.currentName} → ${source.expectedName}`).join(", ");
    return Response.json({
      success: false,
      message: `Chưa thể giao batch vì danh mục nguồn trên Supabase chưa khớp guide: ${detail}. Cần hoàn tất migration nguồn trước.`,
      code: "SOURCE_GUIDE_MISMATCH",
      sources: misalignedSources
    }, { status: 409 });
  }

  const projectBatchCode = nextProjectBatchCode((projectCodeResult.data ?? []).map((batch) => batch.project_batch_code));
  const title = `${projectBatchCode} - ${parsed.data.totalTarget} samples`;

  const { data: projectBatch, error: projectBatchError } = await supabaseAdmin!
    .from("project_batches")
    .insert({
      project_batch_code: projectBatchCode,
      batch_title: title,
      target_count: parsed.data.totalTarget,
      source_ids: validSources,
      category_codes: validCategories,
      month_start: parsed.data.monthStart,
      month_end: parsed.data.monthEnd,
      deadline: parsed.data.deadline,
      status: "ASSIGNED",
      created_by: auth.profile.id,
      note: parsed.data.note || null
    })
    .select("id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, deadline, status, note, created_at")
    .single();

  if (projectBatchError) return Response.json({ success: false, message: projectBatchError.message }, { status: 500 });

  const stageRows = ([
    ["COLLECTION", splitRange(parsed.data.totalTarget, collectors)],
    ["PROCESSING", splitRange(parsed.data.totalTarget, processors)],
    ["ANNOTATION", splitRange(parsed.data.totalTarget, annotators)]
  ] as const).flatMap(([stage, ranges]) => ranges.map((range) => ({
    project_batch_id: projectBatch.id,
    stage,
    member_code: range.code,
    member_profile_id: range.profileId,
    range_start: range.rangeStart,
    range_end: range.rangeEnd,
    status: "ASSIGNED",
    due_date: parsed.data.deadline,
    folder_path: stageFolder(projectBatchCode, stage, range.code),
    file_manifest: stageManifest(projectBatchCode, stage, range.code)
  })));

  const combos = months.flatMap((month) => validSources.flatMap((sourceId) => validCategories.filter((category) => sourceCategoryAllowed(sourceId, category)).map((category) => ({ month, sourceId, category }))));
  if (!combos.length) {
    return Response.json({ success: false, message: "Không có cặp nguồn-category phù hợp theo guide." }, { status: 400 });
  }
  const plannedCombos = combos.slice(0, Math.min(combos.length, parsed.data.totalTarget));
  const baseComboTarget = Math.floor(parsed.data.totalTarget / plannedCombos.length);
  let comboRemainder = parsed.data.totalTarget % plannedCombos.length;
  const existingCollectionIds = (existingCollectionResult.data ?? []).map((batch) => batch.crawl_batch_id);
  const rawSequenceMaxBySourceMonth = mergeSequenceMax(
    maxRawSequences(existingRawResult.data ?? []),
    maxAssignedSequences(existingCollectionResult.data ?? [])
  );
  const collectionRows = plannedCombos.flatMap((combo) => {
    const comboTarget = baseComboTarget + (comboRemainder > 0 ? 1 : 0);
    if (comboRemainder > 0) comboRemainder -= 1;
    const sequenceKey = rawSequenceKey(combo.sourceId, combo.month);
    const nextRawSequence = (rawSequenceMaxBySourceMonth.get(sequenceKey) ?? 0) + 1;
    const collectorRanges = splitRange(comboTarget, collectors, nextRawSequence);
    rawSequenceMaxBySourceMonth.set(sequenceKey, nextRawSequence + comboTarget - 1);
    return collectorRanges.map((range) => {
      const prefix = batchPrefix(combo.sourceId, combo.month, combo.category);
      const nextNumber = nextBatchNumber(existingCollectionIds, prefix);
      const collectionBatchId = `${prefix}_B${String(nextNumber).padStart(2, "0")}`;
      existingCollectionIds.push(collectionBatchId);
      return {
        crawl_batch_id: collectionBatchId,
        project_batch_id: projectBatch.id,
        source_id: combo.sourceId,
        batch_month: combo.month,
        project_category: combo.category,
        target_count: range.target,
        next_sequence: range.rangeStart,
        assignee_code: range.code,
        status: "OPEN",
        range_start: range.rangeStart,
        range_end: range.rangeEnd,
        batch_note: `project_batch=${projectBatchCode};stage=COLLECTION;deadline=${parsed.data.deadline}`
      };
    });
  });

  const [assignmentInsert, collectionInsert] = await Promise.all([
    supabaseAdmin!.from("batch_stage_assignments").insert(stageRows).select("id, project_batch_id, stage, member_code, range_start, range_end, target_count, status, due_date, folder_path, file_manifest"),
    supabaseAdmin!.from("collection_batches").insert(collectionRows).select("crawl_batch_id, source_id, batch_month, project_category, target_count, assignee_code, range_start, range_end, status")
  ]);

  if (assignmentInsert.error) return Response.json({ success: false, message: assignmentInsert.error.message }, { status: 500 });
  if (collectionInsert.error) return Response.json({ success: false, message: collectionInsert.error.message }, { status: 500 });

  const responseAssignments = assignmentInsert.data ?? [];
  let driveMessage = "";
  if (isGoogleDriveConfigured() && responseAssignments.length) {
    const collectionRowsForDrive = [...collectionRows];
    after(async () => {
      try {
        const rawStructures = new Map<string, { sourceId: string; month: string; sourceName?: string }>();
        for (const collectionBatch of collectionRowsForDrive) {
          const key = `${collectionBatch.source_id}:${collectionBatch.batch_month}`;
          if (!rawStructures.has(key)) {
            rawStructures.set(key, {
              sourceId: collectionBatch.source_id,
              month: collectionBatch.batch_month,
              sourceName: officialSourceById(collectionBatch.source_id)?.name
            });
          }
        }
        for (const structureChunk of chunkValues(Array.from(rawStructures.values()), 3)) {
          await Promise.all(structureChunk.map((structure) => ensureCollectionRawDriveStructure(structure)));
        }

        const result = await syncAssignmentDriveManifests({ batchId: projectBatch.id, missingOnly: true, concurrency: 3 });
        await logOperationalEvent({
          requestId: `assignment-drive:${projectBatch.id}:${Date.now()}`,
          severity: result.failed ? "WARNING" : "INFO",
          area: "DRIVE",
          action: "ASSIGNMENT_BATCH_BACKGROUND_SYNC",
          status: result.failed ? "PARTIAL" : "SUCCESS",
          message: `Đồng bộ nền batch ${projectBatchCode}: ${result.summary.ready}/${result.summary.total} thư mục sẵn sàng.`,
          profile: auth.profile,
          batchId: projectBatch.id,
          details: { attempted: result.attempted, succeeded: result.succeeded, failed: result.failed }
        });
      } catch (error) {
        console.error("Assignment batch Drive sync failed", { projectBatchCode, error });
      }
    });
    driveMessage = " Batch đã lưu; Drive đang khởi tạo trong nền và sẽ tự tiếp tục nếu bị gián đoạn.";
  }

  return Response.json({
    success: true,
    message: `Đã giao batch ${projectBatchCode}.${driveMessage}`,
    batch: toBatchResponse(projectBatch, responseAssignments, collectionInsert.data ?? [])
  });
}


async function uploadDeletedBatchBackupToSupabaseStorage(input: {
  batchCode: string;
  deletedBy: string;
  retentionDays: number;
  backup: Record<string, unknown>;
}) {
  const bucket = "batch-delete-backups";
  const deletedAt = new Date();
  const dateKey = deletedAt.toISOString().slice(0, 19).replaceAll(":", "").replace("T", "_");
  const expiresAt = new Date(deletedAt.getTime() + input.retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const folder = `${input.batchCode}_${dateKey}`;
  const manifest = {
    batch_code: input.batchCode,
    deleted_by: input.deletedBy,
    deleted_at: deletedAt.toISOString(),
    retention_days: input.retentionDays,
    expires_at: expiresAt,
    storage: "supabase",
    note: "Force-delete backup fallback when Google Drive backup is unavailable."
  };

  const bucketList = await supabaseAdmin!.storage.listBuckets();
  if (bucketList.error) throw new Error(bucketList.error.message);
  if (!bucketList.data.some((item) => item.name === bucket)) {
    const created = await supabaseAdmin!.storage.createBucket(bucket, { public: false });
    if (created.error) throw new Error(created.error.message);
  }

  const manifestUpload = await supabaseAdmin!.storage
    .from(bucket)
    .upload(`${folder}/backup_manifest.json`, JSON.stringify(manifest, null, 2), { contentType: "application/json", upsert: true });
  if (manifestUpload.error) throw new Error(manifestUpload.error.message);

  const backupUpload = await supabaseAdmin!.storage
    .from(bucket)
    .upload(`${folder}/batch_backup.json`, JSON.stringify(input.backup, null, 2), { contentType: "application/json", upsert: true });
  if (backupUpload.error) throw new Error(backupUpload.error.message);

  return { bucket, folder, manifest };
}
function parentFolderPath(folderPath: string) {
  const parts = folderPath.split("/").map((part) => part.trim()).filter(Boolean);
  parts.pop();
  return parts.join("/");
}

function driveDeleteParentPaths(folderPath: string) {
  const parent = parentFolderPath(folderPath);
  const paths = new Set<string>();
  if (parent) paths.add(parent);
  const parts = folderPath.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts[0] === "00_Project_Management" && parts[1] === "Assignment_Batches" && parts[2]) {
    paths.add(parts.slice(0, 3).join("/"));
  }
  return Array.from(paths);
}

async function driveFolderIdsFromAssignments(assignments: any[]) {
  const ids = new Set<string>();
  const parentPaths = new Set<string>();
  for (const assignment of assignments) {
    const manifestFolderId = assignment.file_manifest?.drive?.folderId;
    if (typeof manifestFolderId === "string" && manifestFolderId.length > 0) ids.add(manifestFolderId);

    const folderPath = assignment.folder_path;
    if (typeof folderPath !== "string" || folderPath.length === 0) continue;
    for (const path of driveDeleteParentPaths(folderPath)) parentPaths.add(path);
    if (!isGoogleDriveConfigured()) continue;
    try {
      const found = await findDriveFileByPath(folderPath);
      if (found?.id) ids.add(found.id);
    } catch {
      // Ignore lookup failures here; the delete response already reports Drive warnings later.
    }
  }

  if (isGoogleDriveConfigured()) {
    for (const path of parentPaths) {
      if (!path) continue;
      try {
        const found = await findDriveFileByPath(path);
        if (found?.id) ids.add(found.id);
      } catch {
        // Ignore lookup failures here; the delete response already reports Drive warnings later.
      }
    }
  }

  return Array.from(ids);
}

export async function DELETE(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;
  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  if (!isManager) return Response.json({ success: false, message: "Không có quyền xóa batch." }, { status: 403 });

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") ?? "";
  const mode = url.searchParams.get("mode") === "force" ? "force" : "safe";
  const confirmCode = url.searchParams.get("confirmCode") ?? "";
  const retentionDays = Number(url.searchParams.get("retentionDays") ?? "14");
  const safeRetentionDays = Number.isFinite(retentionDays) && retentionDays >= 7 && retentionDays <= 30 ? Math.floor(retentionDays) : 14;
  if (!batchId) return Response.json({ success: false, message: "Thiếu batchId." }, { status: 400 });

  const [batchResult, assignmentResult, collectionResult] = await Promise.all([
    supabaseAdmin!.from("project_batches").select("*").eq("id", batchId).maybeSingle(),
    supabaseAdmin!.from("batch_stage_assignments").select("*").eq("project_batch_id", batchId),
    supabaseAdmin!.from("collection_batches").select("*").eq("project_batch_id", batchId)
  ]);

  const loadError = batchResult.error ?? assignmentResult.error ?? collectionResult.error;
  if (loadError) return Response.json({ success: false, message: loadError.message }, { status: 500 });
  if (!batchResult.data) return Response.json({ success: false, message: "Không tìm thấy batch." }, { status: 404 });

  const batch = batchResult.data as any;
  if (mode === "force" && confirmCode.trim() !== batch.project_batch_code) {
    return Response.json({ success: false, message: `Nhập đúng mã batch ${batch.project_batch_code} để xác nhận xóa cưỡng bức.` }, { status: 400 });
  }

  const collectionBatches = collectionResult.data ?? [];
  const crawlBatchIds = collectionBatches.map((item: any) => item.crawl_batch_id).filter(Boolean);
  const driveFolderIds = await driveFolderIdsFromAssignments(assignmentResult.data ?? []);
  const driveWarnings: string[] = [];

  const { data: rawArticles, error: rawError } = crawlBatchIds.length
    ? await supabaseAdmin!.from("raw_articles").select("*").in("crawl_batch_id", crawlBatchIds)
    : { data: [], error: null };
  if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });
  const rawIds = (rawArticles ?? []).map((item: any) => item.raw_id).filter(Boolean);

  if (mode === "safe") {
    if (collectionBatches.some((item: any) => item.status !== "OPEN")) {
      return Response.json({ success: false, message: "Batch đã được thao tác. Dùng hủy batch hoặc xóa cưỡng bức có backup nếu thật sự cần." }, { status: 409 });
    }
    if (rawIds.length > 0) {
      return Response.json({ success: false, message: "Batch đã có dữ liệu thu thập nên không thể xóa thường." }, { status: 409 });
    }
  }

  const { data: imageManifest, error: imageError } = rawIds.length ? await supabaseAdmin!.from("image_manifest").select("*").in("raw_id", rawIds) : { data: [], error: null };
  if (imageError) return Response.json({ success: false, message: imageError.message }, { status: 500 });
  const { data: crawlLogs, error: crawlLogError } = rawIds.length ? await supabaseAdmin!.from("crawl_logs").select("*").in("raw_id", rawIds) : { data: [], error: null };
  if (crawlLogError) return Response.json({ success: false, message: crawlLogError.message }, { status: 500 });
  const { data: processingRuns, error: processingRunError } = crawlBatchIds.length ? await supabaseAdmin!.from("processing_runs").select("*").in("collection_batch_id", crawlBatchIds) : { data: [], error: null };
  if (processingRunError) return Response.json({ success: false, message: processingRunError.message }, { status: 500 });
  const processingRunIds = (processingRuns ?? []).map((item: any) => item.id).filter(Boolean);
  const rawSnapshotIds = Array.from(new Set((processingRuns ?? []).map((item: any) => item.raw_snapshot_id).filter(Boolean)));
  const { data: rawSnapshots, error: rawSnapshotError } = rawSnapshotIds.length
    ? await supabaseAdmin!.from("raw_snapshots").select("*").in("id", rawSnapshotIds)
    : { data: [], error: null };
  if (rawSnapshotError) return Response.json({ success: false, message: rawSnapshotError.message }, { status: 500 });
  const [processedByRaw, processedByRun] = await Promise.all([
    rawIds.length ? supabaseAdmin!.from("processed_samples").select("*").in("raw_id", rawIds) : Promise.resolve({ data: [], error: null }),
    processingRunIds.length ? supabaseAdmin!.from("processed_samples").select("*").in("processing_run_id", processingRunIds) : Promise.resolve({ data: [], error: null })
  ]);
  const processedError = processedByRaw.error ?? processedByRun.error;
  if (processedError) return Response.json({ success: false, message: processedError.message }, { status: 500 });
  const processedMap = new Map<string, any>();
  for (const sample of [...(processedByRaw.data ?? []), ...(processedByRun.data ?? [])]) processedMap.set(sample.sample_id, sample);
  const processedSamples = Array.from(processedMap.values());
  const sampleIds = processedSamples.map((item: any) => item.sample_id).filter(Boolean);

  const [annotationAssignments, annotationDrafts, annotationSubmissions, qcReviews, conflictCases, finalRecords] = await Promise.all([
    sampleIds.length ? supabaseAdmin!.from("annotation_assignments").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null }),
    sampleIds.length ? supabaseAdmin!.from("annotation_drafts").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null }),
    sampleIds.length ? supabaseAdmin!.from("annotation_submissions").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null }),
    sampleIds.length ? supabaseAdmin!.from("qc_reviews").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null }),
    sampleIds.length ? supabaseAdmin!.from("conflict_cases").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null }),
    sampleIds.length ? supabaseAdmin!.from("final_dataset_records").select("*").in("sample_id", sampleIds) : Promise.resolve({ data: [], error: null })
  ]);
  const relatedError = annotationAssignments.error ?? annotationDrafts.error ?? annotationSubmissions.error ?? qcReviews.error ?? conflictCases.error ?? finalRecords.error;
  if (relatedError) return Response.json({ success: false, message: relatedError.message }, { status: 500 });

  let backupResult: Awaited<ReturnType<typeof uploadDeletedBatchBackupToDrive>> | null = null;
  let storageBackupResult: Awaited<ReturnType<typeof uploadDeletedBatchBackupToSupabaseStorage>> | null = null;
  let backupStorage: "drive" | "supabase" | null = null;
  let backupWarning = "";
  if (mode === "force") {
    const backup = {
      project_batch: batch,
      batch_stage_assignments: assignmentResult.data ?? [],
      collection_batches: collectionBatches,
      raw_articles: rawArticles ?? [],
      image_manifest: imageManifest ?? [],
      crawl_logs: crawlLogs ?? [],
      raw_snapshots: rawSnapshots ?? [],
      processing_runs: processingRuns ?? [],
      processed_samples: processedSamples ?? [],
      annotation_assignments: annotationAssignments.data ?? [],
      annotation_drafts: annotationDrafts.data ?? [],
      annotation_submissions: annotationSubmissions.data ?? [],
      qc_reviews: qcReviews.data ?? [],
      conflict_cases: conflictCases.data ?? [],
      final_dataset_records: finalRecords.data ?? []
    };
    try {
      backupResult = await uploadDeletedBatchBackupToDrive({
        batchCode: batch.project_batch_code,
        deletedBy: auth.profile.id,
        retentionDays: safeRetentionDays,
        backup
      });
      backupStorage = "drive";
    } catch (error) {
      backupWarning = `Backup Drive không khả dụng, đã chuyển sang Supabase Storage: ${error instanceof Error ? error.message : "unknown error"}`;
      try {
        storageBackupResult = await uploadDeletedBatchBackupToSupabaseStorage({
          batchCode: batch.project_batch_code,
          deletedBy: auth.profile.id,
          retentionDays: safeRetentionDays,
          backup
        });
        backupStorage = "supabase";
      } catch (storageError) {
        return Response.json({ success: false, message: `Không tạo được backup nên chưa xóa: ${storageError instanceof Error ? storageError.message : "unknown error"}` }, { status: 500 });
      }
    }
  }

  if (sampleIds.length) {
    const finalDelete = await supabaseAdmin!.from("final_dataset_records").delete().in("sample_id", sampleIds);
    if (finalDelete.error) return Response.json({ success: false, message: finalDelete.error.message }, { status: 500 });
    const qcDelete = await supabaseAdmin!.from("qc_reviews").delete().in("sample_id", sampleIds);
    if (qcDelete.error) return Response.json({ success: false, message: qcDelete.error.message }, { status: 500 });
    const conflictDelete = await supabaseAdmin!.from("conflict_cases").delete().in("sample_id", sampleIds);
    if (conflictDelete.error) return Response.json({ success: false, message: conflictDelete.error.message }, { status: 500 });
    const annotationDelete = await supabaseAdmin!.from("annotation_assignments").delete().in("sample_id", sampleIds);
    if (annotationDelete.error) return Response.json({ success: false, message: annotationDelete.error.message }, { status: 500 });
    const processedDelete = await supabaseAdmin!.from("processed_samples").delete().in("sample_id", sampleIds);
    if (processedDelete.error) return Response.json({ success: false, message: processedDelete.error.message }, { status: 500 });
  }

  let deletedRawSnapshotCount = 0;
  if (processingRunIds.length) {
    const runDelete = await supabaseAdmin!.from("processing_runs").delete().in("id", processingRunIds);
    if (runDelete.error) return Response.json({ success: false, message: runDelete.error.message }, { status: 500 });
  }
  if (rawSnapshotIds.length) {
    const { data: remainingSnapshotReferences, error: remainingSnapshotError } = await supabaseAdmin!
      .from("processing_runs")
      .select("raw_snapshot_id")
      .in("raw_snapshot_id", rawSnapshotIds);
    if (remainingSnapshotError) return Response.json({ success: false, message: remainingSnapshotError.message }, { status: 500 });
    const referencedSnapshotIds = new Set((remainingSnapshotReferences ?? []).map((item: any) => item.raw_snapshot_id).filter(Boolean));
    const orphanSnapshotIds = rawSnapshotIds.filter((snapshotId) => !referencedSnapshotIds.has(snapshotId));
    if (orphanSnapshotIds.length) {
      const snapshotDelete = await supabaseAdmin!.from("raw_snapshots").delete().in("id", orphanSnapshotIds);
      if (snapshotDelete.error) return Response.json({ success: false, message: snapshotDelete.error.message }, { status: 500 });
      deletedRawSnapshotCount = orphanSnapshotIds.length;
    }
  }
  if (rawIds.length) {
    const crawlLogDelete = await supabaseAdmin!.from("crawl_logs").delete().in("raw_id", rawIds);
    if (crawlLogDelete.error) return Response.json({ success: false, message: crawlLogDelete.error.message }, { status: 500 });
    const imageManifestDelete = await supabaseAdmin!.from("image_manifest").delete().in("raw_id", rawIds);
    if (imageManifestDelete.error) return Response.json({ success: false, message: imageManifestDelete.error.message }, { status: 500 });
    const rawDelete = await supabaseAdmin!.from("raw_articles").delete().in("raw_id", rawIds);
    if (rawDelete.error) return Response.json({ success: false, message: rawDelete.error.message }, { status: 500 });
  }

  for (const folderId of driveFolderIds) {
    if (!isGoogleDriveConfigured()) break;
    try {
      await trashDriveFile(folderId);
    } catch (error) {
      driveWarnings.push(error instanceof Error ? error.message : "Không xóa được folder Drive.");
    }
  }

  const collectionDelete = await supabaseAdmin!.from("collection_batches").delete().eq("project_batch_id", batchId);
  if (collectionDelete.error) return Response.json({ success: false, message: collectionDelete.error.message }, { status: 500 });
  const batchDelete = await supabaseAdmin!.from("project_batches").delete().eq("id", batchId);
  if (batchDelete.error) return Response.json({ success: false, message: batchDelete.error.message }, { status: 500 });

  return Response.json({
    success: true,
    message: mode === "force" ? `Đã backup và xóa cưỡng bức batch ${batch.project_batch_code}.` : `Đã xóa batch ${batch.project_batch_code}.`,
    backup: backupStorage === "drive" && backupResult ? { storage: "drive", folderId: backupResult.folder.id, folderName: backupResult.folder.name, retentionDays: safeRetentionDays, expiresAt: backupResult.manifest.expires_at } : backupStorage === "supabase" && storageBackupResult ? { storage: "supabase", bucket: storageBackupResult.bucket, folderName: storageBackupResult.folder, retentionDays: safeRetentionDays, expiresAt: storageBackupResult.manifest.expires_at } : null,
    backupWarning,
    deletedCounts: {
      collectionBatches: collectionBatches.length,
      rawArticles: rawIds.length,
      crawlLogs: (crawlLogs ?? []).length,
      rawSnapshots: deletedRawSnapshotCount,
      processingRuns: processingRunIds.length,
      processedSamples: sampleIds.length,
      annotationAssignments: (annotationAssignments.data ?? []).length,
      annotationSubmissions: (annotationSubmissions.data ?? []).length,
      finalRecords: (finalRecords.data ?? []).length
    },
    driveWarnings
  });
}




