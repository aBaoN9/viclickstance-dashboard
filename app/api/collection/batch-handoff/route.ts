import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { runCollectionHandoffCheck } from "@/lib/collection-handoff-check";
import { supabaseAdmin } from "@/lib/supabase-admin";

const schema = z.object({ batchId: z.string().min(1) });

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Thiếu batch cần chuyển xử lý." }, { status: 400 });
  }

  const check = await runCollectionHandoffCheck(parsed.data.batchId, { driveAudit: true });
  if (!check.canHandoff) {
    return Response.json({ success: false, message: "Batch chưa đủ điều kiện chuyển xử lý.", check }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin!
    .from("collection_batches")
    .update({ status: "READY_FOR_PROCESSING", updated_at: new Date().toISOString() })
    .eq("crawl_batch_id", parsed.data.batchId)
    .select("crawl_batch_id, status")
    .maybeSingle();

  if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  if (!data) return Response.json({ success: false, message: "Không tìm thấy batch." }, { status: 404 });

  return Response.json({ success: true, message: `Đã chuyển ${data.crawl_batch_id} sang Xử lý.`, batch: data });
}
