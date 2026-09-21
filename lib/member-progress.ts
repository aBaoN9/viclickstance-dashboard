import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";

export type ProgressRole = "COLLECTION" | "PROCESSING" | "ANNOTATION";
export type ProgressMember = { profileId: string; code: string; name: string; role: ProgressRole; roleLabel: string; isActive: boolean };
export type ProgressHistoryItem = { id: string; secondaryId: string | null; completedAt: string; status: string; batchCode: string | null; sourceId: string | null; category: string | null; note: string; sentDownstream: boolean };
export type DailyKpiStatus = "ACHIEVED" | "ON_TRACK" | "BEHIND";
export type DailyKpi = { target: number; achieved: number; percent: number; status: DailyKpiStatus; unit: string };
type ProgressDataset = { members: ProgressMember[]; assignments: any[]; projectBatches: any[]; collectionBatches: any[]; rawArticles: any[]; processingRuns: any[]; processingRunItems: any[]; processedSamples: any[]; annotationAssignments: any[]; annotationDrafts: any[]; annotationSubmissions: any[] };
let cachedDataset: { expiresAt: number; value: ProgressDataset } | null = null;

const roleMap: Record<string, { role: ProgressRole; label: string }> = {
  COLLECTION_MEMBER: { role: "COLLECTION", label: "Role 1 · Thu thập" },
  PROCESSING_MEMBER: { role: "PROCESSING", label: "Role 2 · Xử lý" },
  ANNOTATION_MEMBER: { role: "ANNOTATION", label: "Role 3 · Gán nhãn" }
};

const DAILY_KPI_TARGETS: Record<ProgressRole, { target: number; unit: string }> = {
  COLLECTION: { target: 160, unit: "raw đã lưu" },
  PROCESSING: { target: 135, unit: "mẫu đã xử lý" },
  ANNOTATION: { target: 150, unit: "lượt đã nộp" }
};

const MEMBER_DAILY_KPI_OVERRIDES: Record<string, number> = {
  C03: 170
};

function codeFromEmail(email: string | null | undefined) {
  const code = email?.split("@")[0]?.toUpperCase() ?? "";
  return /^(C|P|A)\d{2}$/.test(code) ? code : "";
}

function processingRunOwnerCode(run: any) {
  return String(run?.assigned_processor_code ?? "").trim().toUpperCase();
}

function belongsToProcessingMember(row: any, runById: Map<string, any>, member: ProgressMember) {
  const run = runById.get(row.processing_run_id);
  const runOwnerCode = processingRunOwnerCode(run);
  if (runOwnerCode) return runOwnerCode === member.code;
  return row.reviewer_id === member.profileId;
}

async function all(table: string, columns: string) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase server.");
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export function vietnamDateKey(value: string | Date = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function shiftDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return vietnamDateKey(date);
}

export function dailyKpiForMember(member: ProgressMember, achieved: number): DailyKpi {
  const baseDefinition = DAILY_KPI_TARGETS[member.role];
  const definition = { ...baseDefinition, target: MEMBER_DAILY_KPI_OVERRIDES[member.code] ?? baseDefinition.target };
  const percent = definition.target > 0 ? Math.min(100, Math.round((achieved / definition.target) * 100)) : 0;
  const status: DailyKpiStatus = achieved >= definition.target ? "ACHIEVED" : achieved >= definition.target * 0.7 ? "ON_TRACK" : "BEHIND";
  return { target: definition.target, achieved, percent, status, unit: definition.unit };
}

export function vietnamWeekRange(date = new Date()) {
  const currentKey = vietnamDateKey(date);
  const localNoon = new Date(`${currentKey}T12:00:00+07:00`);
  const day = localNoon.getUTCDay();
  const startDate = shiftDateKey(currentKey, -(day === 0 ? 6 : day - 1));
  return { startDate, endDate: shiftDateKey(startDate, 6) };
}

