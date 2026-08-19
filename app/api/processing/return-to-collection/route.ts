import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const schema = z.object({
  batchId: z.string().min(1),
  rawIds: z.array(z.string().min(1)).optional().default([]),
  reason: z.string().min(3).max(1000).default("Cần nhóm Thu thập bổ sung dữ liệu raw/ảnh/metadata.")
});

type ProcessingRunRef = { id: string; run_code: string | null; collection_batch_id: string | null };

async function resolveRun(batchId: string): Promise<ProcessingRunRef | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId);
  const query = supabaseAdmin!.from("processing_runs").select("id, run_code, collection_batch_id");
  const { data, error } = isUuid ? await query.eq("id", batchId).maybeSingle() : await query.eq("run_code", batchId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function issueId(index: number) {
  const stamp = new Date().toISOString().replaceAll("-", "").replaceAll(":", "").replaceAll(".", "").replaceAll("T", "").replaceAll("Z", "").slice(0, 14);
  return `ISS${stamp}${String(index + 1).padStart(3, "0")}`;
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin trả thu thập chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });

  try {
    const run = await resolveRun(parsed.data.batchId);
    if (!run) return Response.json({ success: false, message: "Không tìm thấy processing run." }, { status: 404 });

    let rawIds = parsed.data.rawIds;
    if (!rawIds.length) {
      const { data, error } = await supabaseAdmin!
        .from("processed_samples")
        .select("raw_id")
        .eq("processing_run_id", run.id)
        .eq("overall_status", "REVIEW");
      if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
      rawIds = [...new Set((data ?? []).map((row) => row.raw_id).filter(Boolean))];
    }
    if (!rawIds.length) return Response.json({ success: false, message: "Batch này chưa có mẫu REVIEW để trả Thu thập." }, { status: 400 });

    const { data: rawRows, error: rawError } = await supabaseAdmin!
      .from("raw_articles")
      .select("raw_id, source_id, project_category, article_url, collector_id, crawl_batch_id")
      .in("raw_id", rawIds);
    if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });

    const today = new Date().toISOString().slice(0, 10);
    const rows = (rawRows ?? []).map((row, index) => ({
      issue_id: issueId(index),
      date: today,
      reported_by: auth.profile.full_name ?? auth.profile.email ?? "Processing",
      team: "Collection",
      issue_type: "RETURN_FROM_PROCESSING",
      description: `${parsed.data.reason} raw_id=${row.raw_id}; run=${run.run_code ?? run.id}; source=${row.source_id}; category=${row.project_category}; url=${row.article_url}`,
      affected_file: run.collection_batch_id ?? row.crawl_batch_id ?? run.run_code ?? run.id,
      priority: "High",
      status: "Open",
      owner: row.collector_id || "COLLECTION_TEAM",
      resolution: "Chưa xử lý"
    }));

    const { error: issueError } = await supabaseAdmin!.from("issue_logs").upsert(rows, { onConflict: "issue_id" });
    if (issueError) return Response.json({ success: false, message: issueError.message }, { status: 500 });

    await supabaseAdmin!.from("processing_run_raw_items").update({ item_status: "REVIEW" }).eq("processing_run_id", run.id).in("raw_id", rawIds);
    if (run.collection_batch_id) await supabaseAdmin!.from("collection_batches").update({ status: "Need More" }).eq("crawl_batch_id", run.collection_batch_id);

    return Response.json({ success: true, returnedCount: rawIds.length, message: `Đã trả ${rawIds.length} mẫu REVIEW về Thu thập.` });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không trả được mẫu về Thu thập." }, { status: 500 });
  }
}
