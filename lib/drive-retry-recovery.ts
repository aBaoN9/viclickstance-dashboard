import { retryRecoveryEligible } from "@/lib/drive-retry-policy";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RecoverableJob = {
  id: string;
  job_type: string;
  entity_id: string;
  status: string;
  revision: number;
  attempts: number;
  max_attempts: number;
  locked_at: string | null;
  updated_at: string;
  last_error: string | null;
  payload: Record<string, unknown> | null;
};

export async function recoverDriveRetryJobs(limit: number, jobIds?: string[]) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - 15 * 60_000).toISOString();
  let query = supabaseAdmin.from("system_retry_jobs")
    .select("id,job_type,entity_id,status,revision,attempts,max_attempts,locked_at,updated_at,last_error,payload")
    .or("status.eq.FAILED,and(status.eq.RUNNING,locked_at.lt." + cutoff + ")")
    .order("updated_at").limit(200);
  if (jobIds?.length) query = query.in("id", jobIds);
  const { data, error } = await query;
  if (error) throw error;
  const jobs = (data ?? []) as RecoverableJob[];
  const rawIds = jobs.filter((job) => job.job_type === "COLLECTION_RAW_DRIVE").map((job) => job.entity_id);
  const rawResult = rawIds.length ? await supabaseAdmin.from("raw_articles").select("raw_id,drive_upload_status").in("raw_id", rawIds) : { data: [], error: null };
  if (rawResult.error) throw rawResult.error;
  const successfulRawIds = new Set((rawResult.data ?? []).filter((raw) => raw.drive_upload_status === "SUCCESS").map((raw) => raw.raw_id));
  let recovered = 0;
  let reconciled = 0;
  let exhausted = 0;
  for (const job of jobs) {
    if (recovered + reconciled + exhausted >= limit) break;
    const alreadySynced = job.job_type === "COLLECTION_RAW_DRIVE" && successfulRawIds.has(job.entity_id);
    const recoveryCount = Number(job.payload?.driveRecoveryCount ?? 0);
    const recoveryExhausted = job.status === "RUNNING" && Boolean(job.locked_at) && Date.parse(job.locked_at!) < Date.parse(cutoff) && recoveryCount >= 3;
    if (!alreadySynced && !recoveryExhausted && !retryRecoveryEligible(job)) continue;
    const updates = alreadySynced
      ? { status: "COMPLETED", completed_at: now, locked_at: null, last_error: null, updated_at: now, revision: job.revision + 1 }
      : recoveryExhausted
      ? { status: "FAILED", attempts: job.max_attempts, locked_at: null, last_error: "Job đã kẹt sau 3 lần phục hồi tự động; cần PM kiểm tra trước khi thử lại.", updated_at: now, revision: job.revision + 1 }
      : { status: "PENDING", attempts: 0, locked_at: null, next_attempt_at: now, completed_at: null, updated_at: now, revision: job.revision + 1, payload: { ...job.payload, driveRecoveryCount: recoveryCount + 1 } };
    const { data: updated, error: updateError } = await supabaseAdmin.from("system_retry_jobs").update(updates)
      .eq("id", job.id).eq("revision", job.revision).eq("status", job.status).eq("updated_at", job.updated_at).select("id").maybeSingle();
    if (updateError) throw updateError;
    if (updated) {
      if (alreadySynced) reconciled += 1;
      else if (recoveryExhausted) exhausted += 1;
      else recovered += 1;
    }
  }
  return { recovered, reconciled, exhausted };
}