function isDateBetween(timestamp: string | null | undefined, startDate: string, endDate: string) {
  const key = timestamp ? vietnamDateKey(timestamp) : "";
  return Boolean(key && key >= startDate && key <= endDate);
}

export async function loadProgressDataset(): Promise<ProgressDataset> {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase server.");
  const [profilesResult, usersResult, assignments, projectBatches, collectionBatches, rawArticles, processingRuns, processingRunItems, processedSamples, annotationAssignments, annotationDrafts, annotationSubmissions] = await Promise.all([
    supabaseAdmin.from("profiles").select("id,full_name,role,is_active").order("created_at", { ascending: true }),
    supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 }),
    all("batch_stage_assignments", "id,project_batch_id,stage,member_code,target_count,status,due_date"),
    all("project_batches", "id,project_batch_code,batch_title,month_start,month_end,status"),
    all("collection_batches", "crawl_batch_id,project_batch_id,batch_month,source_id,project_category,assignee_code,status"),
    all("raw_articles", "raw_id,source_id,project_category,crawl_batch_id,collector_id,page_status,drive_upload_status,drive_error,created_at,updated_at"),
    all("processing_runs", "id,run_code,collection_batch_id,assigned_processor_code,status,started_at,completed_at"),
    all("processing_run_raw_items", "processing_run_id,raw_id,item_status,ordinal"),
    all("processed_samples", "sample_id,raw_id,processing_run_id,reviewer_id,overall_status,rejection_reason,project_category,source_id,created_at,updated_at"),
    all("annotation_assignments", "id,annotation_batch_id,sample_id,annotator_id,status,assigned_at,submitted_at,assignment_note"),
    all("annotation_drafts", "assignment_id,sample_id,needs_review,saved_at"),
    all("annotation_submissions", "assignment_id,sample_id,clickbait_label,confidence,needs_review,submitted_at")
  ]);
  if (profilesResult.error) throw new Error(profilesResult.error.message);
  if (usersResult.error) throw new Error(usersResult.error.message);
  const emailById = new Map((usersResult.data.users ?? []).map((user) => [user.id, user.email ?? null]));
  const members = (profilesResult.data ?? []).flatMap((profile) => {
    const mapped = roleMap[String(profile.role)];
    const code = codeFromEmail(emailById.get(profile.id));
    if (!mapped || !code) return [];
    return [{ profileId: profile.id, code, name: profile.full_name || code, role: mapped.role, roleLabel: mapped.label, isActive: Boolean(profile.is_active) } satisfies ProgressMember];
  });
  return { members, assignments, projectBatches, collectionBatches, rawArticles, processingRuns, processingRunItems, processedSamples, annotationAssignments, annotationDrafts, annotationSubmissions };
}

export async function loadCachedProgressDataset() {
  if (cachedDataset && cachedDataset.expiresAt > Date.now()) return cachedDataset.value;
  const value = await loadProgressDataset();
  cachedDataset = { value, expiresAt: Date.now() + 30_000 };
  return value;
}

