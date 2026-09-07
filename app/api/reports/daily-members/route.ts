import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { buildDailyMemberReport, loadCachedProgressDataset, vietnamDateKey } from "@/lib/member-progress";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";

const querySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), role: z.enum(["ALL", "COLLECTION", "PROCESSING", "ANNOTATION"]).default("ALL"), memberCode: z.string().regex(/^(C|P|A)\d{2}$/i).optional() });

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Bộ lọc báo cáo nhân sự chưa hợp lệ." }, requestId, { status: 400 });
  try {
    const dataset = await loadCachedProgressDataset();
    const report = buildDailyMemberReport(dataset, parsed.data.date ?? vietnamDateKey());
    const memberCode = parsed.data.memberCode?.toUpperCase();
    const rows = report.rows.filter((row) => (parsed.data.role === "ALL" || row.role === parsed.data.role) && (!memberCode || row.code === memberCode));
    const summary = { completed: rows.reduce((sum, row) => sum + row.completed, 0), accepted: rows.reduce((sum, row) => sum + row.accepted, 0), activeMembers: rows.filter((row) => row.completed > 0).length, noActivityMembers: rows.filter((row) => row.completed === 0).length, inProgress: rows.reduce((sum, row) => sum + row.inProgress, 0), openIssues: rows.reduce((sum, row) => sum + row.openIssues, 0) };
    return responseWithRequestId({ success: true, report: { ...report, rows, summary }, members: dataset.members }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tải được báo cáo nhân sự hằng ngày.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "REPORT", action: "DAILY_MEMBER_REPORT", status: "FAILED", message, profile: auth.profile });
    return responseWithRequestId({ success: false, message }, requestId, { status: 500 });
  }
}
