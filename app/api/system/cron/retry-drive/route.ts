import { resumePendingAssignmentDriveSyncs } from "@/lib/assignment-drive-sync";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { processRetryJobs } from "@/lib/retry-jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return responseWithRequestId({ success: false, code: "CRON_UNAUTHORIZED", message: "Cron không được xác thực." }, requestId, { status: 401 });
  }
  const startedAt = performance.now();
  try {
    const deadline = Date.now() + 270_000;
    const retryJobs = await processRetryJobs(8, deadline);
    const assignmentBatches = retryJobs.blocked ? { attempted: 0, succeeded: 0, failed: 0, batches: [] } : await resumePendingAssignmentDriveSyncs(6, deadline, true);
    const failed = retryJobs.failed + assignmentBatches.failed;
    if (assignmentBatches.attempted > 0) {
      await logOperationalEvent({
        requestId,
        severity: failed ? "WARNING" : "INFO",
        area: "DRIVE",
        action: "CRON_ASSIGNMENT_SYNC",
        status: failed ? "PARTIAL" : "SUCCESS",
        message: `Cron tiếp tục ${assignmentBatches.attempted} manifest phân công: ${assignmentBatches.succeeded} thành công, ${assignmentBatches.failed} lỗi.`,
        durationMs: Math.round(performance.now() - startedAt),
        details: { attempted: assignmentBatches.attempted, succeeded: assignmentBatches.succeeded, failed: assignmentBatches.failed }
      });
    }
    return responseWithRequestId({ success: true, result: { retryJobs, assignmentBatches } }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Cron retry Drive thất bại.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "CRON_RETRY", status: "FAILED", message, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "CRON_RETRY_FAILED", message }, requestId, { status: 500 });
  }
}