function memberHistory(dataset: ProgressDataset, member: ProgressMember): ProgressHistoryItem[] {
  const projectBatchById = new Map(dataset.projectBatches.map((row) => [row.id, row]));
  const collectionBatchById = new Map(dataset.collectionBatches.map((row) => [row.crawl_batch_id, row]));
  const runById = new Map(dataset.processingRuns.map((row) => [row.id, row]));
  const processedByRaw = new Map(dataset.processedSamples.map((row) => [row.raw_id, row]));
  const handedOffRawIds = new Set(dataset.processingRunItems.map((row) => row.raw_id));
  const processedBySample = new Map(dataset.processedSamples.map((row) => [row.sample_id, row]));
  const annotationSamples = new Set(dataset.annotationAssignments.map((row) => row.sample_id));
  const submissionByAssignment = new Map(dataset.annotationSubmissions.map((row) => [row.assignment_id, row]));

  if (member.role === "COLLECTION") {
    return dataset.rawArticles.filter((row) => String(row.collector_id).toUpperCase() === member.code).map((row) => {
      const batch = collectionBatchById.get(row.crawl_batch_id);
      const projectBatch = projectBatchById.get(batch?.project_batch_id);
      const processed = processedByRaw.get(row.raw_id);
      const handedOff = handedOffRawIds.has(row.raw_id);
      const driveSuccess = row.drive_upload_status === "SUCCESS";
      return {
        id: row.raw_id,
        secondaryId: null,
        completedAt: row.created_at,
        status: handedOff ? "Đã chuyển Role 2" : driveSuccess ? "Đã lưu Drive" : row.drive_upload_status || row.page_status || "Đã lưu raw",
        batchCode: projectBatch?.project_batch_code ?? row.crawl_batch_id ?? null,
        sourceId: row.source_id ?? batch?.source_id ?? null,
        category: row.project_category ?? batch?.project_category ?? null,
        note: row.drive_error || (processed ? `Processed sample: ${processed.sample_id}` : handedOff ? "Raw đã nằm trong processing run." : "Raw đã được lưu vào hệ thống."),
        sentDownstream: handedOff
      };
    });
  }

  if (member.role === "PROCESSING") {
    return dataset.processedSamples.filter((row) => belongsToProcessingMember(row, runById, member)).map((row) => {
      const run = runById.get(row.processing_run_id);
      const batch = collectionBatchById.get(run?.collection_batch_id);
      const projectBatch = projectBatchById.get(batch?.project_batch_id);
      const sentDownstream = annotationSamples.has(row.sample_id);
      return {
        id: row.raw_id,
        secondaryId: row.sample_id,
        completedAt: row.created_at,
        status: row.overall_status,
        batchCode: projectBatch?.project_batch_code ?? run?.run_code ?? null,
        sourceId: row.source_id ?? batch?.source_id ?? null,
        category: row.project_category ?? batch?.project_category ?? null,
        note: row.rejection_reason || (sentDownstream ? "Đã có assignment Role 3." : "Processed sample đã được lưu."),
        sentDownstream
      };
    });
  }

  return dataset.annotationAssignments.filter((row) => row.annotator_id === member.profileId && (row.status === "SUBMITTED" || row.status === "REVIEWED" || submissionByAssignment.has(row.id))).map((row) => {
    const submission = submissionByAssignment.get(row.id);
    const processed = processedBySample.get(row.sample_id);
    const run = runById.get(processed?.processing_run_id);
    const batch = collectionBatchById.get(run?.collection_batch_id);
    const projectBatch = projectBatchById.get(batch?.project_batch_id);
    const needsReview = Number(submission?.needs_review ?? 0) === 1;
    return {
      id: row.sample_id,
      secondaryId: row.id,
      completedAt: submission?.submitted_at ?? row.submitted_at ?? row.assigned_at,
      status: needsReview ? "Cần review" : row.status,
      batchCode: projectBatch?.project_batch_code ?? row.annotation_batch_id ?? null,
      sourceId: processed?.source_id ?? batch?.source_id ?? null,
      category: processed?.project_category ?? batch?.project_category ?? null,
      note: `Clickbait=${submission?.clickbait_label ?? "--"}; confidence=${submission?.confidence ?? "--"}`,
      sentDownstream: row.status === "REVIEWED"
    };
  });
}

