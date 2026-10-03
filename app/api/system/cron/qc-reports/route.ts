import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { processQcReportSync } from "@/lib/qc-report-jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return responseWithRequestId({ success: false, code: "CRON_UNAUTHORIZED", message: "Cron không được xác thực." }, requestId, { status: 401 });
  }
  const startedAt = performance.now();
  try {
    const result = await processQcReportSync();
    if (result.attempted) await logOperationalEvent({ requestId, severity: "INFO", area: "DRIVE", action: "QC_REPORT_SYNC", status: "SUCCESS", message: "Đã cập nhật báo cáo QC trên Drive.", durationMs: Math.round(performance.now() - startedAt), details: result });
    return responseWithRequestId({ success: true, result }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Đồng bộ báo cáo QC thất bại.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "QC_REPORT_SYNC", status: "FAILED", message, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "QC_REPORT_SYNC_FAILED", message }, requestId, { status: 500 });
  }
}
