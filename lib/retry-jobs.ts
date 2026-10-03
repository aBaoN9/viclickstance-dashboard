import { syncAnnotationDrive } from "@/lib/annotation-drive-sync";
import { retryCollectionRawDrive } from "@/lib/collection-drive-retry";
import { completeRetryJob, failRetryJob, logOperationalEvent, type RetryJob } from "@/lib/operations";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkGoogleDriveConnection } from "@/lib/google-drive";
import { driveFailureKind } from "@/lib/drive-retry-policy";
import { recoverDriveRetryJobs } from "@/lib/drive-retry-recovery";

export async function processRetryJobs(limit = 5, deadline = Date.now() + 270_000) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  try {
    await checkGoogleDriveConnection();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Không kết nối được Drive.";
    await logOperationalEvent({ requestId: "retry-preflight:" + Date.now(), severity: "WARNING", area: "DRIVE", action: "RETRY_CONNECTION_CHECK", status: "BLOCKED", message: "Chưa chạy retry và chưa trừ lượt thử: " + message });
    return { claimed: 0, succeeded: 0, failed: 0, outcomes: [], blocked: true, message, recovery: { recovered: 0, reconciled: 0 } };
  }
  const recovery = await recoverDriveRetryJobs(limit);
  const jobs: RetryJob[] = [];
  const outcomes: Array<{ id: string; jobType: string; entityId: string; success: boolean; message: string }> = [];
  let authFailure: Error | null = null;

  while (jobs.length < limit && !authFailure && Date.now() + 120_000 < deadline) {
    const { data, error } = await supabaseAdmin.rpc("viclick_claim_retry_jobs", { p_limit: 1 });
    if (error) throw error;
    const job = (data as RetryJob[] | null)?.[0];
    if (!job) break;
    jobs.push(job);
    const requestId = `retry:${job.id}:${job.attempts}`;
    const startedAt = performance.now();
    try {
      if (job.job_type === "COLLECTION_RAW_DRIVE") {
        await retryCollectionRawDrive(job.entity_id);
      } else if (job.job_type === "ANNOTATION_DRIVE") {
        const result = await syncAnnotationDrive({ assignmentId: job.entity_id });
        const failure = result.outcomes.find((item) => item.error);
        if (failure) throw new Error(failure.error);
      } else {
        throw new Error(`Loại retry không được hỗ trợ: ${job.job_type}`);
      }
      const completed = await completeRetryJob(job);
      await logOperationalEvent({ requestId, severity: "INFO", area: "DRIVE", action: "AUTO_RETRY", status: completed ? "SUCCESS" : "SUPERSEDED", message: completed ? `Đồng bộ lại ${job.job_type} thành công.` : `Đã đồng bộ ${job.job_type}; có phiên bản mới hơn đang chờ.`, durationMs: Math.round(performance.now() - startedAt), details: { jobId: job.id, entityId: job.entity_id, attempt: job.attempts, revision: job.revision } });
      outcomes.push({ id: job.id, jobType: job.job_type, entityId: job.entity_id, success: true, message: completed ? "Đồng bộ thành công." : "Đã đồng bộ; phiên bản mới hơn vẫn được giữ trong hàng chờ." });
    } catch (jobError) {
      if (driveFailureKind(jobError) === "AUTH") authFailure = jobError instanceof Error ? jobError : new Error(String(jobError));
      const failedCurrentRevision = await failRetryJob(job, jobError);
      const message = jobError instanceof Error ? jobError.message : "Không xử lý được retry job.";
      await logOperationalEvent({ requestId, severity: failedCurrentRevision && job.attempts >= job.max_attempts && driveFailureKind(jobError) === "OTHER" ? "ERROR" : "WARNING", area: "DRIVE", action: "AUTO_RETRY", status: failedCurrentRevision ? "FAILED" : "SUPERSEDED", message: failedCurrentRevision ? message : `${message} Phiên bản mới hơn vẫn còn trong hàng chờ.`, durationMs: Math.round(performance.now() - startedAt), details: { jobId: job.id, entityId: job.entity_id, attempt: job.attempts, maxAttempts: job.max_attempts, revision: job.revision } });
      outcomes.push({ id: job.id, jobType: job.job_type, entityId: job.entity_id, success: false, message });
    }
  }

  return { claimed: jobs.length, succeeded: outcomes.filter((item) => item.success).length, failed: outcomes.filter((item) => !item.success).length, outcomes, blocked: Boolean(authFailure), recovery };
}
