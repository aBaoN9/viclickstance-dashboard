import { z } from "zod";
import { unstable_cache } from "next/cache";
import { after } from "next/server";
import { requireApiProfile } from "@/lib/api-auth";
import { elapsedMs, enqueueRetryJob, errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { annotationMembers } from "@/lib/project-personnel";
import { processRetryJobs } from "@/lib/retry-jobs";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 60;

const strategyKeys = ["HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI"] as const;

type StrategyKey = (typeof strategyKeys)[number];
type AssignmentRow = {
  id: string;
  annotation_batch_id: string;
  sample_id: string;
  annotator_id: string | null;
  status: string;
  assigned_at: string;
  due_at: string | null;
  submitted_at: string | null;
  assignment_note: string | null;
};

type ProcessedSample = {
  sample_id: string;
  headline_annotation: string;
  processing_run_id?: string | null;
  publish_month?: string | null;
};

type ManagerAssignmentRow = AssignmentRow & {
  annotatorCode: string;
  annotatorName: string | null;
  confidence: number | null;
  needsReview: boolean;
};

type ManagerSampleRow = {
  sampleId: string;
  headline: string;
  publishMonth: string | null;
  projectBatchId: string | null;
  projectBatchCode: string | null;
  projectBatchTitle: string | null;
  projectBatchMonthStart: string | null;
  projectBatchMonthEnd: string | null;
  requiredAnnotators: number;
};

const annotationPayloadSchema = z.object({
  assignmentId: z.string().uuid(),
  sampleId: z.string().min(1),
  clickbaitLabel: z.union([z.literal(0), z.literal(1)]),
  HED: z.union([z.literal(0), z.literal(1)]).default(0),
  BST: z.union([z.literal(0), z.literal(1)]).default(0),
  ATT: z.union([z.literal(0), z.literal(1)]).default(0),
  SLF: z.union([z.literal(0), z.literal(1)]).default(0),
  FSD: z.union([z.literal(0), z.literal(1)]).default(0),
  CGB: z.union([z.literal(0), z.literal(1)]).default(0),
  EI: z.union([z.literal(0), z.literal(1)]).default(0),
  clickbaitEvidence: z.string().optional().default(""),
  strategyEvidence: z.string().optional().default(""),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  needsReview: z.union([z.literal(0), z.literal(1)]).default(0),
  annotationNote: z.string().optional().default("")
});

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim-random"), actingMemberCode: z.string().regex(/^A\d{2}$/i).optional() }),
  z.object({ action: z.literal("save-draft"), payload: annotationPayloadSchema.partial({ clickbaitLabel: true, confidence: true }) }),
  z.object({ action: z.literal("submit"), payload: annotationPayloadSchema })
]);

type AnnotationActingProfile = { id: string; full_name: string | null };

