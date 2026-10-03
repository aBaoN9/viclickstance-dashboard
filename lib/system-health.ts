import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { buildDailyMemberReport, loadProgressDataset, vietnamDateKey as progressDateKey } from "@/lib/member-progress";
import { supabaseAdmin } from "@/lib/supabase-admin";

type DashboardSummary = {
  generated_at?: string;
  generatedAt?: string;
  counts?: Record<string, number>;
};

type OperationalEvent = {
  id: string;
  request_id: string;
  severity: "INFO" | "WARNING" | "ERROR";
  area: string;
  action: string;
  status: string;
  message: string;
  member_code: string | null;
  batch_id: string | null;
  raw_id: string | null;
  sample_id: string | null;
  duration_ms: number | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

type ResolvedOperationalEvent = OperationalEvent & {
  resolved_at: string;
  resolved_by_request_id: string | null;
};

const SUCCESS_STATUSES = ["SUCCESS", "COMPLETED", "SUPERSEDED"];

function detailString(details: Record<string, unknown> | null, keys: string[]) {
  for (const key of keys) {
    const value = details?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function eventEntityId(event: OperationalEvent) {
  return event.raw_id
    || event.sample_id
    || event.batch_id
    || detailString(event.details, ["rawId", "sampleId", "batchId", "assignmentId", "entityId"])
    || "";
}

function eventResolutionKey(event: OperationalEvent) {
  const entityId = eventEntityId(event);
  const memberCode = entityId || !["REPORT", "SYSTEM"].includes(event.area) ? event.member_code ?? "" : "";
  return [event.area, event.action, memberCode, entityId].join("::");
}

async function loadCompletedRetryRows(since: string) {
  if (!supabaseAdmin) return [] as Array<{ entity_id: string; completed_at: string | null }>;
  const rows: Array<{ entity_id: string; completed_at: string | null }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin
      .from("system_retry_jobs")
      .select("entity_id,completed_at")
      .eq("status", "COMPLETED")
      .gte("completed_at", since)
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

export function vietnamDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export async function createDailySnapshot() {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const { data, error } = await supabaseAdmin.rpc("viclick_dashboard_summary", { p_scope: "overall" });
  if (error) throw error;
  const snapshotDate = vietnamDateKey();
  const generatedAt = new Date().toISOString();
  const memberReport = buildDailyMemberReport(await loadProgressDataset(), progressDateKey());
  const metrics = { ...((data ?? {}) as DashboardSummary), memberReport: { date: memberReport.date, summary: memberReport.summary, rows: memberReport.rows } };
  const { error: upsertError } = await supabaseAdmin.from("system_daily_snapshots").upsert({ snapshot_date: snapshotDate, metrics, generated_at: generatedAt, updated_at: generatedAt }, { onConflict: "snapshot_date" });
  if (upsertError) throw upsertError;
  const eventRetentionCutoff = new Date(Date.now() - 45 * 24 * 60 * 60_000).toISOString();
  const retryRetentionCutoff = new Date(Date.now() - 14 * 24 * 60 * 60_000).toISOString();
  const [eventCleanup, retryCleanup] = await Promise.all([
    supabaseAdmin.from("system_events").delete().lt("created_at", eventRetentionCutoff),
    supabaseAdmin.from("system_retry_jobs").delete().eq("status", "COMPLETED").lt("completed_at", retryRetentionCutoff)
  ]);
  if (eventCleanup.error) throw eventCleanup.error;
  if (retryCleanup.error) throw retryCleanup.error;
  return { snapshotDate, generatedAt, metrics };
}

export async function loadSystemHealth() {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const startedAt = performance.now();
  const supabaseProbe = await supabaseAdmin.from("profiles").select("id", { count: "exact", head: true });
  const supabaseLatencyMs = Math.round(performance.now() - startedAt);
  if (supabaseProbe.error) throw supabaseProbe.error;

  const since24h = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
  const [
    eventResult,
    retryResult,
    completedRetryRows,
    snapshotResult,
    failedDriveResult,
    pendingDriveResult,
    validSamplesResult,
    annotationSubmissionResult,
    successfulEventResult,
    pendingRetryCountResult,
    terminalRetryCountResult,
    completedProcessingResult,
    rawTotalResult,
    rawSuccessResult,
    processingReadyTotalResult,
    processingReadyMissingPathResult,
    annotationBatchTotalResult,
    annotationBatchMissingPathResult,
    qcReportResult,
    dashboardResult
  ] = await Promise.all([
    supabaseAdmin.from("system_events").select("id,request_id,severity,area,action,status,message,member_code,batch_id,raw_id,sample_id,duration_ms,details,created_at").gte("created_at", since7d).in("severity", ["WARNING", "ERROR"]).order("created_at", { ascending: false }).limit(120),
    supabaseAdmin.from("system_retry_jobs").select("id,dedupe_key,job_type,entity_id,status,revision,attempts,max_attempts,next_attempt_at,last_error,created_at,updated_at,completed_at").order("updated_at", { ascending: false }).limit(100),
    loadCompletedRetryRows(since7d),
    supabaseAdmin.from("system_daily_snapshots").select("snapshot_date,metrics,generated_at").order("snapshot_date", { ascending: false }).limit(14),
    supabaseAdmin.from("raw_articles").select("raw_id", { count: "exact", head: true }).eq("drive_upload_status", "FAILED"),
    supabaseAdmin.from("raw_articles").select("raw_id", { count: "exact", head: true }).in("drive_upload_status", ["PENDING", "SKIPPED"]),
    supabaseAdmin.from("processed_samples").select("sample_id", { count: "exact", head: true }).eq("overall_status", "VALID"),
    supabaseAdmin.from("annotation_submissions").select("id", { count: "exact", head: true }),
    supabaseAdmin.from("system_events").select("id,request_id,severity,area,action,status,message,member_code,batch_id,raw_id,sample_id,duration_ms,details,created_at").eq("severity", "INFO").gte("created_at", since7d).in("status", SUCCESS_STATUSES).order("created_at", { ascending: false }).limit(1000),
    supabaseAdmin.from("system_retry_jobs").select("id", { count: "exact", head: true }).in("status", ["PENDING", "RUNNING"]),
    supabaseAdmin.from("system_retry_jobs").select("attempts,max_attempts").eq("status", "FAILED"),
    supabaseAdmin.from("processing_runs").select("run_code,status,completed_at").in("status", ["READY_FOR_ANNOTATION", "COMPLETED"]),
    supabaseAdmin.from("raw_articles").select("raw_id", { count: "exact", head: true }),
    supabaseAdmin.from("raw_articles").select("raw_id", { count: "exact", head: true }).eq("drive_upload_status", "SUCCESS"),
    supabaseAdmin.from("processing_runs").select("id", { count: "exact", head: true }).in("status", ["READY_FOR_ANNOTATION", "COMPLETED"]),
    supabaseAdmin.from("processing_runs").select("id", { count: "exact", head: true }).in("status", ["READY_FOR_ANNOTATION", "COMPLETED"]).is("output_drive_path", null),
    supabaseAdmin.from("annotation_batches").select("annotation_batch_id", { count: "exact", head: true }),
    supabaseAdmin.from("annotation_batches").select("annotation_batch_id", { count: "exact", head: true }).is("drive_export_path", null),
    supabaseAdmin.from("qc_report_sync_state").select("revision,synced_revision,pending_count,status,due_at,attempts,last_error,last_synced_at").eq("id", true).single(),
    supabaseAdmin.rpc("viclick_dashboard_summary", { p_scope: "overall" })
  ]);

  const firstError = [eventResult, retryResult, snapshotResult, failedDriveResult, pendingDriveResult, validSamplesResult, annotationSubmissionResult, successfulEventResult, pendingRetryCountResult, terminalRetryCountResult, rawTotalResult, rawSuccessResult, processingReadyTotalResult, processingReadyMissingPathResult, annotationBatchTotalResult, annotationBatchMissingPathResult, qcReportResult, dashboardResult].find((result) => result.error)?.error;
  if (firstError) throw firstError;

  const events = (eventResult.data ?? []) as OperationalEvent[];
  const successfulEvents = (successfulEventResult.data ?? []) as OperationalEvent[];
  const retryJobs = retryResult.data ?? [];
  const latestSuccessByKey = new Map<string, OperationalEvent>();
  for (const event of successfulEvents) {
    const key = eventResolutionKey(event);
    if (!latestSuccessByKey.has(key)) latestSuccessByKey.set(key, event);
  }
  const completedRetryByEntity = new Map<string, string>();
  for (const job of completedRetryRows) {
    if (!job.completed_at) continue;
    const previous = completedRetryByEntity.get(job.entity_id);
    if (!previous || previous < job.completed_at) completedRetryByEntity.set(job.entity_id, job.completed_at);
  }
  const completedProcessingByCode = new Map<string, string>();
  for (const run of completedProcessingResult.data ?? []) {
    if (!run.run_code || !run.completed_at) continue;
    const previous = completedProcessingByCode.get(run.run_code);
    if (!previous || previous < run.completed_at) completedProcessingByCode.set(run.run_code, run.completed_at);
  }
  const activeEvents: OperationalEvent[] = [];
  const resolvedEvents: ResolvedOperationalEvent[] = [];
  for (const event of events) {
    const laterSuccess = latestSuccessByKey.get(eventResolutionKey(event));
    const retryCompletedAt = event.area === "DRIVE" || ["DRIVE_PENDING", "DRIVE_FAILED"].includes(event.status)
      ? completedRetryByEntity.get(eventEntityId(event))
      : undefined;
    const processingCompletedAt = event.area === "PROCESSING" && event.status === "DRIVE_FAILED" && event.batch_id ? completedProcessingByCode.get(event.batch_id) : undefined;
    const resolvedAt = [laterSuccess?.created_at, retryCompletedAt, processingCompletedAt]
      .filter((value): value is string => Boolean(value && value > event.created_at))
      .sort()
      .at(-1);
    if (resolvedAt) {
      resolvedEvents.push({ ...event, resolved_at: resolvedAt, resolved_by_request_id: laterSuccess?.created_at === resolvedAt ? laterSuccess.request_id : null });
    } else {
      activeEvents.push(event);
    }
  }
  const activeEvents24h = activeEvents.filter((event) => event.created_at >= since24h);
  const errors24h = activeEvents24h.filter((event) => event.severity === "ERROR").length;
  const warnings24h = activeEvents24h.filter((event) => event.severity === "WARNING").length;
  const pendingRetries = pendingRetryCountResult.count ?? 0;
  const terminalRetries = (terminalRetryCountResult.data ?? []).filter((job) => job.attempts >= job.max_attempts).length;
  const dashboard = (dashboardResult.data ?? {}) as DashboardSummary;
  const counts = dashboard.counts ?? {};
  const annotationTarget = Number(counts.annotation_target ?? 0);
  const annotationSubmissions = Number(counts.annotation_submissions ?? annotationSubmissionResult.count ?? 0);
  const role3RemainingSlots = Math.max(0, annotationTarget - annotationSubmissions);
  const driveConfigured = isGoogleDriveConfigured();
  const qcReport = qcReportResult.data;

  return {
    generatedAt: new Date().toISOString(),
    overallStatus: activeEvents.some((event) => event.severity === "ERROR") || terminalRetries > 0 || qcReport?.status === "FAILED" ? "NEEDS_ATTENTION" : activeEvents.length > 0 || pendingRetries > 0 || (failedDriveResult.count ?? 0) > 0 || qcReport?.status === "PENDING" || qcReport?.status === "RUNNING" ? "WARNING" : "HEALTHY",
    services: [
      { id: "supabase", label: "Supabase", status: supabaseLatencyMs <= 1200 ? "HEALTHY" : "WARNING", detail: `${supabaseProbe.count ?? 0} tài khoản · phản hồi ${supabaseLatencyMs} ms`, latencyMs: supabaseLatencyMs },
      { id: "drive", label: "Google Drive", status: !driveConfigured ? "ERROR" : (failedDriveResult.count ?? 0) > 0 || pendingRetries > 0 ? "WARNING" : "HEALTHY", detail: driveConfigured ? `${failedDriveResult.count ?? 0} raw lỗi · ${pendingRetries} việc đang chờ retry` : "Chưa có cấu hình Drive hợp lệ." },
      { id: "role3", label: "Role 3 · Gán nhãn", status: (validSamplesResult.count ?? 0) > 0 ? "HEALTHY" : "WARNING", detail: `${validSamplesResult.count ?? 0} mẫu VALID · còn khoảng ${role3RemainingSlots} lượt gán` },
      { id: "deepseek", label: "DeepSeek", status: process.env.DEEPSEEK_API_KEY ? "HEALTHY" : "ERROR", detail: process.env.DEEPSEEK_API_KEY ? "API key đã cấu hình; chỉ gọi khi nhân sự trích xuất." : "Thiếu DEEPSEEK_API_KEY." }
    ],
    counters: {
      errors24h,
      warnings24h,
      pendingRetries,
      terminalRetries,
      failedDriveRaw: failedDriveResult.count ?? 0,
      pendingDriveRaw: pendingDriveResult.count ?? 0,
      validSamples: validSamplesResult.count ?? 0,
      annotationSubmissions,
      annotationTarget,
      role3RemainingSlots
    },
    driveSync: {
      verification: "DATABASE_ONLY",
      note: "Đường dẫn trong DB không thay thế cho kiểm tra file vật lý trên Drive.",
      raw: { total: rawTotalResult.count ?? 0, recordedSuccess: rawSuccessResult.count ?? 0, failed: failedDriveResult.count ?? 0, pending: pendingDriveResult.count ?? 0 },
      processing: { readyOrCompleted: processingReadyTotalResult.count ?? 0, missingOutputPath: processingReadyMissingPathResult.count ?? 0 },
      annotation: { total: annotationBatchTotalResult.count ?? 0, missingExportPath: annotationBatchMissingPathResult.count ?? 0 }
    },
    qcReportSync: qcReport,
    environment: {
      vercelEnvironment: process.env.VERCEL_ENV ?? "local",
      region: process.env.VERCEL_REGION ?? null,
      commitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? null
    },
    events: [...activeEvents, ...resolvedEvents].sort((left, right) => right.created_at.localeCompare(left.created_at)),
    activeEvents,
    resolvedEvents,
    retryJobs,
    dailySnapshots: snapshotResult.data ?? []
  };
}
