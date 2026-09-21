import { z } from "zod";
import { resumePendingAssignmentDriveSyncs } from "@/lib/assignment-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { processRetryJobs } from "@/lib/retry-jobs";

const schema = z.object({ limit: z.number().int().min(1).max(20).default(5) });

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
    const [retryJobs, assignmentBatches] = await Promise.all([
      processRetryJobs(parsed.data.limit),
      resumePendingAssignmentDriveSyncs(Math.min(parsed.data.limit, 12))
    ]);
    const failed = retryJobs.failed + assignmentBatches.failed;
    const attempted = retryJobs.claimed + assignmentBatches.attempted;
    const succeeded = retryJobs.succeeded + assignmentBatches.succeeded;
    await logOperationalEvent({ requestId, severity: failed ? "WARNING" : "INFO", area: "DRIVE", action: "MANUAL_RETRY", status: failed ? "PARTIAL" : "SUCCESS", message: `Đã xử lý ${attempted} việc retry: ${succeeded} thành công, ${failed} lỗi.`, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt), details: { attempted, succeeded, failed, retryJobs: retryJobs.claimed, assignmentManifests: assignmentBatches.attempted } });
    return responseWithRequestId({ success: true, result: { retryJobs, assignmentBatches }, message: `Đã xử lý ${attempted} việc retry.` }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không chạy được hàng chờ retry.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "MANUAL_RETRY", status: "FAILED", message, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "RETRY_RUN_FAILED", message }, requestId, { status: 500 });
  }
}
