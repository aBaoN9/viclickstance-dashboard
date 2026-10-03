import { z } from "zod";
import { resumePendingAssignmentDriveSyncs } from "@/lib/assignment-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { processRetryJobs } from "@/lib/retry-jobs";
import { recoverDriveRetryJobs } from "@/lib/drive-retry-recovery";
import { checkGoogleDriveConnection } from "@/lib/google-drive";

const schema = z.object({ limit: z.number().int().min(1).max(20).default(5), recoverOnly: z.boolean().default(false), jobIds: z.array(z.string().uuid()).min(1).max(20).optional() }).refine((input) => !input.jobIds || input.recoverOnly);

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const requestId = requestIdFrom(request);
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return responseWithRequestId({ success: false, code: "RETRY_LIMIT_INVALID", message: "Số lượng retry phải từ 1 đến 20." }, requestId, { status: 400 });
  const startedAt = performance.now();
  try {
    if (parsed.data.recoverOnly) {
      await checkGoogleDriveConnection();
      const recovery = await recoverDriveRetryJobs(parsed.data.limit, parsed.data.jobIds);
      await logOperationalEvent({ requestId, severity: recovery.exhausted ? "WARNING" : "INFO", area: "DRIVE", action: "RECOVER_RETRY_JOBS", status: recovery.exhausted ? "PARTIAL" : "SUCCESS", message: "Đã phục hồi " + recovery.recovered + " job, đối soát " + recovery.reconciled + " job đã đồng bộ; " + recovery.exhausted + " job cần PM kiểm tra.", profile: auth.profile, details: recovery });
      return responseWithRequestId({ success: true, recovery, message: "Đã phục hồi hàng retry; raw gốc không bị thay đổi." }, requestId);
    }
    const deadline = Date.now() + 270_000;
    const retryJobs = await processRetryJobs(parsed.data.limit, deadline);
    const assignmentBatches = retryJobs.blocked ? { attempted: 0, succeeded: 0, failed: 0, batches: [] } : await resumePendingAssignmentDriveSyncs(Math.min(parsed.data.limit, 12), deadline, true);
    const failed = retryJobs.failed + assignmentBatches.failed;
    const attempted = retryJobs.claimed + assignmentBatches.attempted;
    const succeeded = retryJobs.succeeded + assignmentBatches.succeeded;
    await logOperationalEvent({ requestId, severity: failed || retryJobs.blocked ? "WARNING" : "INFO", area: "DRIVE", action: "MANUAL_RETRY", status: retryJobs.blocked ? "BLOCKED" : failed ? "PARTIAL" : "SUCCESS", message: retryJobs.blocked ? "Kết nối Drive chưa sẵn sàng; đã dừng retry và giữ nguyên hàng chờ." : `Đã xử lý ${attempted} việc retry: ${succeeded} thành công, ${failed} lỗi.`, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt), details: { attempted, succeeded, failed, blocked: retryJobs.blocked, retryJobs: retryJobs.claimed, assignmentManifests: assignmentBatches.attempted } });
    return responseWithRequestId({ success: true, result: { retryJobs, assignmentBatches }, message: retryJobs.blocked ? "Chưa chạy retry vì kết nối Drive chưa sẵn sàng; không trừ lượt thử." : "Đã xử lý " + attempted + " việc retry." }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không chạy được hàng chờ retry.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "MANUAL_RETRY", status: "FAILED", message, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "RETRY_RUN_FAILED", message }, requestId, { status: 500 });
  }
}
