import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const createSchema = z.object({
  batchId: z.string().min(1),
  rawIds: z.array(z.string().min(1)).optional().default([]),
  issueType: z.enum(["REVIEW_DATA", "ARTICLE", "IMAGE", "TEXT", "METADATA", "OTHER"]).optional().default("REVIEW_DATA"),
  reason: z.string().trim().min(3).max(1000).default("Cần nhóm Thu thập bổ sung dữ liệu raw/ảnh/metadata.")
});

const reviewSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("APPROVE"), requestId: z.string().uuid(), note: z.string().trim().min(3).max(1000) }),
  z.object({ action: z.literal("REJECT"), requestId: z.string().uuid(), note: z.string().trim().min(3).max(1000) }),
  z.object({ action: z.literal("START"), requestId: z.string().uuid(), note: z.string().trim().max(1000).optional().default("") }),
  z.object({ action: z.literal("RESOLVE"), requestId: z.string().uuid(), replacementRawId: z.string().regex(/^VCS_SRC\d{2}_\d{6}_\d{5}$/), note: z.string().trim().min(3).max(1000) }),
  z.object({ action: z.literal("CANCEL"), requestId: z.string().uuid(), note: z.string().trim().min(3).max(1000) })
]);

type ProcessingRunRef = { id: string; run_code: string | null; collection_batch_id: string | null; raw_snapshot_id: string | null; assigned_processor_code: string | null };
type CorrectionRequest = {
  id: string; raw_id: string; processing_run_id: string; collection_batch_id: string; sample_id: string | null; source_snapshot_id: string | null;
  requested_by: string | null; requested_by_code: string | null; issue_type: string; reason: string; status: string; reviewed_by: string | null;
  reviewed_at: string | null; review_note: string | null; replacement_collection_batch_id: string | null; replacement_raw_id: string | null; replacement_snapshot_id: string | null;
  replacement_processing_run_id: string | null; resolved_by: string | null; resolved_at: string | null; resolution_note: string | null;
  created_at: string; updated_at: string;
};

const activeStatuses = ["REQUESTED", "APPROVED", "IN_PROGRESS"];
function memberCode(email: string | null, fullName?: string | null) { return fullName?.match(/^[A-Z]\d{2}/)?.[0] ?? email?.split("@")[0]?.trim().toUpperCase() ?? "PM"; }
function isManager(role: string) { return role === "PROJECT_MANAGER" || role === "STUDENT_LEADER"; }
function tableMissing(message: string) { return /collection_correction_requests|schema cache/i.test(message); }
function migrationResponse() { return Response.json({ success: false, code: "CORRECTION_MIGRATION_REQUIRED", message: "Supabase chưa có migration 017 cho luồng trả Role 1." }, { status: 503 }); }

