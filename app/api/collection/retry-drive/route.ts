import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { retryCollectionRawDrive } from "@/lib/collection-drive-retry";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkGoogleDriveConnection } from "@/lib/google-drive";
import { driveFailureKind } from "@/lib/drive-retry-policy";
import { logOperationalEvent, requestIdFrom } from "@/lib/operations";

export const runtime = "nodejs";
export const maxDuration = 300;

const schema = z.object({ rawId: z.string().regex(/^VCS_SRC\d{2}_\d{6}_\d{5}$/) });

function profileCode(fullName: string | null, email: string | null) {
  return fullName?.match(/^[A-Z]\d{2}/)?.[0] ?? email?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase() ?? "";
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "raw_id cần retry không hợp lệ." }, { status: 400 });

  const { data: raw, error } = await supabaseAdmin!.from("raw_articles").select("raw_id,crawl_batch_id").eq("raw_id", parsed.data.rawId).maybeSingle();
  if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  if (!raw) return Response.json({ success: false, message: "Không tìm thấy raw cần retry." }, { status: 404 });
  const { data: batch, error: batchError } = await supabaseAdmin!.from("collection_batches").select("assignee_code").eq("crawl_batch_id", raw.crawl_batch_id).maybeSingle();
  if (batchError) return Response.json({ success: false, message: batchError.message }, { status: 500 });
  const manager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  if (!manager && batch?.assignee_code !== profileCode(auth.profile.full_name, auth.profile.email)) {
    return Response.json({ success: false, message: "Bạn không phụ trách raw này." }, { status: 403 });
  }

  const requestId = requestIdFrom(request);
  const { data: retryJob, error: retryJobError } = await supabaseAdmin!.from("system_retry_jobs").select("id,revision,status,locked_at,updated_at").eq("dedupe_key", "COLLECTION_RAW_DRIVE:" + parsed.data.rawId).maybeSingle();
  if (retryJobError) return Response.json({ success: false, message: retryJobError.message }, { status: 500 });
  if (retryJob?.status === "RUNNING" && retryJob.locked_at && Date.parse(retryJob.locked_at) > Date.now() - 15 * 60_000) {
    return Response.json({ success: false, code: "DRIVE_RETRY_RUNNING", message: "Raw đang được đồng bộ ở lượt khác. Hãy chờ rồi bấm Kiểm tra; không cần tạo raw mới." }, { status: 409 });
  }
  try {
    await checkGoogleDriveConnection();
  } catch (connectionError) {
    const message = connectionError instanceof Error ? connectionError.message : "Không kết nối được Drive.";
    await logOperationalEvent({ requestId, severity: "WARNING", area: "DRIVE", action: "RAW_RETRY", status: "BLOCKED", message, rawId: parsed.data.rawId, profile: auth.profile });
    return Response.json({ success: false, code: driveFailureKind(connectionError) === "AUTH" ? "DRIVE_AUTH_REQUIRED" : "DRIVE_UNAVAILABLE", message: "Kết nối Drive chưa sẵn sàng; raw và hàng retry được giữ nguyên. Lỗi: " + message }, { status: 409 });
  }
  try {
    const result = await retryCollectionRawDrive(parsed.data.rawId);
    let retryWarning: string | null = null;
    if (retryJob) {
      const { data: completedJob, error: completedError } = await supabaseAdmin!.from("system_retry_jobs").update({ status: "COMPLETED", locked_at: null, completed_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString(), revision: retryJob.revision + 1 }).eq("id", retryJob.id).eq("revision", retryJob.revision).eq("status", retryJob.status).eq("updated_at", retryJob.updated_at).select("id").maybeSingle();
      retryWarning = completedError?.message ?? (completedJob ? null : "Raw đã đồng bộ; phiên bản job mới hơn vẫn được giữ trong hàng chờ.");
    }
    await logOperationalEvent({ requestId, severity: "INFO", area: "DRIVE", action: "RAW_RETRY", status: "SUCCESS", message: "Đã đồng bộ lại " + parsed.data.rawId, rawId: parsed.data.rawId, profile: auth.profile });
    return Response.json({ success: true, ...result, retryWarning, message: "Đã lưu lại HTML và ảnh của " + parsed.data.rawId + " lên Drive." });
  } catch (retryError) {
    const message = retryError instanceof Error ? retryError.message : "Không retry được Drive.";
    await supabaseAdmin!.from("raw_articles").update({ drive_upload_status: "FAILED", drive_error: message }).eq("raw_id", parsed.data.rawId);
    const requiresAuth = driveFailureKind(retryError) === "AUTH";
    return Response.json({ success: false, code: requiresAuth ? "DRIVE_AUTH_REQUIRED" : "DRIVE_RETRY_FAILED", message: requiresAuth ? "Đã giữ raw trong DB. Kết nối Drive chưa sẵn sàng; PM cần kiểm tra quyền Drive, không thu thập lại raw. Lỗi: " + message : message }, { status: requiresAuth ? 409 : 502 });
  }
}
