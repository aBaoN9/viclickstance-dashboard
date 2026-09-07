import { z } from "zod";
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
    const result = await processRetryJobs(parsed.data.limit);
    await logOperationalEvent({ requestId, severity: result.failed ? "WARNING" : "INFO", area: "DRIVE", action: "MANUAL_RETRY", status: result.failed ? "PARTIAL" : "SUCCESS", message: `Đã xử lý ${result.claimed} việc retry: ${result.succeeded} thành công, ${result.failed} lỗi.`, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt), details: { claimed: result.claimed, succeeded: result.succeeded, failed: result.failed } });
    return responseWithRequestId({ success: true, result, message: `Đã xử lý ${result.claimed} việc retry.` }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không chạy được hàng chờ retry.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "MANUAL_RETRY", status: "FAILED", message, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "RETRY_RUN_FAILED", message }, requestId, { status: 500 });
  }
}
