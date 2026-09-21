import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { loadQcWorkspaceData } from "@/lib/qc-data";
import { isManualQcOverridableIssue } from "@/lib/qc-workflow";
import { supabaseAdmin } from "@/lib/supabase-admin";

const schema = z.object({
  sampleId: z.string().min(1),
  action: z.enum(["PASS", "REJECT", "OPEN_CONFLICT", "RETURN_FOR_REANNOTATION"]),
  issueType: z.string().max(160).optional().default(""),
  issueNote: z.string().max(1500).optional().default(""),
  expectedReviewedAt: z.string().nullable().optional()
});

async function ensureConflict(sampleId: string, conflictType: string, note: string) {
  const { data: existing, error: existingError } = await supabaseAdmin!.from("conflict_cases").select("id").eq("sample_id", sampleId).eq("status", "OPEN").limit(1).maybeSingle();
  if (existingError) throw new Error(existingError.message);
  if (existing) return existing.id as string;
  const { data, error } = await supabaseAdmin!.from("conflict_cases").insert({ sample_id: sampleId, conflict_type: conflictType, status: "OPEN", case_note: note }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

async function createReannotationAssignment(sampleId: string) {
  const [{ data: existing, error: existingError }, { data: profiles, error: profileError }] = await Promise.all([
    supabaseAdmin!.from("annotation_assignments").select("id,annotation_batch_id,annotator_id,status").eq("sample_id", sampleId),
    supabaseAdmin!.from("profiles").select("id,full_name").eq("role", "ANNOTATION_MEMBER").eq("is_active", true)
  ]);
  if (existingError) throw new Error(existingError.message);
  if (profileError) throw new Error(profileError.message);
  const assignedIds = new Set((existing ?? []).map((item) => item.annotator_id).filter(Boolean));
  const candidates = (profiles ?? []).filter((item) => !assignedIds.has(item.id));
  if (!candidates.length) throw new Error("Không còn annotator độc lập để gán lại mẫu này.");
  const candidateIds = candidates.map((item) => item.id);
  const { data: workload, error: workloadError } = await supabaseAdmin!.from("annotation_assignments").select("annotator_id").in("annotator_id", candidateIds);
  if (workloadError) throw new Error(workloadError.message);
  const counts = new Map<string, number>();
  for (const row of workload ?? []) counts.set(row.annotator_id, (counts.get(row.annotator_id) ?? 0) + 1);
  const picked = [...candidates].sort((left, right) => (counts.get(left.id) ?? 0) - (counts.get(right.id) ?? 0))[0];
  const annotationBatchId = existing?.[0]?.annotation_batch_id ?? "ANN_QC_REWORK_" + new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const { error: batchError } = await supabaseAdmin!.from("annotation_batches").upsert({ annotation_batch_id: annotationBatchId, batch_status: "ASSIGNED", sample_count: 1, updated_at: new Date().toISOString() }, { onConflict: "annotation_batch_id" });
  if (batchError) throw new Error(batchError.message);
  const { data: assignment, error } = await supabaseAdmin!.from("annotation_assignments").insert({
    annotation_batch_id: annotationBatchId,
    sample_id: sampleId,
    annotator_id: picked.id,
    status: "NOT_STARTED",
    assignment_note: "qc_reannotation=true; assigned_by=PM; original_submissions_immutable=true"
  }).select("id").single();
  if (error) throw new Error(error.message);
  return { assignmentId: assignment.id as string, annotatorId: picked.id as string, annotatorName: picked.full_name as string };
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Quyết định QC không hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  try {
    const workspace = await loadQcWorkspaceData();
    const sample = workspace.rows.find((item) => item.sampleId === parsed.data.sampleId);
    if (!sample) return Response.json({ success: false, message: "Không tìm thấy mẫu VALID cần QC." }, { status: 404 });
    if ((parsed.data.expectedReviewedAt ?? null) !== (sample.reviewedAt ?? null)) return Response.json({ success: false, message: "Mẫu vừa được người khác cập nhật. Hãy tải lại trước khi lưu." }, { status: 409 });
    if (parsed.data.action !== "PASS" && parsed.data.issueNote.trim().length < 5) return Response.json({ success: false, message: "Cần ghi lý do rõ ràng cho quyết định không PASS." }, { status: 400 });
    if (parsed.data.action === "PASS") {
      if (!sample.hasEnoughSubmissions) return Response.json({ success: false, message: "Mẫu chưa đủ annotator độc lập." }, { status: 400 });
      const blockingIssues = sample.validationIssues.filter((issue) => !isManualQcOverridableIssue(issue.code));
      if (blockingIssues.length || sample.disagreements.length) return Response.json({ success: false, message: "Mẫu còn lỗi nhãn/evidence hoặc bất đồng; phải mở conflict hoặc gán lại thay vì PASS." }, { status: 400 });
      if (sample.conflictStatus === "OPEN") return Response.json({ success: false, message: "Mẫu còn conflict đang mở." }, { status: 400 });
      if (sample.conflictStatus === "RESOLVED" && !sample.decision) return Response.json({ success: false, message: "Conflict đã đóng nhưng chưa có quyết định phân xử." }, { status: 400 });
      const overriddenWarnings = sample.validationIssues.filter((issue) => isManualQcOverridableIssue(issue.code));
      const defaultNote = overriddenWarnings.length
        ? `PM đã kiểm tra thủ công và chấp nhận mẫu; cảnh báo được xác nhận: ${[...new Set(overriddenWarnings.map((issue) => issue.code))].join(", ")}.`
        : "PM đã kiểm tra và chấp nhận mẫu.";
      const { error } = await supabaseAdmin!.from("qc_reviews").insert({ sample_id: sample.sampleId, reviewer_id: auth.profile.id, qc_status: "PASS", issue_type: overriddenWarnings.length ? "MANUAL_QC_OVERRIDE" : "MANUAL_QC_PASS", issue_note: parsed.data.issueNote.trim() || defaultNote, reviewed_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      await supabaseAdmin!.from("annotation_assignments").update({ status: "REVIEWED" }).eq("sample_id", sample.sampleId).eq("status", "SUBMITTED");
      return Response.json({ success: true, sampleId: sample.sampleId, message: "Đã PASS mẫu sau QC." });
    }
    if (parsed.data.action === "REJECT") {
      const { error } = await supabaseAdmin!.from("qc_reviews").insert({ sample_id: sample.sampleId, reviewer_id: auth.profile.id, qc_status: "REJECT", issue_type: parsed.data.issueType.trim() || "QC_REJECT", issue_note: parsed.data.issueNote.trim(), reviewed_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      return Response.json({ success: true, sampleId: sample.sampleId, message: "Đã loại mẫu khỏi final-ready; dữ liệu gốc vẫn được giữ." });
    }
    const conflictType = parsed.data.action === "RETURN_FOR_REANNOTATION" ? "REANNOTATION_REQUIRED" : parsed.data.issueType.trim() || [...sample.disagreements, ...sample.validationIssues.map((item) => item.code)].join("+") || "MANUAL_REVIEW";
    const conflictId = await ensureConflict(sample.sampleId, conflictType, parsed.data.issueNote.trim());
    const { error: reviewError } = await supabaseAdmin!.from("qc_reviews").insert({ sample_id: sample.sampleId, reviewer_id: auth.profile.id, qc_status: "REVIEW", issue_type: conflictType, issue_note: parsed.data.issueNote.trim(), reviewed_at: new Date().toISOString() });
    if (reviewError) throw new Error(reviewError.message);
    const reannotation = parsed.data.action === "RETURN_FOR_REANNOTATION" ? await createReannotationAssignment(sample.sampleId) : null;
    return Response.json({ success: true, sampleId: sample.sampleId, conflictId, reannotation, message: reannotation ? "Đã giữ kết quả cũ và giao thêm một lượt gán nhãn độc lập." : "Đã mở conflict để phân xử." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không lưu được quyết định QC." }, { status: 500 });
  }
}
