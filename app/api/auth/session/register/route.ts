import { isAppRole } from "@/lib/auth-roles";
import { isSingleSessionExempt, sessionIdFromAccessToken, sessionLimitForRole, sessionMetadata } from "@/lib/auth-session";
import { isTemporaryAuthFailure } from "@/lib/auth-failure";
import { supabaseAdmin } from "@/lib/supabase-admin";

function getBearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  return authorization.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
}

export async function POST(request: Request) {
  if (!supabaseAdmin) {
    return Response.json({ success: false, message: "Thiếu cấu hình Supabase trên server." }, { status: 500 });
  }

  const token = getBearerToken(request);
  if (!token) return Response.json({ success: false, message: "Cần đăng nhập." }, { status: 401 });

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    if (isTemporaryAuthFailure(userError)) {
      return new Response(JSON.stringify({ success: false, code: "AUTH_TEMPORARY_FAILURE", message: "Dịch vụ xác thực đang phản hồi chậm. Hãy thử lại sau ít giây." }), { status: 503, headers: { "Content-Type": "application/json", "Retry-After": "3" } });
    }
    return Response.json({ success: false, message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) return Response.json({ success: false, message: profileError.message }, { status: 500 });
  if (!profile?.is_active || !isAppRole(profile.role)) {
    return Response.json({ success: false, message: "Tài khoản chưa được cấp quyền." }, { status: 403 });
  }

  if (isSingleSessionExempt(profile.role, userData.user.email)) {
    return Response.json({ success: true, exempt: true, message: profile.role === "PROJECT_MANAGER" ? "Tài khoản PM được phép dùng nhiều phiên." : "Tài khoản C03 được miễn kiểm tra phiên để chạy công cụ thu thập." });
  }

  const sessionId = sessionIdFromAccessToken(token);
  if (!sessionId) return Response.json({ success: false, message: "Không xác định được session_id." }, { status: 400 });

  const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userData.user.id, {
    app_metadata: sessionMetadata(userData.user, sessionId, profile.role)
  });
  if (updateError) return Response.json({ success: false, message: updateError.message }, { status: 500 });

  const sessionLimit = sessionLimitForRole(profile.role, userData.user.email) ?? 1;

  return Response.json({
    success: true,
    exempt: false,
    maxSessions: sessionLimit,
    message: sessionLimit === 1
      ? "Phiên mới đã được kích hoạt; phiên cũ sẽ bị khóa thao tác và tự đăng xuất."
      : `Phiên đã được kích hoạt. Tài khoản được dùng tối đa ${sessionLimit} phiên; phiên cũ nhất sẽ bị thay thế khi vượt giới hạn.`
  });
}