function memberWorkload(dataset: ProgressDataset, member: ProgressMember) {
  const stageAssignments = dataset.assignments.filter((row) => row.member_code === member.code && row.stage === member.role);
  const assignedTarget = stageAssignments.reduce((sum, row) => sum + Number(row.target_count ?? 0), 0);
  if (member.role === "COLLECTION") {
    const ownRaw = dataset.rawArticles.filter((row) => String(row.collector_id).toUpperCase() === member.code);
    return { assignedTarget, inProgress: dataset.collectionBatches.filter((row) => String(row.assignee_code).toUpperCase() === member.code && row.status === "OPEN").length, drafts: 0, issues: ownRaw.filter((row) => row.drive_upload_status !== "SUCCESS" || row.page_status === "review" || row.page_status === "error").length };
  }
  if (member.role === "PROCESSING") {
    const runById = new Map(dataset.processingRuns.map((row) => [row.id, row]));
    const ownSamples = dataset.processedSamples.filter((row) => belongsToProcessingMember(row, runById, member));
    return { assignedTarget, inProgress: dataset.processingRuns.filter((row) => String(row.assigned_processor_code).toUpperCase() === member.code && row.status === "PROCESSING").length, drafts: 0, issues: ownSamples.filter((row) => row.overall_status === "REVIEW" || row.overall_status === "REJECTED").length };
  }
  const ownAssignments = dataset.annotationAssignments.filter((row) => row.annotator_id === member.profileId);
  const ownAssignmentIds = new Set(ownAssignments.map((row) => row.id));
  const ownSubmissionIds = new Set(dataset.annotationSubmissions.filter((row) => ownAssignmentIds.has(row.assignment_id)).map((row) => row.assignment_id));
  return {
    assignedTarget,
    inProgress: ownAssignments.filter((row) => row.status === "IN_PROGRESS").length,
    drafts: dataset.annotationDrafts.filter((row) => ownAssignmentIds.has(row.assignment_id) && !ownSubmissionIds.has(row.assignment_id)).length,
    issues: dataset.annotationSubmissions.filter((row) => ownAssignmentIds.has(row.assignment_id) && Number(row.needs_review) === 1).length
  };
}

function statusBreakdown(history: ProgressHistoryItem[]) {
  const counts: Record<string, number> = {};
  for (const item of history) counts[item.status] = (counts[item.status] ?? 0) + 1;
  return Object.entries(counts).sort((left, right) => right[1] - left[1]).map(([status, count]) => ({ status, count }));
}

export function buildPersonalProgress(dataset: ProgressDataset, member: ProgressMember, page = 1, pageSize = 25) {
  const history = memberHistory(dataset, member).sort((left, right) => right.completedAt.localeCompare(left.completedAt));
  const today = vietnamDateKey();
  const week = vietnamWeekRange();
  const last7Dates = Array.from({ length: 7 }, (_, index) => shiftDateKey(today, index - 6));
  const workload = memberWorkload(dataset, member);
  const todayCompleted = history.filter((item) => vietnamDateKey(item.completedAt) === today).length;
  const kpi = dailyKpiForMember(member, todayCompleted);
  const safePageSize = Math.max(10, Math.min(pageSize, 100));
  const safePage = Math.max(1, page);
  const offset = (safePage - 1) * safePageSize;
  return {
    generatedAt: new Date().toISOString(),
    member,
    period: { today, weekStart: week.startDate, weekEnd: week.endDate },
    kpi,
    summary: {
      today: todayCompleted,
      thisWeek: history.filter((item) => isDateBetween(item.completedAt, week.startDate, week.endDate)).length,
      allTime: history.length,
      sentDownstream: history.filter((item) => item.sentDownstream).length,
      ...workload
    },
    daily: last7Dates.map((date) => {
      const completed = history.filter((item) => vietnamDateKey(item.completedAt) === date).length;
      return { date, completed, ...dailyKpiForMember(member, completed) };
    }),
    statusBreakdown: statusBreakdown(history),
    history: history.slice(offset, offset + safePageSize),
    pagination: { page: safePage, pageSize: safePageSize, total: history.length, totalPages: Math.max(1, Math.ceil(history.length / safePageSize)) }
  };
}

