import { requireApiProfile } from "@/lib/api-auth";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { loadSystemHealth } from "@/lib/system-health";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const requestId = requestIdFrom(request);
  const startedAt = performance.now();
  try {
    const health = await loadSystemHealth();
    return responseWithRequestId({ success: true, health }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không tải được tình trạng hệ thống.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "SYSTEM", action: "LOAD_HEALTH", status: "FAILED", message, profile: auth.profile, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, code: "SYSTEM_HEALTH_LOAD_FAILED", message }, requestId, { status: 500 });
  }
}
