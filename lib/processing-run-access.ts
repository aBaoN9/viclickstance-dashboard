import type { ApiProfile } from "@/lib/api-auth";

type ProcessingRunAccess = { assigned_processor_code: string | null; status: string | null };

export function processingRunAccessResponse(profile: ApiProfile, run: ProcessingRunAccess, write = false): Response | null {
  if (profile.role === "PROCESSING_MEMBER") {
    const code = profile.email?.match(/^(p0[1-9])@/i)?.[1]?.toUpperCase();
    const canPreviewReady = !write && run.status === "READY" && !run.assigned_processor_code;
    if (!code || (!canPreviewReady && run.assigned_processor_code?.toUpperCase() !== code)) {
      return Response.json({ success: false, message: "Chỉ processor đang giữ batch này mới được truy cập." }, { status: 403 });
    }
  }

  if (write && !["PROCESSING", "RUNNING"].includes(run.status ?? "")) {
    return Response.json({ success: false, message: "Batch không ở trạng thái đang xử lý." }, { status: 409 });
  }
  return null;
}
