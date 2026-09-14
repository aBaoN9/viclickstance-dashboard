import { appRoleLabels, isAppRole, type AuthProfile } from "@/lib/auth-roles";
import { isActiveUserSession, sessionReplacedResponse } from "@/lib/auth-session";
import { isTemporaryAuthFailure } from "@/lib/auth-failure";
import { supabaseAdmin } from "@/lib/supabase-admin";

function getBearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? "";
}

export async function GET(request: Request) {
  if (!supabaseAdmin) {
    return Response.json({ success: false, message: "Thiếu SUPABASE_SERVICE_ROLE_KEY trên server." }, { status: 500 });
  }

  const token = getBearerToken(request);
  if (!token) {
    return Response.json({ success: false, message: "Bạn cần đăng nhập để mở workspace." }, { status: 401 });
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    if (isTemporaryAuthFailure(userError)) {
      return new Response(JSON.stringify({ success: false, code: "AUTH_TEMPORARY_FAILURE", message: "Dịch vụ xác thực đang phản hồi chậm. Hãy thử lại sau ít giây." }), { status: 503, headers: { "Content-Type": "application/json", "Retry-After": "3" } });
    }
    return Response.json({ success: false, message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }, { status: 401 });
  }

  const { data: profileData, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id, full_name, role, team_name, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    return Response.json({ success: false, message: profileError.message }, { status: 500 });
  }

  if (!profileData || !isAppRole(profileData.role)) {
    return Response.json({
      success: false,
      message: "Tài khoản đã đăng nhập nhưng chưa có profile/role trong bảng profiles.",
      user: { id: userData.user.id, email: userData.user.email ?? null },
      roles: Object.keys(appRoleLabels)
    }, { status: 403 });
  }

  const profile = profileData as AuthProfile;
  if (!profile.is_active) {
    return Response.json({ success: false, message: "Tài khoản này đang bị tắt quyền truy cập." }, { status: 403 });
  }

  if (!isActiveUserSession(token, userData.user, profile.role)) return sessionReplacedResponse();

  return Response.json({
    success: true,
    user: { id: userData.user.id, email: userData.user.email ?? null },
    profile
  });
}
