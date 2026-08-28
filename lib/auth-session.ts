import type { User } from "@supabase/supabase-js";
import type { AppRole } from "@/lib/auth-roles";

const ACTIVE_SESSION_METADATA_KEY = "viclickstance_active_session_id";
const SESSION_CLAIMED_AT_METADATA_KEY = "viclickstance_session_claimed_at";

function decodeBase64Url(value: string) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(`${normalized}${padding}`, "base64").toString("utf8");
}

export function sessionIdFromAccessToken(token: string) {
  try {
    const payload = JSON.parse(decodeBase64Url(token.split(".")[1] ?? "")) as { session_id?: unknown };
    return typeof payload.session_id === "string" ? payload.session_id : "";
  } catch {
    return "";
  }
}

export function isSingleSessionExempt(role: AppRole) {
  return role === "PROJECT_MANAGER";
}

export function activeSessionIdFromUser(user: User) {
  const value = user.app_metadata?.[ACTIVE_SESSION_METADATA_KEY];
  return typeof value === "string" ? value : "";
}

export function sessionMetadata(user: User, sessionId: string) {
  return {
    ...(user.app_metadata ?? {}),
    [ACTIVE_SESSION_METADATA_KEY]: sessionId,
    [SESSION_CLAIMED_AT_METADATA_KEY]: new Date().toISOString()
  };
}

export function isActiveUserSession(token: string, user: User, role: AppRole) {
  if (isSingleSessionExempt(role)) return true;
  const activeSessionId = activeSessionIdFromUser(user);
  if (!activeSessionId) return true;
  const currentSessionId = sessionIdFromAccessToken(token);
  return Boolean(currentSessionId && currentSessionId === activeSessionId);
}

export function sessionReplacedResponse() {
  return Response.json({
    success: false,
    code: "SESSION_REPLACED",
    message: "Tài khoản này vừa được đăng nhập ở thiết bị hoặc trình duyệt khác. Phiên hiện tại đã được đăng xuất."
  }, { status: 409 });
}
