import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const strategyKeys = ["HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI"] as const;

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
  confidence: number;
  needs_review: number;
  annotation_note: string | null;
  submitted_at: string;
};

type ProcessedSample = {
  sample_id: string;
  headline_annotation: string;
  source_id: string;
  source_name: string;
  project_category: string;
  publish_month: string | null;
};

function sampleHash(sampleId: string) {
  let hash = 2166136261;
  for (const char of sampleId) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function requiredAnnotators(sampleId: string) {
  return sampleHash(sampleId) % 5 === 0 ? 3 : 2;
}

function hasLabelConflict(submissions: Submission[]) {
  if (new Set(submissions.map((item) => item.clickbait_label)).size > 1) return true;
  return strategyKeys.some((key) => new Set(submissions.map((item) => Number(item[key.toLowerCase() as keyof Submission]))).size > 1);
}

function groupBySample<T extends { sample_id: string }>(rows: T[]) {
  return rows.reduce((map, row) => {
    const current = map.get(row.sample_id) ?? [];
    current.push(row);
    map.set(row.sample_id, current);
    return map;
  }, new Map<string, T[]>());
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "ANNOTATION_MEMBER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  try {
    const [samplesResult, submissionsResult, qcResult, conflictResult, decisionResult] = await Promise.all([
      supabaseAdmin!.from("processed_samples").select("sample_id, headline_annotation, source_id, source_name, project_category, publish_month").eq("overall_status", "VALID").order("sample_id", { ascending: true }).limit(500),
      supabaseAdmin!.from("annotation_submissions").select("sample_id, clickbait_label, hed, bst, att, slf, fsd, cgb, ei, clickbait_evidence, strategy_evidence, confidence, needs_review, annotation_note, submitted_at"),
      supabaseAdmin!.from("qc_reviews").select("id, sample_id, qc_status, issue_type, issue_note, reviewed_at").order("reviewed_at", { ascending: false }),
      supabaseAdmin!.from("conflict_cases").select("id, sample_id, conflict_type, status, case_note, opened_at, resolved_at").order("opened_at", { ascending: false }),
      supabaseAdmin!.from("adjudication_decisions").select("conflict_case_id, decision_id, decided_at")
    ]);

    for (const result of [samplesResult, submissionsResult, qcResult, conflictResult, decisionResult]) {
      if (result.error) throw new Error(result.error.message);
    }

    const samples = (samplesResult.data ?? []) as ProcessedSample[];
    const submissions = (submissionsResult.data ?? []) as Submission[];
    const submissionsBySample = groupBySample(submissions);
    const latestQcBySample = new Map<string, any>();
    for (const review of qcResult.data ?? []) if (!latestQcBySample.has(review.sample_id)) latestQcBySample.set(review.sample_id, review);
    const openConflictBySample = new Map<string, any>();
    const resolvedConflictBySample = new Map<string, any>();
    for (const conflict of conflictResult.data ?? []) {
      if (conflict.status === "OPEN" && !openConflictBySample.has(conflict.sample_id)) openConflictBySample.set(conflict.sample_id, conflict);
      if (conflict.status === "RESOLVED" && !resolvedConflictBySample.has(conflict.sample_id)) resolvedConflictBySample.set(conflict.sample_id, conflict);
    }

    const sampleRows = samples.map((sample) => {
      const sampleSubmissions = submissionsBySample.get(sample.sample_id) ?? [];
      const required = requiredAnnotators(sample.sample_id);
      const hasEnoughSubmissions = sampleSubmissions.length >= required;
      const hasConflict = sampleSubmissions.length > 1 && hasLabelConflict(sampleSubmissions);
      const needsManualReview = sampleSubmissions.some((item) => item.needs_review === 1 || item.confidence === 1);
      const qc = latestQcBySample.get(sample.sample_id) ?? null;
      const openConflict = openConflictBySample.get(sample.sample_id) ?? null;
      const resolvedConflict = resolvedConflictBySample.get(sample.sample_id) ?? null;
      return {
        sampleId: sample.sample_id,
        headline: sample.headline_annotation,
        sourceId: sample.source_id,
        sourceName: sample.source_name,
        category: sample.project_category,
        publishMonth: sample.publish_month,
        requiredAnnotators: required,
        submittedCount: sampleSubmissions.length,
        hasEnoughSubmissions,
        hasConflict,
        needsManualReview,
        qcStatus: qc?.qc_status ?? null,
        issueType: qc?.issue_type ?? null,
        issueNote: qc?.issue_note ?? null,
        conflictId: openConflict?.id ?? resolvedConflict?.id ?? null,
        conflictStatus: openConflict?.status ?? resolvedConflict?.status ?? null,
        finalReady: hasEnoughSubmissions && (qc?.qc_status === "PASS" || Boolean(resolvedConflict)) && !openConflict
      };
    });

    const counts = {
      validProcessed: samples.length,
      enoughAnnotations: sampleRows.filter((item) => item.hasEnoughSubmissions).length,
      waitingAnnotations: sampleRows.filter((item) => !item.hasEnoughSubmissions).length,
      qcPass: sampleRows.filter((item) => item.qcStatus === "PASS").length,
      qcReview: sampleRows.filter((item) => item.qcStatus === "REVIEW").length,
      qcReject: sampleRows.filter((item) => item.qcStatus === "REJECT").length,
      openConflicts: sampleRows.filter((item) => item.conflictStatus === "OPEN").length,
      resolvedConflicts: sampleRows.filter((item) => item.conflictStatus === "RESOLVED").length,
      finalReady: sampleRows.filter((item) => item.finalReady).length,
      decisions: decisionResult.data?.length ?? 0
    };

    return Response.json({ success: true, counts, samples: sampleRows, conflicts: conflictResult.data ?? [], generatedAt: new Date().toISOString() });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Cannot load QC data." }, { status: 500 });
  }
}




