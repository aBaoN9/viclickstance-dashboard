import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { buildPersonalProgress, findProgressMember, loadCachedProgressDataset } from "@/lib/member-progress";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";

const querySchema = z.object({ memberCode: z.string().regex(/^(C|P|A)\d{2}$/i).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(10).max(100).default(25) });

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER", "ANNOTATION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Bộ lọc tiến độ chưa hợp lệ." }, requestId, { status: 400 });
  const canChooseMember = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  if (parsed.data.memberCode && !canChooseMember) return responseWithRequestId({ success: false, message: "Bạn chỉ được xem tiến độ của chính mình." }, requestId, { status: 403 });
  try {
    const dataset = await loadCachedProgressDataset();
    const member = findProgressMember(dataset, { profileId: auth.profile.id, email: auth.profile.email, memberCode: canChooseMember ? parsed.data.memberCode : null }) ?? (canChooseMember ? dataset.members.find((item) => item.isActive) ?? dataset.members[0] : null);
    if (!member) return responseWithRequestId({ success: false, message: canChooseMember ? "Hãy chọn một thành viên Role 1–3 để xem tiến độ." : "Không xác định được mã thành viên của tài khoản." }, requestId, { status: 404 });
    return responseWithRequestId({ success: true, report: buildPersonalProgress(dataset, member, parsed.data.page, parsed.data.pageSize), members: canChooseMember ? dataset.members : undefined }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tải được tiến độ cá nhân.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "REPORT", action: "PERSONAL_PROGRESS", status: "FAILED", message, profile: auth.profile });
    return responseWithRequestId({ success: false, message }, requestId, { status: 500 });
  }
}