export function buildDailyMemberReport(dataset: ProgressDataset, dateKey: string) {
  const activeMembers = dataset.members.filter((member) => member.isActive);
  const historyByMember = new Map(activeMembers.map((member) => [member.code, memberHistory(dataset, member).sort((left, right) => right.completedAt.localeCompare(left.completedAt))]));
  const rows = activeMembers.map((member) => {
    const history = historyByMember.get(member.code) ?? [];
    const completedToday = history.filter((item) => vietnamDateKey(item.completedAt) === dateKey);
    const workload = memberWorkload(dataset, member);
    const accepted = member.role === "COLLECTION"
      ? completedToday.filter((item) => item.status === "Đã lưu Drive" || item.status === "Đã chuyển Role 2").length
      : member.role === "PROCESSING"
        ? completedToday.filter((item) => item.status === "VALID").length
        : completedToday.filter((item) => item.status !== "Cần review").length;
    const issueCount = completedToday.length - accepted;
    let state = completedToday.length ? "ACTIVE" : "NO_ACTIVITY";
    if (!completedToday.length && workload.inProgress > 0) state = "IN_PROGRESS";
    if (issueCount > 0 || workload.issues > 0) state = completedToday.length ? "ATTENTION" : state;
    const kpi = dailyKpiForMember(member, completedToday.length);
    return {
      ...member,
      completed: completedToday.length,
      accepted,
      issueCount,
      assignedTarget: workload.assignedTarget,
      inProgress: workload.inProgress,
      drafts: workload.drafts,
      openIssues: workload.issues,
      lastActivityAt: history[0]?.completedAt ?? null,
      state,
      kpiTarget: kpi.target,
      kpiProgress: kpi.percent,
      kpiStatus: kpi.status,
      kpiUnit: kpi.unit
    };
  });
  const expectedRows = rows.filter((row) => row.assignedTarget > 0 || row.completed > 0 || row.inProgress > 0 || row.drafts > 0);
  const kpiRows = expectedRows.length ? expectedRows : rows;
  const kpiHistory = Array.from({ length: 7 }, (_, index) => {
    const currentDate = shiftDateKey(dateKey, index - 6);
    const achieved = kpiRows.reduce((sum, row) => sum + (historyByMember.get(row.code) ?? []).filter((item) => vietnamDateKey(item.completedAt) === currentDate).length, 0);
    const target = kpiRows.reduce((sum, row) => sum + row.kpiTarget, 0);
    return { date: currentDate, achieved, target, percent: target > 0 ? Math.min(100, Math.round((achieved / target) * 100)) : 0 };
  });
  const kpiAchieved = rows.reduce((sum, row) => sum + row.completed, 0);
  const kpiTarget = kpiRows.reduce((sum, row) => sum + row.kpiTarget, 0);
  return {
    generatedAt: new Date().toISOString(),
    date: dateKey,
    rows,
    summary: {
      completed: rows.reduce((sum, row) => sum + row.completed, 0),
      accepted: rows.reduce((sum, row) => sum + row.accepted, 0),
      activeMembers: rows.filter((row) => row.completed > 0).length,
      noActivityMembers: rows.filter((row) => row.completed === 0).length,
      inProgress: rows.reduce((sum, row) => sum + row.inProgress, 0),
      openIssues: rows.reduce((sum, row) => sum + row.openIssues, 0),
      kpiAchieved,
      kpiTarget,
      kpiProgress: kpiTarget > 0 ? Math.min(100, Math.round((kpiAchieved / kpiTarget) * 100)) : 0
    },
    kpiHistory
  };
}

export function findProgressMember(dataset: ProgressDataset, input: { profileId?: string | null; email?: string | null; memberCode?: string | null }) {
  const requestedCode = input.memberCode?.trim().toUpperCase();
  if (requestedCode) return dataset.members.find((member) => member.code === requestedCode) ?? null;
  const emailCode = codeFromEmail(input.email);
  return dataset.members.find((member) => member.profileId === input.profileId || member.code === emailCode) ?? null;
}
