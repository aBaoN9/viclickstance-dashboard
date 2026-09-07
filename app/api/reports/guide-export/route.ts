import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { buildGuideReport, loadGuideReportOptions } from "@/lib/guide-report";
import { createGuideGoogleSheet } from "@/lib/google-sheets";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { buildXlsxWorkbook } from "@/lib/xlsx-workbook";

export const maxDuration = 300;

const filterSchema = z.object({
  projectBatchId: z.string().uuid().optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  sourceId: z.string().regex(/^SRC(0[1-9]|1[0-2])$/).optional(),
  category: z.string().min(1).max(64).optional(),
  status: z.enum(["VALID_ONLY", "ALL"]).default("VALID_ONLY")
});

let sheetExportRunning = false;

function filtersFrom(input: Record<string, unknown>) {
  return filterSchema.safeParse(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== "" && value !== null && value !== undefined)));
}

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  if (url.searchParams.get("action") === "options") {
    try {
      return responseWithRequestId({ success: true, options: await loadGuideReportOptions() }, requestId);
    } catch (error) {
      return responseWithRequestId({ success: false, message: errorMessage(error, "Không tải được bộ lọc xuất báo cáo.") }, requestId, { status: 500 });
    }
  }
  const parsed = filtersFrom(Object.fromEntries(url.searchParams));
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Bộ lọc xuất Excel chưa hợp lệ." }, requestId, { status: 400 });
  try {
    const report = await buildGuideReport(parsed.data);
    const workbook = buildXlsxWorkbook(report.sheets);
    await logOperationalEvent({ requestId, severity: "INFO", area: "REPORT", action: "GUIDE_XLSX_EXPORT", status: "COMPLETED", message: `Đã xuất ${report.fileName}.`, profile: auth.profile, details: { filters: parsed.data, counts: report.counts, bytes: workbook.length } });
    return new Response(new Uint8Array(workbook), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${report.fileName}"`, "Cache-Control": "no-store", "x-request-id": requestId } });
  } catch (error) {
    const message = errorMessage(error, "Không xuất được Excel theo guide.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "REPORT", action: "GUIDE_XLSX_EXPORT", status: "FAILED", message, profile: auth.profile });
    return responseWithRequestId({ success: false, message }, requestId, { status: 500 });
  }
}

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const parsed = filtersFrom(body?.filters ?? body);
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Bộ lọc tạo Google Sheet chưa hợp lệ." }, requestId, { status: 400 });
  if (sheetExportRunning) return responseWithRequestId({ success: false, message: "Một Google Sheet khác đang được tạo. Hãy đợi tác vụ hiện tại hoàn tất." }, requestId, { status: 409 });
  sheetExportRunning = true;
  try {
    const report = await buildGuideReport(parsed.data);
    const sheet = await createGuideGoogleSheet(report);
    await logOperationalEvent({ requestId, severity: sheet.warning ? "WARNING" : "INFO", area: "REPORT", action: "GUIDE_GOOGLE_SHEET_EXPORT", status: "COMPLETED", message: sheet.warning || `Đã tạo Google Sheet ${sheet.spreadsheetId}.`, profile: auth.profile, details: { filters: parsed.data, counts: report.counts, spreadsheetId: sheet.spreadsheetId, folderPath: sheet.folderPath } });
    return responseWithRequestId({ success: true, sheet, counts: report.counts, generatedAt: report.generatedAt }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tạo được Google Sheet theo guide.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "REPORT", action: "GUIDE_GOOGLE_SHEET_EXPORT", status: "FAILED", message, profile: auth.profile });
    return responseWithRequestId({ success: false, message }, requestId, { status: 500 });
  } finally {
    sheetExportRunning = false;
  }
}
