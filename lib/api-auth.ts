import { isAppRole, type AppRole } from "@/lib/auth-roles";
import { isActiveUserSession, sessionReplacedResponse } from "@/lib/auth-session";
import { isTemporaryAuthFailure } from "@/lib/auth-failure";
import { maintenanceResponseForRole } from "@/lib/maintenance";
import { supabaseAdmin } from "@/lib/supabase-admin";

export type ApiProfile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: AppRole;
  is_active: boolean;
};

export function getBearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? "";
}

export async function requireApiProfile(request: Request, allowedRoles?: AppRole[]) {
  if (!supabaseAdmin) {
    return { response: Response.json({ success: false, message: "Thi\u1ebfu c\u1ea5u h\u00ecnh Supabase tr\u00ean server." }, { status: 500 }) };
  }

  const token = getBearerToken(request);
  if (!token) {
    return { response: Response.json({ success: false, message: "C\u1ea7n \u0111\u0103ng nh\u1eadp." }, { status: 401 }) };
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    if (isTemporaryAuthFailure(userError)) {
      return { response: new Response(JSON.stringify({ success: false, code: "AUTH_TEMPORARY_FAILURE", message: "Dịch vụ xác thực đang phản hồi chậm. Hãy thử lại sau ít giây." }), { status: 503, headers: { "Content-Type": "application/json", "Retry-After": "3" } }) };
    }
    return { response: Response.json({ success: false, message: "Phi\u00ean \u0111\u0103ng nh\u1eadp kh\u00f4ng h\u1ee3p l\u1ec7 ho\u1eb7c \u0111\u00e3 h\u1ebft h\u1ea1n." }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    return { response: Response.json({ success: false, message: profileError.message }, { status: 500 }) };
  }

  if (!profile || !profile.is_active || !isAppRole(profile.role)) {
    return { response: Response.json({ success: false, message: "T\u00e0i kho\u1ea3n ch\u01b0a \u0111\u01b0\u1ee3c c\u1ea5p quy\u1ec1n." }, { status: 403 }) };
  }

  if (!isActiveUserSession(token, userData.user, profile.role)) {
    return { response: sessionReplacedResponse() };
  }

  if (allowedRoles?.length && !allowedRoles.includes(profile.role)) {
    return { response: Response.json({ success: false, message: "T\u00e0i kho\u1ea3n kh\u00f4ng c\u00f3 quy\u1ec1n th\u1ef1c hi\u1ec7n thao t\u00e1c n\u00e0y." }, { status: 403 }) };
  }

  const maintenanceResponse = await maintenanceResponseForRole(request, profile.role);
  if (maintenanceResponse) return { response: maintenanceResponse };

  return { profile: { ...profile, email: userData.user.email ?? null } as ApiProfile };
}
