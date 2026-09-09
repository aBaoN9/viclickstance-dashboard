import type { User } from "@supabase/supabase-js";
import type { AppRole } from "@/lib/auth-roles";

const ACTIVE_SESSION_METADATA_KEY = "viclickstance_active_session_id";
const SESSION_CLAIMED_AT_METADATA_KEY = "viclickstance_session_claimed_at";
const ACTIVE_SESSIONS_METADATA_KEY = "viclickstance_active_sessions";
const SESSION_EXEMPT_EMAILS = new Set(["c03@vcs.vn"]);

type ActiveSession = {
  id: string;
  claimedAt: string;
};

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

export function isSingleSessionExempt(role: AppRole, email?: string | null) {
  return role === "PROJECT_MANAGER" || SESSION_EXEMPT_EMAILS.has(email?.trim().toLowerCase() ?? "");
}

export function sessionLimitForRole(role: AppRole, email?: string | null) {
  if (isSingleSessionExempt(role, email)) return null;
  return role === "COLLECTION_MEMBER" ? 2 : 1;
}

export function activeSessionIdFromUser(user: User) {
  const value = user.app_metadata?.[ACTIVE_SESSION_METADATA_KEY];
  return typeof value === "string" ? value : "";
}

function activeSessionsFromUser(user: User): ActiveSession[] {
  const storedSessions = user.app_metadata?.[ACTIVE_SESSIONS_METADATA_KEY];
  if (Array.isArray(storedSessions)) {
    const sessions = storedSessions.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const session = value as { id?: unknown; claimed_at?: unknown };
      if (typeof session.id !== "string" || !session.id) return [];
      return [{
        id: session.id,
        claimedAt: typeof session.claimed_at === "string" ? session.claimed_at : ""
      }];
    });
    if (sessions.length) {
      return sessions.filter((session, index) => sessions.findIndex((item) => item.id === session.id) === index);
    }
  }

  const legacySessionId = activeSessionIdFromUser(user);
  if (!legacySessionId) return [];
  const legacyClaimedAt = user.app_metadata?.[SESSION_CLAIMED_AT_METADATA_KEY];
  return [{
    id: legacySessionId,
    claimedAt: typeof legacyClaimedAt === "string" ? legacyClaimedAt : ""
  }];
}

export function sessionMetadata(user: User, sessionId: string, role: AppRole) {
  const claimedAt = new Date().toISOString();
  const sessionLimit = sessionLimitForRole(role, user.email);
  const sessions = [
    ...activeSessionsFromUser(user).filter((session) => session.id !== sessionId),
    { id: sessionId, claimedAt }
  ];
  const activeSessions = sessionLimit === null ? sessions : sessions.slice(-sessionLimit);

  return {
    ...(user.app_metadata ?? {}),
    [ACTIVE_SESSION_METADATA_KEY]: sessionId,
    [SESSION_CLAIMED_AT_METADATA_KEY]: claimedAt,
    [ACTIVE_SESSIONS_METADATA_KEY]: activeSessions.map((session) => ({
      id: session.id,
      claimed_at: session.claimedAt
    }))
  };
}

export function isActiveUserSession(token: string, user: User, role: AppRole) {
  const sessionLimit = sessionLimitForRole(role, user.email);
  if (sessionLimit === null) return true;
  const activeSessions = activeSessionsFromUser(user).slice(-sessionLimit);
  if (!activeSessions.length) return true;
  const currentSessionId = sessionIdFromAccessToken(token);
  return Boolean(currentSessionId && activeSessions.some((session) => session.id === currentSessionId));
}

export function sessionReplacedResponse() {
  return Response.json({
    success: false,
    code: "SESSION_REPLACED",
    message: "Tài khoản này vừa được đăng nhập ở thiết bị hoặc trình duyệt khác. Phiên hiện tại đã được đăng xuất."
  }, { status: 409 });
}
