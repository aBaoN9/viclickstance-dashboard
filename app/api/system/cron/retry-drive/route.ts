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
    const result = await processRetryJobs(8);
    return responseWithRequestId({ success: true, result }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Cron retry Drive thất bại.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "CRON_RETRY", status: "FAILED", message, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "CRON_RETRY_FAILED", message }, requestId, { status: 500 });
  }
}
