import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { createDailySnapshot } from "@/lib/system-health";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return responseWithRequestId({ success: false, code: "CRON_UNAUTHORIZED", message: "Cron không được xác thực." }, requestId, { status: 401 });
  }
  const startedAt = performance.now();
  try {
    const snapshot = await createDailySnapshot();
    await logOperationalEvent({ requestId, severity: "INFO", area: "REPORT", action: "DAILY_SNAPSHOT", status: "SUCCESS", message: `Đã chụp tiến độ ngày ${snapshot.snapshotDate}.`, durationMs: Math.round(performance.now() - startedAt), details: { snapshotDate: snapshot.snapshotDate } });
    return responseWithRequestId({ success: true, snapshotDate: snapshot.snapshotDate }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tạo được snapshot tiến độ hằng ngày.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "REPORT", action: "DAILY_SNAPSHOT", status: "FAILED", message, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "DAILY_SNAPSHOT_FAILED", message }, requestId, { status: 500 });
  }
}
