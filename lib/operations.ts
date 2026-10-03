import { randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { retryFailureState } from "@/lib/drive-retry-policy";

export type OperationalSeverity = "INFO" | "WARNING" | "ERROR";
export type RetryJobType = "COLLECTION_RAW_DRIVE" | "ANNOTATION_DRIVE";

type OperationalEventInput = {
  requestId: string;
  severity: OperationalSeverity;
  area: string;
  action: string;
  status: string;
  message: string;
  profile?: { id: string; role?: string | null; full_name?: string | null } | null;
  memberCode?: string | null;
  batchId?: string | null;
  rawId?: string | null;
  sampleId?: string | null;
  durationMs?: number | null;
  details?: Record<string, unknown>;
};

export type RetryJob = {
  id: string;
  dedupe_key: string;
  job_type: RetryJobType;
  entity_id: string;
  payload: Record<string, unknown> | null;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  revision: number;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
};

export function requestIdFrom(request?: Request) {
  const supplied = request?.headers.get("x-request-id")?.trim();
  return supplied && /^[a-zA-Z0-9_.:-]{8,100}$/.test(supplied) ? supplied : randomUUID();
}

export function elapsedMs(startedAt: number) {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

export function memberCodeFromName(value?: string | null) {
  return value?.match(/^([A-Z]\d{2})\b/i)?.[1]?.toUpperCase() ?? null;
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message.trim() : fallback;
}

export function responseWithRequestId(payload: Record<string, unknown>, requestId: string, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("x-request-id", requestId);
  return Response.json({ ...payload, requestId }, { ...init, headers });
}

export async function logOperationalEvent(input: OperationalEventInput) {
  const logPayload = {
    request_id: input.requestId,
    severity: input.severity,
    area: input.area,
    action: input.action,
    status: input.status,
    message: input.message.slice(0, 1200),
    actor_id: input.profile?.id ?? null,
    actor_role: input.profile?.role ?? null,
    member_code: input.memberCode ?? memberCodeFromName(input.profile?.full_name),
    batch_id: input.batchId ?? null,
    raw_id: input.rawId ?? null,
    sample_id: input.sampleId ?? null,
    duration_ms: input.durationMs ?? null,
    details: input.details ?? {}
  };

  console.log(JSON.stringify({ type: "viclickstance_operation", ...logPayload }));
  if (!supabaseAdmin) return;
  const { error } = await supabaseAdmin.from("system_events").insert(logPayload);
  if (error) console.error("Operational event insert failed:", error.message);
}

export async function enqueueRetryJob(input: { jobType: RetryJobType; entityId: string; payload?: Record<string, unknown>; error?: string | null }) {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin.rpc("viclick_enqueue_retry_job", {
    p_job_type: input.jobType,
    p_entity_id: input.entityId,
    p_payload: input.payload ?? {},
    p_error: input.error?.slice(0, 1200) ?? null
  });
  if (error) {
    console.error("Retry job enqueue failed:", error.message);
    return null;
  }
  const job = Array.isArray(data) ? data[0] : data;
  return job as RetryJob | null;
}

export async function completeRetryJob(job: RetryJob) {
  if (!supabaseAdmin) return false;
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin.from("system_retry_jobs").update({ status: "COMPLETED", completed_at: now, locked_at: null, last_error: null, updated_at: now }).eq("id", job.id).eq("revision", job.revision).eq("status", "RUNNING").select("id").maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function failRetryJob(job: RetryJob, error: unknown) {
  if (!supabaseAdmin) return false;
  const message = errorMessage(error, "Retry job failed.");
  const failure = retryFailureState(job.attempts, job.max_attempts, error);
  const nextAttemptAt = new Date(Date.now() + failure.delayMinutes * 60_000).toISOString();
  const { data, error: updateError } = await supabaseAdmin.from("system_retry_jobs").update({
    status: failure.status,
    attempts: failure.attempts,
    next_attempt_at: nextAttemptAt,
    locked_at: null,
    last_error: message.slice(0, 1200),
    updated_at: new Date().toISOString()
  }).eq("id", job.id).eq("revision", job.revision).eq("status", "RUNNING").select("id").maybeSingle();
  if (updateError) throw updateError;
  return Boolean(data);
}
