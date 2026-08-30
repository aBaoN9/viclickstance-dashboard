import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { extendMaintenance, readMaintenanceState, startMaintenance, stopMaintenance } from "@/lib/maintenance";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    durationMinutes: z.number().int().min(5).max(180).default(30),
    reason: z.string().max(240).optional().default("")
  }),
  z.object({
    action: z.literal("extend"),
    durationMinutes: z.number().int().min(5).max(180).default(30)
  }),
  z.object({ action: z.literal("stop") })
]);

export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;
  try {
    return Response.json({ success: true, maintenance: await readMaintenanceState() });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không đọc được trạng thái bảo trì." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Yêu cầu bảo trì không hợp lệ." }, { status: 400 });
  try {
    const maintenance = parsed.data.action === "start"
      ? await startMaintenance({ durationMinutes: parsed.data.durationMinutes, reason: parsed.data.reason, startedBy: auth.profile.id })
      : parsed.data.action === "extend"
        ? await extendMaintenance({ durationMinutes: parsed.data.durationMinutes, extendedBy: auth.profile.id })
        : await stopMaintenance(auth.profile.id);
    const message = parsed.data.action === "start"
      ? "Đã bật bảo trì " + parsed.data.durationMinutes + " phút."
      : parsed.data.action === "extend"
        ? "Đã gia hạn bảo trì thêm " + parsed.data.durationMinutes + " phút."
        : "Đã tắt bảo trì.";
    return Response.json({ success: true, maintenance, message });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không cập nhật được trạng thái bảo trì." }, { status: 500 });
  }
}
