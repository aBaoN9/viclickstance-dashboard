import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { retryCollectionRawDrive } from "@/lib/collection-drive-retry";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const maxDuration = 60;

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

  try {
    const result = await retryCollectionRawDrive(parsed.data.rawId);
    return Response.json({ success: true, ...result, message: `Đã lưu lại HTML và ảnh của ${parsed.data.rawId} lên Drive.` });
  } catch (retryError) {
    const message = retryError instanceof Error ? retryError.message : "Không retry được Drive.";
    await supabaseAdmin!.from("raw_articles").update({ drive_upload_status: "FAILED", drive_error: message }).eq("raw_id", parsed.data.rawId);
    return Response.json({ success: false, message }, { status: 502 });
  }
}
