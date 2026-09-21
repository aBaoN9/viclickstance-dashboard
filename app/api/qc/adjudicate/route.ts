import { after } from "next/server";
import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { evidenceAppearsInHeadline, QC_STRATEGY_KEYS } from "@/lib/qc-workflow";
import { syncQualityControlReports } from "@/lib/qc-drive-sync";
import { supabaseAdmin } from "@/lib/supabase-admin";

const binary = z.union([z.literal(0), z.literal(1)]);
const schema = z.object({
  conflictCaseId: z.string().uuid(),
  finalClickbaitLabel: binary,
  finalStrategyLabels: z.object({ HED: binary, BST: binary, ATT: binary, SLF: binary, FSD: binary, CGB: binary, EI: binary }),
  finalEvidence: z.object({ clickbaitEvidence: z.string().max(1000).default(""), strategyEvidence: z.string().max(2000).default("") }),
  decisionNote: z.string().min(5).max(1500),
  guidelineSection: z.string().min(3).max(240).default("Annotation Guideline §24–25"),
  expectedOpenedAt: z.string().optional()
});

function decisionId(sampleId: string) {
  const stamp = new Date().toISOString().replaceAll("-", "").replaceAll(":", "").replaceAll(".", "").replaceAll("T", "").replaceAll("Z", "").slice(0, 14);
  return "ADJ_" + sampleId + "_" + stamp;
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Phán quyết chưa đủ nhãn, evidence hoặc lý do.", issues: parsed.error.flatten() }, { status: 400 });
  try {
    const { data: conflict, error: conflictError } = await supabaseAdmin!.from("conflict_cases").select("id,sample_id,status,conflict_type,opened_at").eq("id", parsed.data.conflictCaseId).maybeSingle();
    if (conflictError) throw new Error(conflictError.message);
    if (!conflict) return Response.json({ success: false, message: "Không tìm thấy conflict." }, { status: 404 });
    if (conflict.status !== "OPEN") return Response.json({ success: false, message: "Conflict này đã được xử lý hoặc lưu trữ." }, { status: 409 });
    if (parsed.data.expectedOpenedAt && parsed.data.expectedOpenedAt !== conflict.opened_at) return Response.json({ success: false, message: "Conflict vừa thay đổi. Hãy tải lại trước khi lưu." }, { status: 409 });
    const [{ data: existingDecision, error: existingError }, { data: sample, error: sampleError }, { data: submissions, error: submissionsError }] = await Promise.all([
      supabaseAdmin!.from("adjudication_decisions").select("id").eq("conflict_case_id", conflict.id).limit(1).maybeSingle(),
      supabaseAdmin!.from("processed_samples").select("sample_id,headline_annotation").eq("sample_id", conflict.sample_id).maybeSingle(),
      supabaseAdmin!.from("annotation_submissions").select("id").eq("sample_id", conflict.sample_id)
    ]);
    if (existingError) throw new Error(existingError.message);
    if (sampleError) throw new Error(sampleError.message);
    if (submissionsError) throw new Error(submissionsError.message);
    if (existingDecision) return Response.json({ success: false, message: "Conflict đã có quyết định phân xử." }, { status: 409 });
    if (!sample) return Response.json({ success: false, message: "Không còn processed sample tương ứng." }, { status: 400 });
    if (!submissions || submissions.length < 2) return Response.json({ success: false, message: "Chưa đủ ít nhất hai submission độc lập để phân xử." }, { status: 400 });
    const positiveStrategies = QC_STRATEGY_KEYS.filter((key) => parsed.data.finalStrategyLabels[key] === 1);
    if (parsed.data.finalClickbaitLabel === 1 && !parsed.data.finalEvidence.clickbaitEvidence.trim()) return Response.json({ success: false, message: "Clickbait dương phải có clickbait evidence." }, { status: 400 });
    if (positiveStrategies.length && !parsed.data.finalEvidence.strategyEvidence.trim()) return Response.json({ success: false, message: "Strategy dương phải có strategy evidence." }, { status: 400 });
    if (parsed.data.finalEvidence.clickbaitEvidence.trim() && !evidenceAppearsInHeadline(sample.headline_annotation, parsed.data.finalEvidence.clickbaitEvidence)) return Response.json({ success: false, message: "Clickbait evidence không nằm trong headline_annotation." }, { status: 400 });
    if (parsed.data.finalEvidence.strategyEvidence.trim() && !evidenceAppearsInHeadline(sample.headline_annotation, parsed.data.finalEvidence.strategyEvidence)) return Response.json({ success: false, message: "Strategy evidence không nằm trong headline_annotation." }, { status: 400 });

    const id = decisionId(conflict.sample_id);
    const { data: decision, error: decisionError } = await supabaseAdmin!.from("adjudication_decisions").insert({
      conflict_case_id: conflict.id,
      decision_id: id,
      final_clickbait_label: parsed.data.finalClickbaitLabel,
      final_strategy_labels: parsed.data.finalStrategyLabels,
      final_evidence: parsed.data.finalEvidence,
      decision_note: parsed.data.decisionNote,
      decided_by: auth.profile.id,
      decided_at: new Date().toISOString()
    }).select("id").single();
    if (decisionError) throw new Error(decisionError.message);
    const { data: updatedConflict, error: updateError } = await supabaseAdmin!.from("conflict_cases").update({ status: "RESOLVED", resolved_at: new Date().toISOString() }).eq("id", conflict.id).eq("status", "OPEN").select("id").maybeSingle();
    if (updateError || !updatedConflict) {
      await supabaseAdmin!.from("adjudication_decisions").delete().eq("id", decision.id);
      return Response.json({ success: false, message: "Conflict vừa được người khác xử lý. Quyết định trùng đã được hủy." }, { status: 409 });
    }
    const finalDecision = JSON.stringify({ clickbait_label: parsed.data.finalClickbaitLabel, ...parsed.data.finalStrategyLabels, ...parsed.data.finalEvidence });
    const { error: logError } = await supabaseAdmin!.from("annotation_decision_logs").insert({
      decision_id: id,
      headline_example: sample.headline_annotation,
      disputed_labels: conflict.conflict_type,
      final_decision: finalDecision,
      reason: parsed.data.decisionNote,
      guideline_section: parsed.data.guidelineSection,
      decision_date: new Date().toISOString().slice(0, 10),
      approved_by: auth.profile.id,
      created_at: new Date().toISOString()
    });
    if (logError) throw new Error(logError.message);
    const { error: qcError } = await supabaseAdmin!.from("qc_reviews").insert({ sample_id: conflict.sample_id, reviewer_id: auth.profile.id, qc_status: "PASS", issue_type: "ADJUDICATED", issue_note: parsed.data.decisionNote, reviewed_at: new Date().toISOString() });
    if (qcError) throw new Error(qcError.message);
    await supabaseAdmin!.from("annotation_assignments").update({ status: "REVIEWED" }).eq("sample_id", conflict.sample_id).eq("status", "SUBMITTED");
    after(async () => { try { await syncQualityControlReports(); } catch (error) { console.error("QC Drive sync failed:", error); } });
    return Response.json({ success: true, sampleId: conflict.sample_id, decisionId: id, message: "Đã lưu phán quyết và decision log; submission gốc không bị thay đổi." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không lưu được phân xử." }, { status: 500 });
  }
}
