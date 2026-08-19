import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const strategyKeys = ["HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI"] as const;

type StrategyKey = (typeof strategyKeys)[number];

type Submission = {
  sample_id: string;
  clickbait_label: number;
  hed: number;
  bst: number;
  att: number;
  slf: number;
  fsd: number;
  cgb: number;
  ei: number;
  clickbait_evidence: string | null;
  strategy_evidence: string | null;
  annotation_note: string | null;
};

const schema = z.object({
  conflictCaseId: z.string().uuid(),
  finalClickbaitLabel: z.union([z.literal(0), z.literal(1)]).optional(),
  finalStrategyLabels: z.object({
    HED: z.union([z.literal(0), z.literal(1)]).optional(),
    BST: z.union([z.literal(0), z.literal(1)]).optional(),
    ATT: z.union([z.literal(0), z.literal(1)]).optional(),
    SLF: z.union([z.literal(0), z.literal(1)]).optional(),
    FSD: z.union([z.literal(0), z.literal(1)]).optional(),
    CGB: z.union([z.literal(0), z.literal(1)]).optional(),
    EI: z.union([z.literal(0), z.literal(1)]).optional()
  }).optional(),
  finalEvidence: z.object({
    clickbaitEvidence: z.string().optional(),
    strategyEvidence: z.string().optional()
  }).optional(),
  decisionNote: z.string().min(3).max(1000).default("QC adjudication decision.")
});

function majority(values: number[]) {
  const ones = values.filter((value) => value === 1).length;
  return ones >= Math.ceil(values.length / 2) ? 1 : 0;
}

function decisionId(sampleId: string) {
  const stamp = new Date().toISOString().replaceAll("-", "").replaceAll(":", "").replaceAll(".", "").replaceAll("T", "").replaceAll("Z", "").slice(0, 14);
  return "ADJ_" + sampleId + "_" + stamp;
}

function buildMajorityDecision(submissions: Submission[]) {
  const first = submissions[0];
  const labels: Record<StrategyKey, number> = {
    HED: majority(submissions.map((item) => item.hed)),
    BST: majority(submissions.map((item) => item.bst)),
    ATT: majority(submissions.map((item) => item.att)),
    SLF: majority(submissions.map((item) => item.slf)),
    FSD: majority(submissions.map((item) => item.fsd)),
    CGB: majority(submissions.map((item) => item.cgb)),
    EI: majority(submissions.map((item) => item.ei))
  };
  return {
    clickbaitLabel: majority(submissions.map((item) => item.clickbait_label)),
    labels,
    evidence: {
      clickbaitEvidence: first?.clickbait_evidence ?? "",
      strategyEvidence: first?.strategy_evidence ?? ""
    }
  };
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Invalid adjudication payload.", issues: parsed.error.flatten() }, { status: 400 });

  try {
    const { data: conflict, error: conflictError } = await supabaseAdmin!
      .from("conflict_cases")
      .select("id, sample_id, status, conflict_type")
      .eq("id", parsed.data.conflictCaseId)
      .maybeSingle();
    if (conflictError) throw new Error(conflictError.message);
    if (!conflict) return Response.json({ success: false, message: "Conflict case not found." }, { status: 404 });

    const { data: submissions, error: submissionsError } = await supabaseAdmin!
      .from("annotation_submissions")
      .select("sample_id, clickbait_label, hed, bst, att, slf, fsd, cgb, ei, clickbait_evidence, strategy_evidence, annotation_note")
      .eq("sample_id", conflict.sample_id);
    if (submissionsError) throw new Error(submissionsError.message);
    if (!submissions?.length) return Response.json({ success: false, message: "No annotation submissions for this sample." }, { status: 400 });

    const majorityDecision = buildMajorityDecision(submissions as Submission[]);
    const finalStrategyLabels = { ...majorityDecision.labels, ...(parsed.data.finalStrategyLabels ?? {}) };
    const finalEvidence = { ...majorityDecision.evidence, ...(parsed.data.finalEvidence ?? {}) };
    const finalClickbaitLabel = parsed.data.finalClickbaitLabel ?? majorityDecision.clickbaitLabel;

    const { error: decisionError } = await supabaseAdmin!.from("adjudication_decisions").insert({
      conflict_case_id: conflict.id,
      decision_id: decisionId(conflict.sample_id),
      final_clickbait_label: finalClickbaitLabel,
      final_strategy_labels: finalStrategyLabels,
      final_evidence: finalEvidence,
      decision_note: parsed.data.decisionNote,
      decided_by: auth.profile.id,
      decided_at: new Date().toISOString()
    });
    if (decisionError) throw new Error(decisionError.message);

    const { error: conflictUpdateError } = await supabaseAdmin!
      .from("conflict_cases")
      .update({ status: "RESOLVED", resolved_at: new Date().toISOString() })
      .eq("id", conflict.id);
    if (conflictUpdateError) throw new Error(conflictUpdateError.message);

    const { data: latestQc } = await supabaseAdmin!.from("qc_reviews").select("id").eq("sample_id", conflict.sample_id).order("reviewed_at", { ascending: false }).limit(1).maybeSingle();
    const qcPayload = { sample_id: conflict.sample_id, reviewer_id: auth.profile.id, qc_status: "PASS", issue_type: "ADJUDICATED", issue_note: parsed.data.decisionNote, reviewed_at: new Date().toISOString() };
    if (latestQc?.id) await supabaseAdmin!.from("qc_reviews").update(qcPayload).eq("id", latestQc.id);
    else await supabaseAdmin!.from("qc_reviews").insert(qcPayload);

    await supabaseAdmin!.from("annotation_assignments").update({ status: "REVIEWED" }).eq("sample_id", conflict.sample_id).eq("status", "SUBMITTED");

    return Response.json({ success: true, sampleId: conflict.sample_id, message: "Adjudication saved." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Cannot save adjudication." }, { status: 500 });
  }
}



