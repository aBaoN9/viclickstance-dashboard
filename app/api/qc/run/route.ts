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
  confidence: number;
  needs_review: number;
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

function groupBySample<T extends { sample_id: string }>(rows: T[]) {
  return rows.reduce((map, row) => {
    const current = map.get(row.sample_id) ?? [];
    current.push(row);
    map.set(row.sample_id, current);
    return map;
  }, new Map<string, T[]>());
}

function conflictType(submissions: Submission[]) {
  const conflicts: string[] = [];
  if (new Set(submissions.map((item) => item.clickbait_label)).size > 1) conflicts.push("CLICKBAIT_LABEL");
  for (const key of strategyKeys) if (new Set(submissions.map((item) => Number(item[key.toLowerCase() as keyof Submission]))).size > 1) conflicts.push(key);
  if (submissions.some((item) => item.needs_review === 1 || item.confidence === 1)) conflicts.push("ANNOTATOR_REVIEW_FLAG");
  return conflicts.join("+");
}

async function writeQcReview(sampleId: string, reviewerId: string, status: "PASS" | "REVIEW" | "REJECT", issueType: string | null, issueNote: string | null, latestBySample: Map<string, any>) {
  const existing = latestBySample.get(sampleId);
  const payload = { sample_id: sampleId, reviewer_id: reviewerId, qc_status: status, issue_type: issueType, issue_note: issueNote, reviewed_at: new Date().toISOString() };
  if (existing?.id) {
    const { error } = await supabaseAdmin!.from("qc_reviews").update(payload).eq("id", existing.id);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await supabaseAdmin!.from("qc_reviews").insert(payload);
  if (error) throw new Error(error.message);
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;

  try {
    const [samplesResult, submissionsResult, qcResult, conflictsResult] = await Promise.all([
      supabaseAdmin!.from("processed_samples").select("sample_id").eq("overall_status", "VALID"),
      supabaseAdmin!.from("annotation_submissions").select("sample_id, clickbait_label, hed, bst, att, slf, fsd, cgb, ei, confidence, needs_review"),
      supabaseAdmin!.from("qc_reviews").select("id, sample_id, qc_status, reviewed_at").order("reviewed_at", { ascending: false }),
      supabaseAdmin!.from("conflict_cases").select("id, sample_id, status")
    ]);
    for (const result of [samplesResult, submissionsResult, qcResult, conflictsResult]) if (result.error) throw new Error(result.error.message);

    const submissionsBySample = groupBySample((submissionsResult.data ?? []) as Submission[]);
    const latestQcBySample = new Map<string, any>();
    for (const review of qcResult.data ?? []) if (!latestQcBySample.has(review.sample_id)) latestQcBySample.set(review.sample_id, review);
    const openConflictBySample = new Map<string, any>();
    for (const conflict of conflictsResult.data ?? []) if (conflict.status === "OPEN" && !openConflictBySample.has(conflict.sample_id)) openConflictBySample.set(conflict.sample_id, conflict);

    let pass = 0;
    let review = 0;
    let skipped = 0;
    let opened = 0;

    for (const sample of samplesResult.data ?? []) {
      const sampleId = sample.sample_id as string;
      const submissions = submissionsBySample.get(sampleId) ?? [];
      if (submissions.length < requiredAnnotators(sampleId)) {
        skipped += 1;
        continue;
      }
      const type = conflictType(submissions);
      if (type) {
        await writeQcReview(sampleId, auth.profile.id, "REVIEW", type, "Annotation labels or review flags need adjudication.", latestQcBySample);
        if (!openConflictBySample.has(sampleId)) {
          const { error } = await supabaseAdmin!.from("conflict_cases").insert({ sample_id: sampleId, conflict_type: type, status: "OPEN", case_note: "Created by QC run." });
          if (error) throw new Error(error.message);
          opened += 1;
        }
        review += 1;
      } else {
        await writeQcReview(sampleId, auth.profile.id, "PASS", null, "Annotation agreement passed QC.", latestQcBySample);
        await supabaseAdmin!.from("annotation_assignments").update({ status: "REVIEWED" }).eq("sample_id", sampleId).eq("status", "SUBMITTED");
        pass += 1;
      }
    }

    return Response.json({ success: true, pass, review, skipped, opened, message: "QC run completed." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Cannot run QC." }, { status: 500 });
  }
}




