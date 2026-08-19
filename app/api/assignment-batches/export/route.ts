import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { buildBatchCsv } from "@/lib/assignment-batch-csv";

export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") ?? "";
  if (!batchId) return Response.json({ success: false, message: "Missing batchId." }, { status: 400 });

  const profileCode = auth.profile.email?.split("@")[0]?.toUpperCase() ?? "";
  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  const [batchResult, assignmentResult, collectionResult] = await Promise.all([
    supabaseAdmin!.from("project_batches").select("id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, deadline, status, note, created_at").eq("id", batchId).maybeSingle(),
    supabaseAdmin!.from("batch_stage_assignments").select("id, project_batch_id, stage, member_code, range_start, range_end, target_count, status, due_date, folder_path, file_manifest").eq("project_batch_id", batchId).order("stage").order("range_start"),
    supabaseAdmin!.from("collection_batches").select("crawl_batch_id, source_id, batch_month, project_category, target_count, assignee_code, range_start, range_end, status").eq("project_batch_id", batchId).order("crawl_batch_id")
  ]);

  const error = batchResult.error ?? assignmentResult.error ?? collectionResult.error;
  if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  if (!batchResult.data) return Response.json({ success: false, message: "Batch not found." }, { status: 404 });

  const assignments = assignmentResult.data ?? [];
  if (!isManager && !assignments.some((assignment) => assignment.member_code === profileCode)) {
    return Response.json({ success: false, message: "No permission to export this batch." }, { status: 403 });
  }

  const csv = buildBatchCsv(batchResult.data, assignments, collectionResult.data ?? []);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${batchResult.data.project_batch_code}_batch_info.csv"`
    }
  });
}