async function resolveRun(batchId: string): Promise<ProcessingRunRef | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId);
  const query = supabaseAdmin!.from("processing_runs").select("id, run_code, collection_batch_id, raw_snapshot_id, assigned_processor_code");
  const { data, error } = isUuid ? await query.eq("id", batchId).maybeSingle() : await query.eq("run_code", batchId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function queryByValues(table: string, select: string, column: string, values: string[]) {
  if (!values.length) return [] as any[];
  const rows: any[] = [];
  for (let index = 0; index < values.length; index += 200) {
    const { data, error } = await supabaseAdmin!.from(table).select(select).in(column, values.slice(index, index + 200));
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function loadRequest(requestId: string) {
  const { data, error } = await supabaseAdmin!.from("collection_correction_requests").select("*").eq("id", requestId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as CorrectionRequest | null;
}

async function downstreamUsage(sampleId: string | null) {
  if (!sampleId) return { assignments: 0, submissions: 0, reviews: 0, finalRecords: 0 };
  const [assignments, submissions, reviews, finalRecords] = await Promise.all([
    supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("annotation_submissions").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("qc_reviews").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("final_dataset_records").select("sample_id", { count: "exact", head: true }).eq("sample_id", sampleId)
  ]);
  for (const result of [assignments, submissions, reviews, finalRecords]) if (result.error) throw new Error(result.error.message);
  return { assignments: assignments.count ?? 0, submissions: submissions.count ?? 0, reviews: reviews.count ?? 0, finalRecords: finalRecords.count ?? 0 };
}

function issueId(index = 0) { return `ISS${Date.now()}${String(index + 1).padStart(3, "0")}`; }
async function updateIssue(requestId: string, updates: Record<string, unknown>) {
  const { error } = await supabaseAdmin!.from("issue_logs").update(updates).eq("issue_type", "RETURN_FROM_PROCESSING").like("description", `%correction_request=${requestId}%`);
  if (error) throw new Error(error.message);
}

async function createCorrectionBatch(correction: CorrectionRequest) {
  const { data, error } = await supabaseAdmin!.rpc("viclick_create_correction_batch", { p_request_id: correction.id });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  try {
    let query = supabaseAdmin!.from("collection_correction_requests").select("*").order("created_at", { ascending: false }).limit(500);
    if (auth.profile.role === "PROCESSING_MEMBER") query = query.eq("requested_by", auth.profile.id);
    if (auth.profile.role === "COLLECTION_MEMBER") {
      const code = memberCode(auth.profile.email, auth.profile.full_name);
      const { data: batches, error: batchError } = await supabaseAdmin!.from("collection_batches").select("crawl_batch_id").eq("assignee_code", code);
      if (batchError) throw new Error(batchError.message);
      const batchIds = (batches ?? []).map((batch) => batch.crawl_batch_id);
      if (!batchIds.length) return Response.json({ success: true, requests: [], counts: {} });
      query = query.in("collection_batch_id", batchIds).in("status", ["APPROVED", "IN_PROGRESS", "RESOLVED"]);
    }
    const { data, error } = await query;
    if (error) { if (tableMissing(error.message)) return migrationResponse(); throw new Error(error.message); }
    const rows = (data ?? []) as CorrectionRequest[];
    const relatedBatchIds = [...new Set(rows.flatMap((row) => [row.collection_batch_id, row.replacement_collection_batch_id]).filter((value): value is string => Boolean(value)))];
    const [rawRows, runRows, batchRows] = await Promise.all([
      queryByValues("raw_articles", "raw_id, headline_raw, article_url, source_id, project_category, collector_id", "raw_id", [...new Set(rows.map((row) => row.raw_id))]),
      queryByValues("processing_runs", "id, run_code, status, assigned_processor_code", "id", [...new Set(rows.map((row) => row.processing_run_id))]),
      queryByValues("collection_batches", "crawl_batch_id, batch_month, source_id, project_category, assignee_code, status, range_start, range_end", "crawl_batch_id", relatedBatchIds)
    ]);
    const rawById = new Map(rawRows.map((row) => [row.raw_id, row]));
    const runById = new Map(runRows.map((row) => [row.id, row]));
    const batchById = new Map(batchRows.map((row) => [row.crawl_batch_id, row]));
    return Response.json({
      success: true,
      requests: rows.map((row) => ({ ...row, raw: rawById.get(row.raw_id) ?? null, run: runById.get(row.processing_run_id) ?? null, batch: batchById.get(row.collection_batch_id) ?? null, replacementBatch: row.replacement_collection_batch_id ? batchById.get(row.replacement_collection_batch_id) ?? null : null })),
      counts: Object.fromEntries(["REQUESTED", "APPROVED", "IN_PROGRESS", "RESOLVED", "REJECTED", "CANCELLED"].map((status) => [status, rows.filter((row) => row.status === status).length]))
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được yêu cầu sửa từ Role 2." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin yêu cầu Role 1 sửa chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  try {
    const run = await resolveRun(parsed.data.batchId);
    if (!run || !run.collection_batch_id) return Response.json({ success: false, message: "Không tìm thấy processing run hoặc batch Thu thập gốc." }, { status: 404 });
    const code = memberCode(auth.profile.email, auth.profile.full_name);
    if (!isManager(auth.profile.role) && String(run.assigned_processor_code ?? "").toUpperCase() !== code) return Response.json({ success: false, message: "Chỉ processor đang giữ batch này mới được tạo yêu cầu sửa." }, { status: 403 });

    let rawIds = parsed.data.rawIds;
    let processedQuery = supabaseAdmin!.from("processed_samples").select("sample_id, raw_id, overall_status, processing_note, rejection_reason").eq("processing_run_id", run.id).in("overall_status", ["REVIEW", "REJECTED"]);
    if (rawIds.length) processedQuery = processedQuery.in("raw_id", rawIds);
    const { data: processedRows, error: processedError } = await processedQuery;
    if (processedError) throw new Error(processedError.message);
    rawIds = [...new Set((processedRows ?? []).map((row) => row.raw_id).filter(Boolean))];
    if (!rawIds.length) return Response.json({ success: false, message: "Batch chưa có mẫu REVIEW/REJECTED để yêu cầu Role 1 sửa." }, { status: 400 });

    const [{ data: rawRows, error: rawError }, { data: existing, error: existingError }] = await Promise.all([
      supabaseAdmin!.from("raw_articles").select("*").in("raw_id", rawIds),
      supabaseAdmin!.from("collection_correction_requests").select("raw_id, status").in("raw_id", rawIds).in("status", activeStatuses)
    ]);
    if (rawError) throw new Error(rawError.message);
    if (existingError) { if (tableMissing(existingError.message)) return migrationResponse(); throw new Error(existingError.message); }
    const existingRawIds = new Set((existing ?? []).map((row) => row.raw_id));
    const processedByRawId = new Map((processedRows ?? []).map((row) => [row.raw_id, row]));
    const rows = (rawRows ?? []).filter((row) => !existingRawIds.has(row.raw_id)).map((row) => ({
      raw_id: row.raw_id, processing_run_id: run.id, collection_batch_id: run.collection_batch_id,
      sample_id: processedByRawId.get(row.raw_id)?.sample_id ?? null, source_snapshot_id: run.raw_snapshot_id,
      requested_by: auth.profile.id, requested_by_code: code, issue_type: parsed.data.issueType, reason: parsed.data.reason,
      source_state: { raw: row, processed: processedByRawId.get(row.raw_id) ?? null }, status: "REQUESTED", updated_at: new Date().toISOString()
    }));
    if (!rows.length) return Response.json({ success: true, createdCount: 0, skippedCount: rawIds.length, message: "Các raw này đã có yêu cầu đang chờ xử lý; hệ thống không tạo trùng." });
    const { data: inserted, error: insertError } = await supabaseAdmin!.from("collection_correction_requests").insert(rows).select("id, raw_id");
    if (insertError) throw new Error(insertError.message);
    const today = new Date().toISOString().slice(0, 10);
    const issues = (inserted ?? []).map((row, index) => ({ issue_id: issueId(index), date: today, reported_by: code, team: "Collection", issue_type: "RETURN_FROM_PROCESSING", description: `${parsed.data.reason} raw_id=${row.raw_id}; run=${run.run_code ?? run.id}; correction_request=${row.id}`, affected_file: run.collection_batch_id, priority: "High", status: "Open", owner: "PROJECT_MANAGER", resolution: "Chờ PM duyệt" }));
    const { error: issueError } = await supabaseAdmin!.from("issue_logs").insert(issues);
    if (issueError) throw new Error(issueError.message);
    return Response.json({ success: true, createdCount: rows.length, skippedCount: rawIds.length - rows.length, message: `Đã gửi ${rows.length} yêu cầu cho PM duyệt. Chưa mở batch hoặc sửa raw gốc.` });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tạo được yêu cầu Role 1 sửa." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thao tác yêu cầu sửa chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  try {
    const correction = await loadRequest(parsed.data.requestId);
    if (!correction) return Response.json({ success: false, message: "Không tìm thấy yêu cầu sửa." }, { status: 404 });
    const manager = isManager(auth.profile.role);
    const code = memberCode(auth.profile.email, auth.profile.full_name);
    const now = new Date().toISOString();

    if (parsed.data.action === "APPROVE" || parsed.data.action === "REJECT") {
      if (!manager) return Response.json({ success: false, message: "Chỉ PM được duyệt hoặc từ chối yêu cầu." }, { status: 403 });
      if (correction.status !== "REQUESTED") return Response.json({ success: false, message: `Yêu cầu hiện là ${correction.status}, không còn chờ duyệt.` }, { status: 409 });
      if (parsed.data.action === "APPROVE") {
        const usage = await downstreamUsage(correction.sample_id);
        if (Object.values(usage).some((count) => count > 0)) return Response.json({ success: false, code: "CORRECTION_DOWNSTREAM_LOCKED", message: "Mẫu đã đi Role 3/QC/final nên không thể trả về Role 1 bằng luồng này.", usage }, { status: 409 });
        const correctionBatchId = await createCorrectionBatch(correction);
        const { error } = await supabaseAdmin!.from("collection_correction_requests").update({ status: "APPROVED", reviewed_by: auth.profile.id, reviewed_at: now, review_note: parsed.data.note, updated_at: now }).eq("id", correction.id).eq("status", "REQUESTED");
        if (error) throw new Error(error.message);
        await updateIssue(correction.id, { status: "In Progress", owner: "Collection", resolution: `PM đã duyệt: ${parsed.data.note}` });
        return Response.json({ success: true, correctionBatchId, message: `Đã duyệt ${correction.raw_id} và tạo batch sửa riêng ${correctionBatchId}. Raw/snapshot cũ vẫn chỉ đọc.` });
      }
      const { error } = await supabaseAdmin!.from("collection_correction_requests").update({ status: "REJECTED", reviewed_by: auth.profile.id, reviewed_at: now, review_note: parsed.data.note, updated_at: now }).eq("id", correction.id).eq("status", "REQUESTED");
      if (error) throw new Error(error.message);
      await updateIssue(correction.id, { status: "Closed", owner: code, resolution: `PM từ chối: ${parsed.data.note}` });
      return Response.json({ success: true, message: `Đã từ chối yêu cầu sửa ${correction.raw_id}.` });
    }

    if (parsed.data.action === "START") {
      if (correction.status !== "APPROVED") return Response.json({ success: false, message: "Chỉ yêu cầu đã được PM duyệt mới có thể bắt đầu." }, { status: 409 });
      if (!manager) {
        const { data: batch, error: batchError } = await supabaseAdmin!.from("collection_batches").select("assignee_code").eq("crawl_batch_id", correction.collection_batch_id).maybeSingle();
        if (batchError) throw new Error(batchError.message);
        if (auth.profile.role !== "COLLECTION_MEMBER" || String(batch?.assignee_code ?? "").toUpperCase() !== code) return Response.json({ success: false, message: "Chỉ collector của batch này được nhận sửa." }, { status: 403 });
      }
      const { error } = await supabaseAdmin!.from("collection_correction_requests").update({ status: "IN_PROGRESS", resolution_note: parsed.data.note || `Role 1 ${code} bắt đầu tạo raw thay thế.`, updated_at: now }).eq("id", correction.id).eq("status", "APPROVED");
      if (error) throw new Error(error.message);
      return Response.json({ success: true, message: `Đã nhận yêu cầu ${correction.raw_id}. Hãy tạo raw mới trong batch sửa ${correction.replacement_collection_batch_id}; không sửa raw cũ.` });
    }

    if (parsed.data.action === "RESOLVE") {
      if (!manager && auth.profile.role !== "COLLECTION_MEMBER") return Response.json({ success: false, message: "Bạn không có quyền hoàn tất yêu cầu này." }, { status: 403 });
      if (!manager) {
        const { data: batch, error: batchError } = await supabaseAdmin!.from("collection_batches").select("assignee_code").eq("crawl_batch_id", correction.collection_batch_id).maybeSingle();
        if (batchError) throw new Error(batchError.message);
        if (String(batch?.assignee_code ?? "").toUpperCase() !== code) return Response.json({ success: false, message: "Chỉ collector của batch này được hoàn tất yêu cầu." }, { status: 403 });
      }
      if (!["APPROVED", "IN_PROGRESS"].includes(correction.status)) return Response.json({ success: false, message: `Yêu cầu hiện là ${correction.status}, không thể hoàn tất.` }, { status: 409 });
      if (parsed.data.replacementRawId === correction.raw_id) return Response.json({ success: false, message: "Raw thay thế phải có raw_id mới; không được ghi đè raw cũ." }, { status: 409 });
      const { data: replacement, error: replacementError } = await supabaseAdmin!.from("raw_articles").select("raw_id, crawl_batch_id").eq("raw_id", parsed.data.replacementRawId).maybeSingle();
      if (replacementError) throw new Error(replacementError.message);
      if (!correction.replacement_collection_batch_id) return Response.json({ success: false, message: "Yêu cầu chưa có batch sửa riêng; hãy báo PM duyệt lại." }, { status: 409 });
      if (!replacement || replacement.crawl_batch_id !== correction.replacement_collection_batch_id) return Response.json({ success: false, message: "Raw thay thế không tồn tại hoặc không thuộc đúng batch sửa đã cấp." }, { status: 409 });
      const { data: newItem, error: itemError } = await supabaseAdmin!.from("processing_run_raw_items").select("processing_run_id").eq("raw_id", replacement.raw_id).maybeSingle();
      if (itemError) throw new Error(itemError.message);
      if (!newItem) return Response.json({ success: false, message: "Raw mới chưa được nộp để tạo snapshot/run mới. Hãy gửi batch con sang Xử lý trước khi hoàn tất." }, { status: 409 });
      const { data: newRun, error: runError } = await supabaseAdmin!.from("processing_runs").select("id, raw_snapshot_id").eq("id", newItem.processing_run_id).maybeSingle();
      if (runError) throw new Error(runError.message);
      if (!newRun?.raw_snapshot_id) return Response.json({ success: false, message: "Processing run mới chưa có snapshot; chưa thể đóng yêu cầu." }, { status: 409 });
      const { error } = await supabaseAdmin!.from("collection_correction_requests").update({ status: "RESOLVED", replacement_raw_id: replacement.raw_id, replacement_snapshot_id: newRun.raw_snapshot_id, replacement_processing_run_id: newRun.id, resolved_by: auth.profile.id, resolved_at: now, resolution_note: parsed.data.note, updated_at: now }).eq("id", correction.id).in("status", ["APPROVED", "IN_PROGRESS"]);
      if (error) throw new Error(error.message);
      await updateIssue(correction.id, { status: "Resolved", owner: code, resolution: `${parsed.data.note}; replacement_raw=${replacement.raw_id}; replacement_run=${newRun.id}` });
      return Response.json({ success: true, message: `Đã hoàn tất: ${correction.raw_id} được thay bằng raw mới ${replacement.raw_id} trong snapshot/run mới. Bản cũ vẫn được giữ để audit.` });
    }

    const canCancel = manager || correction.requested_by === auth.profile.id;
    if (!canCancel || !activeStatuses.includes(correction.status)) return Response.json({ success: false, message: "Không thể hủy yêu cầu này." }, { status: 403 });
    const { error } = await supabaseAdmin!.from("collection_correction_requests").update({ status: "CANCELLED", resolved_by: auth.profile.id, resolved_at: now, resolution_note: parsed.data.note, updated_at: now }).eq("id", correction.id).in("status", activeStatuses);
    if (error) throw new Error(error.message);
    await updateIssue(correction.id, { status: "Closed", owner: code, resolution: `Đã hủy: ${parsed.data.note}` });
    return Response.json({ success: true, message: `Đã hủy yêu cầu sửa ${correction.raw_id}.` });
  } catch (error) {
    if (error instanceof Error && tableMissing(error.message)) return migrationResponse();
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không cập nhật được yêu cầu sửa." }, { status: 500 });
  }
}