function sampleHash(sampleId: string) {
  let hash = 2166136261;
  for (const char of sampleId) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function requiredAnnotators(sampleId: string) {
  return sampleHash(sampleId) % 5 === 0 ? 3 : 2;
}

function codeFromProfileName(name: string | null) {
  return name?.match(/^(A\d{2})\b/i)?.[1]?.toUpperCase() ?? null;
}

async function fetchAllRows(table: string, columns: string, configure?: (query: any) => any) {
  const rows: any[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let query: any = supabaseAdmin!.from(table).select(columns).range(from, from + pageSize - 1);
    if (configure) query = configure(query);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function splitEvidence(value: string) {
  return value.split(/[\n;|]+/).map((item) => item.trim()).filter(Boolean);
}

function evidenceAppearsInHeadline(headline: string, evidence: string) {
  const normalize = (value: string) => value.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi-VN");
  const normalizedHeadline = normalize(headline);
  return splitEvidence(evidence).every((span) => normalizedHeadline.includes(normalize(span)));
}

function normalizeAnnotationRow(row: any) {
  if (!row) return row;
  return {
    ...row,
    HED: row.HED ?? row.hed ?? 0,
    BST: row.BST ?? row.bst ?? 0,
    ATT: row.ATT ?? row.att ?? 0,
    SLF: row.SLF ?? row.slf ?? 0,
    FSD: row.FSD ?? row.fsd ?? 0,
    CGB: row.CGB ?? row.cgb ?? 0,
    EI: row.EI ?? row.ei ?? 0
  };
}

async function resolveActingAnnotator(actingMemberCode: string | null | undefined) {
  const code = actingMemberCode?.trim().toUpperCase();
  if (!code) throw new Error("Chọn tài khoản A01-A07 trước khi lấy mẫu random.");
  const member = annotationMembers.find((item) => item.code === code);
  if (!member) throw new Error("Mã nhân sự gán nhãn không hợp lệ.");

  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const user = usersData.users.find((item) => item.email?.toLowerCase() === member.email.toLowerCase());
  if (!user) throw new Error(`Chưa tìm thấy tài khoản Auth cho ${code} (${member.email}).`);

  const byId = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (byId.error) throw new Error(byId.error.message);
  if (byId.data?.is_active && byId.data.role === "ANNOTATION_MEMBER") return { id: byId.data.id, full_name: byId.data.full_name };

  const byName = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .ilike("full_name", `${code}%`)
    .limit(1)
    .maybeSingle();
  if (byName.error) throw new Error(byName.error.message);
  if (byName.data?.is_active && byName.data.role === "ANNOTATION_MEMBER") return { id: byName.data.id, full_name: byName.data.full_name };

  throw new Error(`Profile của ${code} chưa tồn tại, chưa bật, hoặc chưa có role ANNOTATION_MEMBER.`);
}

async function loadAssignments(profileId: string, isManagerView: boolean) {
  let query = supabaseAdmin!
    .from("annotation_assignments")
    .select("id, annotation_batch_id, sample_id, annotator_id, status, assigned_at, due_at, submitted_at, assignment_note")
    .order("assigned_at", { ascending: false })
    .limit(isManagerView ? 300 : 100);
  if (!isManagerView) query = query.eq("annotator_id", profileId);
  const { data: assignments, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (assignments ?? []) as AssignmentRow[];
  const sampleIds = [...new Set(rows.map((row) => row.sample_id))];
  const assignmentIds = rows.map((row) => row.id);
  const annotatorIds = [...new Set(rows.map((row) => row.annotator_id).filter(Boolean))] as string[];

  const [samplesResult, draftsResult, submissionsResult, profilesResult, usersResult] = await Promise.all([
    sampleIds.length
      ? supabaseAdmin!.from("processed_samples").select("sample_id, headline_annotation").in("sample_id", sampleIds)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabaseAdmin!.from("annotation_drafts").select("*").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabaseAdmin!.from("annotation_submissions").select("*").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    annotatorIds.length
      ? supabaseAdmin!.from("profiles").select("id, full_name").in("id", annotatorIds)
      : Promise.resolve({ data: [], error: null }),
    annotatorIds.length
      ? supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 })
      : Promise.resolve({ data: { users: [] }, error: null })
  ]);
  if (samplesResult.error) throw new Error(samplesResult.error.message);
  if (draftsResult.error) throw new Error(draftsResult.error.message);
  if (submissionsResult.error) throw new Error(submissionsResult.error.message);
  if (profilesResult.error) throw new Error(profilesResult.error.message);
  if (usersResult.error) throw new Error(usersResult.error.message);

  const sampleById = new Map(((samplesResult.data ?? []) as ProcessedSample[]).map((sample) => [sample.sample_id, sample]));
  const draftByAssignment = new Map((draftsResult.data ?? []).map((draft: any) => [draft.assignment_id, normalizeAnnotationRow(draft)]));
  const submissionByAssignment = new Map((submissionsResult.data ?? []).map((submission: any) => [submission.assignment_id, normalizeAnnotationRow(submission)]));
  const profileById = new Map((profilesResult.data ?? []).map((profile: any) => [profile.id, profile]));
  const emailById = new Map((usersResult.data.users ?? []).map((user) => [user.id, user.email ?? null]));

  return rows.map((row) => ({
    ...(() => {
      const annotator = row.annotator_id ? profileById.get(row.annotator_id) : null;
      const emailCode = emailById.get(row.annotator_id ?? "")?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase() ?? null;
      return { annotatorCode: codeFromProfileName(annotator?.full_name ?? null) ?? emailCode ?? "--", annotatorName: annotator?.full_name ?? null };
    })(),
    id: row.id,
    annotationBatchId: row.annotation_batch_id,
    sampleId: row.sample_id,
    headline: sampleById.get(row.sample_id)?.headline_annotation ?? "",
    annotatorId: row.annotator_id,
    status: row.status,
    assignedAt: row.assigned_at,
    dueAt: row.due_at,
    submittedAt: row.submitted_at,
    note: row.assignment_note,
    requiredAnnotators: requiredAnnotators(row.sample_id),
    draft: draftByAssignment.get(row.id) ?? null,
    submission: submissionByAssignment.get(row.id) ?? null
  }));
}

async function loadManagerOverview() {
  const [samples, assignments, submissions, runs, batches, projectBatches] = await Promise.all([
    fetchAllRows("processed_samples", "sample_id,headline_annotation,processing_run_id,publish_month", (query) => query.eq("overall_status", "VALID").order("sample_id", { ascending: true })),
    fetchAllRows("annotation_assignments", "id,annotation_batch_id,sample_id,annotator_id,status,assigned_at,due_at,submitted_at,assignment_note", (query) => query.order("assigned_at", { ascending: false })),
    fetchAllRows("annotation_submissions", "assignment_id,confidence,needs_review,submitted_at"),
    fetchAllRows("processing_runs", "id,collection_batch_id"),
    fetchAllRows("collection_batches", "crawl_batch_id,project_batch_id"),
    fetchAllRows("project_batches", "id,project_batch_code,batch_title,month_start,month_end,status")
  ]);

  const annotatorIds = [...new Set(assignments.map((row) => row.annotator_id).filter(Boolean))] as string[];
  const profilesResult = annotatorIds.length
    ? await supabaseAdmin!.from("profiles").select("id,full_name").in("id", annotatorIds)
    : { data: [], error: null };
  if (profilesResult.error) throw new Error(profilesResult.error.message);

  const runById = new Map(runs.map((row) => [row.id, row]));
  const batchById = new Map(batches.map((row) => [row.crawl_batch_id, row]));
  const projectBatchById = new Map(projectBatches.map((row) => [row.id, row]));
  const submissionByAssignment = new Map(submissions.map((row) => [row.assignment_id, row]));
  const profileById = new Map((profilesResult.data ?? []).map((profile: any) => [profile.id, profile]));

  const managerSamples: ManagerSampleRow[] = samples.map((sample) => {
    const run = runById.get(sample.processing_run_id ?? "");
    const batch = batchById.get(run?.collection_batch_id ?? "");
    const projectBatch = projectBatchById.get(batch?.project_batch_id ?? "");
    return {
      sampleId: sample.sample_id,
      headline: sample.headline_annotation ?? "",
      publishMonth: sample.publish_month ?? projectBatch?.month_start ?? null,
      projectBatchId: projectBatch?.id ?? null,
      projectBatchCode: projectBatch?.project_batch_code ?? null,
      projectBatchTitle: projectBatch?.batch_title ?? null,
      projectBatchMonthStart: projectBatch?.month_start ?? null,
      projectBatchMonthEnd: projectBatch?.month_end ?? null,
      requiredAnnotators: requiredAnnotators(sample.sample_id)
    };
  });

  const managerAssignments: ManagerAssignmentRow[] = assignments.map((row) => {
    const profile = row.annotator_id ? profileById.get(row.annotator_id) : null;
    const submission = submissionByAssignment.get(row.id);
    return {
      id: row.id,
      annotation_batch_id: row.annotation_batch_id,
      sample_id: row.sample_id,
      annotator_id: row.annotator_id,
      status: row.status,
      assigned_at: row.assigned_at,
      due_at: row.due_at,
      submitted_at: row.submitted_at ?? submission?.submitted_at ?? null,
      assignment_note: row.assignment_note,
      annotatorCode: codeFromProfileName(profile?.full_name ?? null) ?? "--",
      annotatorName: profile?.full_name ?? null,
      confidence: submission?.confidence == null ? null : Number(submission.confidence),
      needsReview: Number(submission?.needs_review ?? 0) === 1
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    samples: managerSamples,
    assignments: managerAssignments,
    projectBatches: projectBatches.map((row) => ({
      id: row.id,
      code: row.project_batch_code,
      title: row.batch_title,
      monthStart: row.month_start,
      monthEnd: row.month_end,
      status: row.status
    }))
  };
}

const loadCachedManagerOverview = unstable_cache(loadManagerOverview, ["annotation-manager-overview-v2"], { revalidate: 45 });

async function annotationStats(profileId: string, isManagerView: boolean) {
  const [readyResult, assignmentsResult, submissionsResult, notStartedResult, inProgressResult, reviewResult] = await Promise.all([
    supabaseAdmin!.from("processed_samples").select("sample_id", { count: "exact", head: true }).eq("overall_status", "VALID"),
    isManagerView
      ? supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true })
      : supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("annotator_id", profileId),
    isManagerView
      ? supabaseAdmin!.from("annotation_submissions").select("id", { count: "exact", head: true })
      : supabaseAdmin!.from("annotation_submissions").select("id, annotation_assignments!inner(annotator_id)", { count: "exact", head: true }).eq("annotation_assignments.annotator_id", profileId),
    isManagerView
      ? supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("status", "NOT_STARTED")
      : supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("annotator_id", profileId).eq("status", "NOT_STARTED"),
    isManagerView
      ? supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("status", "IN_PROGRESS")
      : supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("annotator_id", profileId).eq("status", "IN_PROGRESS"),
    isManagerView
      ? supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).in("status", ["SUBMITTED", "REVIEWED"])
      : supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("annotator_id", profileId).in("status", ["SUBMITTED", "REVIEWED"])
  ]);
  return {
    readySamples: readyResult.count ?? 0,
    assignments: assignmentsResult.count ?? 0,
    submitted: submissionsResult.count ?? 0,
    notStarted: notStartedResult.count ?? 0,
    inProgress: inProgressResult.count ?? 0,
    reviewQueue: reviewResult.count ?? 0
  };
}

type AtomicClaimResult = {
  success?: boolean;
  assignment_id?: string;
  message?: string;
};

async function claimRandomAssignment(profileId: string, profileName: string | null) {
  const { data, error } = await supabaseAdmin!.rpc("viclick_claim_random_annotation", {
    p_profile_id: profileId,
    p_profile_name: profileName
  });

  if (error) {
    throw new Error(error.message);
  }

  const result = (data ?? {}) as AtomicClaimResult;
  if (!result.success || !result.assignment_id) {
    throw new Error(result.message || "Không tìm được mẫu ngẫu nhiên phù hợp.");
  }
  return result.assignment_id;
}

async function assertAssignmentAccess(assignmentId: string, sampleId: string, profileId: string, isManagerView: boolean) {
  const { data, error } = await supabaseAdmin!
    .from("annotation_assignments")
    .select("id, sample_id, annotator_id")
    .eq("id", assignmentId)
    .eq("sample_id", sampleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Không tìm thấy assignment gán nhãn.");
  if (!isManagerView && data.annotator_id !== profileId) throw new Error("Tài khoản này không phụ trách assignment này.");

  const { data: sample, error: sampleError } = await supabaseAdmin!
    .from("processed_samples")
    .select("sample_id, headline_annotation, overall_status")
    .eq("sample_id", sampleId)
    .maybeSingle();
  if (sampleError) throw new Error(sampleError.message);
  if (!sample || sample.overall_status !== "VALID") throw new Error("Mẫu này chưa thuộc annotation-ready pool.");
  return sample as ProcessedSample & { overall_status: string };
}

function toDbPayload(payload: z.infer<typeof annotationPayloadSchema> | Partial<z.infer<typeof annotationPayloadSchema>>) {
  return {
    assignment_id: payload.assignmentId,
    sample_id: payload.sampleId,
    clickbait_label: payload.clickbaitLabel ?? null,
    hed: payload.HED ?? 0,
    bst: payload.BST ?? 0,
    att: payload.ATT ?? 0,
    slf: payload.SLF ?? 0,
    fsd: payload.FSD ?? 0,
    cgb: payload.CGB ?? 0,
    ei: payload.EI ?? 0,
    clickbait_evidence: payload.clickbaitEvidence ?? "",
    strategy_evidence: payload.strategyEvidence ?? "",
    confidence: payload.confidence ?? null,
    needs_review: payload.needsReview ?? 0,
    annotation_note: payload.annotationNote ?? ""
  };
}

function validateSubmission(payload: z.infer<typeof annotationPayloadSchema>, headline: string) {
  const positiveStrategies = strategyKeys.filter((key) => payload[key] === 1);
  if (payload.confidence === 1 && payload.needsReview !== 1) return "confidence = 1 thì needs_review phải bằng 1.";
  if (payload.clickbaitLabel === 1 && !payload.clickbaitEvidence.trim()) return "Clickbait = 1 thì phải có clickbait_evidence.";
  if (positiveStrategies.length && !payload.strategyEvidence.trim()) return "Có strategy = 1 thì phải có strategy_evidence.";
  if (payload.clickbaitEvidence.trim() && !evidenceAppearsInHeadline(headline, payload.clickbaitEvidence)) return "clickbait_evidence phải xuất hiện chính xác trong headline.";
  if (payload.strategyEvidence.trim() && !evidenceAppearsInHeadline(headline, payload.strategyEvidence)) return "strategy_evidence phải xuất hiện chính xác trong headline.";
  return null;
}

async function scheduleAnnotationDriveSync(assignmentId: string, parentRequestId: string) {
  const retryJob = await enqueueRetryJob({ jobType: "ANNOTATION_DRIVE", entityId: assignmentId, payload: { assignmentId } });
  if (!retryJob) {
    await logOperationalEvent({ requestId: `${parentRequestId}:queue`, severity: "ERROR", area: "DRIVE", action: "ANNOTATION_SYNC_QUEUE", status: "FAILED", message: "Không tạo được hàng chờ đồng bộ Drive cho assignment.", details: { assignmentId } });
    return;
  }
  after(async () => {
    try {
      await processRetryJobs(3);
    } catch (error) {
      await logOperationalEvent({ requestId: `${parentRequestId}:drive`, severity: "WARNING", area: "DRIVE", action: "ANNOTATION_SYNC_DISPATCH", status: "RETRY_QUEUED", message: errorMessage(error, "Chưa chạy được worker đồng bộ Drive."), details: { assignmentId } });
    }
  });
}

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "ANNOTATION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const isManagerView = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  try {
    const actingMemberCode = new URL(request.url).searchParams.get("actingMemberCode");
    const actingProfile = isManagerView && actingMemberCode ? await resolveActingAnnotator(actingMemberCode) : null;
    const scopedProfileId = actingProfile?.id ?? auth.profile.id;
    const scopedManagerView = isManagerView && !actingProfile;
    const [assignments, stats, managerOverview] = await Promise.all([
      scopedManagerView ? Promise.resolve([]) : loadAssignments(scopedProfileId, false),
      annotationStats(scopedProfileId, scopedManagerView),
      scopedManagerView ? loadCachedManagerOverview() : Promise.resolve(null)
    ]);
    return responseWithRequestId({ success: true, assignments, stats, managerOverview, actingMemberCode: actingMemberCode?.toUpperCase() ?? null, policy: { defaultAnnotators: 2, tripleAnnotationRate: 20, randomMode: true } }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tải được dữ liệu gán nhãn.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "ANNOTATION", action: "LOAD_ASSIGNMENTS", status: "FAILED", message, profile: auth.profile });
    return responseWithRequestId({ success: false, code: "ANNOTATION_LOAD_FAILED", message }, requestId, { status: 500 });
  }
}

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const startedAt = performance.now();
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "ANNOTATION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return responseWithRequestId({ success: false, code: "ANNOTATION_PAYLOAD_INVALID", message: "Thông tin gán nhãn chưa hợp lệ.", issues: parsed.error.flatten() }, requestId, { status: 400 });
  const isManagerView = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  try {
    if (parsed.data.action === "claim-random") {
      const actingProfile = isManagerView ? await resolveActingAnnotator(parsed.data.actingMemberCode) : null;
      const claimProfile = actingProfile ?? auth.profile;
      const assignmentId = await claimRandomAssignment(claimProfile.id, claimProfile.full_name);
      await scheduleAnnotationDriveSync(assignmentId, requestId);
      const actingMessage = actingProfile ? ` cho ${parsed.data.actingMemberCode?.toUpperCase()}` : "";
      await logOperationalEvent({ requestId, severity: "INFO", area: "ANNOTATION", action: "CLAIM_RANDOM", status: "SUCCESS", message: `Đã lấy assignment ${assignmentId}${actingMessage}.`, profile: claimProfile, durationMs: elapsedMs(startedAt), details: { assignmentId } });
      return responseWithRequestId({ success: true, assignmentId, message: `Đã lấy một headline ngẫu nhiên${actingMessage}.` }, requestId);
    }

    const sample = await assertAssignmentAccess(parsed.data.payload.assignmentId!, parsed.data.payload.sampleId!, auth.profile.id, isManagerView);
    const dbPayload = toDbPayload(parsed.data.payload);

    if (parsed.data.action === "save-draft") {
      const { error } = await supabaseAdmin!.from("annotation_drafts").upsert({ ...dbPayload, saved_at: new Date().toISOString() }, { onConflict: "assignment_id" });
      if (error) throw new Error(error.message);
      await supabaseAdmin!.from("annotation_assignments").update({ status: "IN_PROGRESS" }).eq("id", parsed.data.payload.assignmentId);
      await scheduleAnnotationDriveSync(parsed.data.payload.assignmentId!, requestId);
      return responseWithRequestId({ success: true, message: "Đã lưu nháp gán nhãn." }, requestId);
    }

    const validationError = validateSubmission(parsed.data.payload, sample.headline_annotation);
    if (validationError) return responseWithRequestId({ success: false, code: "ANNOTATION_VALIDATION_FAILED", message: validationError }, requestId, { status: 400 });

    const { error } = await supabaseAdmin!.from("annotation_submissions").upsert({ ...dbPayload, submitted_at: new Date().toISOString() }, { onConflict: "assignment_id" });
    if (error) throw new Error(error.message);
    await supabaseAdmin!.from("annotation_assignments").update({ status: "SUBMITTED", submitted_at: new Date().toISOString() }).eq("id", parsed.data.payload.assignmentId);
    await scheduleAnnotationDriveSync(parsed.data.payload.assignmentId!, requestId);
    await logOperationalEvent({ requestId, severity: "INFO", area: "ANNOTATION", action: "SUBMIT", status: "SUCCESS", message: `Đã nộp assignment ${parsed.data.payload.assignmentId}.`, profile: auth.profile, sampleId: parsed.data.payload.sampleId, durationMs: elapsedMs(startedAt), details: { needsReview: parsed.data.payload.needsReview } });
    return responseWithRequestId({ success: true, message: parsed.data.payload.needsReview ? "Đã nộp nhãn và đưa vào hàng cần review." : "Đã nộp nhãn." }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không lưu được gán nhãn.");
    const action = parsed.data.action === "claim-random" ? "CLAIM_RANDOM" : parsed.data.action === "save-draft" ? "SAVE_DRAFT" : "SUBMIT";
    await logOperationalEvent({ requestId, severity: "ERROR", area: "ANNOTATION", action, status: "FAILED", message, profile: auth.profile, sampleId: parsed.data.action === "claim-random" ? null : parsed.data.payload.sampleId, durationMs: elapsedMs(startedAt) });
    return responseWithRequestId({ success: false, code: `ANNOTATION_${action}_FAILED`, message }, requestId, { status: 500 });
  }
}

