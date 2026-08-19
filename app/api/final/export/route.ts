import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isGoogleDriveConfigured, uploadFinalDatasetToDrive } from "@/lib/google-drive";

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
  annotation_note: string | null;
};

type ProcessedSample = {
  sample_id: string;
  raw_id: string;
  source_id: string;
  source_name: string;
  article_url: string;
  canonical_url_clean: string;
  headline_raw: string;
  headline_annotation: string;
  lead_clean: string | null;
  thumbnail_image_path: string | null;
  standard_image_path: string | null;
  original_image_path: string | null;
  publish_datetime_iso: string;
  project_category: string;
  image_status: string | null;
  duplicate_status: string | null;
};

type RawArticle = {
  raw_id: string;
  crawl_datetime_iso: string;
  thumbnail_url: string;
};

const schema = z.object({
  version: z.string().min(3).max(40).default("v1.0-draft"),
  freeze: z.boolean().default(false)
});

function majority(values: number[]) {
  const ones = values.filter((value) => value === 1).length;
  return ones >= Math.ceil(values.length / 2) ? 1 : 0;
}

function groupBySample<T extends { sample_id: string }>(rows: T[]) {
  return rows.reduce((map, row) => {
    const current = map.get(row.sample_id) ?? [];
    current.push(row);
    map.set(row.sample_id, current);
    return map;
  }, new Map<string, T[]>());
}

function consensus(submissions: Submission[]) {
  const first = submissions[0];
  return {
    clickbait_label: majority(submissions.map((item) => item.clickbait_label)),
    HED: majority(submissions.map((item) => item.hed)),
    BST: majority(submissions.map((item) => item.bst)),
    ATT: majority(submissions.map((item) => item.att)),
    SLF: majority(submissions.map((item) => item.slf)),
    FSD: majority(submissions.map((item) => item.fsd)),
    CGB: majority(submissions.map((item) => item.cgb)),
    EI: majority(submissions.map((item) => item.ei)),
    evidence_spans: [first?.clickbait_evidence, first?.strategy_evidence].filter(Boolean).join(" | "),
    annotation_note: submissions.map((item) => item.annotation_note).filter(Boolean).join(" | ")
  };
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ success: false, message: "Invalid final export payload.", issues: parsed.error.flatten() }, { status: 400 });

  try {
    const [samplesResult, rawResult, submissionsResult, qcResult, conflictsResult, decisionsResult] = await Promise.all([
      supabaseAdmin!.from("processed_samples").select("sample_id, raw_id, source_id, source_name, article_url, canonical_url_clean, headline_raw, headline_annotation, lead_clean, thumbnail_image_path, standard_image_path, original_image_path, publish_datetime_iso, project_category, image_status, duplicate_status").eq("overall_status", "VALID"),
      supabaseAdmin!.from("raw_articles").select("raw_id, crawl_datetime_iso, thumbnail_url"),
      supabaseAdmin!.from("annotation_submissions").select("sample_id, clickbait_label, hed, bst, att, slf, fsd, cgb, ei, clickbait_evidence, strategy_evidence, annotation_note"),
      supabaseAdmin!.from("qc_reviews").select("sample_id, qc_status, reviewed_at").order("reviewed_at", { ascending: false }),
      supabaseAdmin!.from("conflict_cases").select("id, sample_id, status"),
      supabaseAdmin!.from("adjudication_decisions").select("conflict_case_id, decision_id, final_clickbait_label, final_strategy_labels, final_evidence, decision_note, decided_at")
    ]);
    for (const result of [samplesResult, rawResult, submissionsResult, qcResult, conflictsResult, decisionsResult]) if (result.error) throw new Error(result.error.message);

    const rawById = new Map((rawResult.data ?? []).map((row) => [row.raw_id, row as RawArticle]));
    const submissionsBySample = groupBySample((submissionsResult.data ?? []) as Submission[]);
    const latestQcBySample = new Map<string, any>();
    for (const review of qcResult.data ?? []) if (!latestQcBySample.has(review.sample_id)) latestQcBySample.set(review.sample_id, review);
    const openConflictBySample = new Map<string, any>();
    const resolvedConflictBySample = new Map<string, any>();
    for (const conflict of conflictsResult.data ?? []) {
      if (conflict.status === "OPEN") openConflictBySample.set(conflict.sample_id, conflict);
      if (conflict.status === "RESOLVED") resolvedConflictBySample.set(conflict.sample_id, conflict);
    }
    const decisionByConflict = new Map((decisionsResult.data ?? []).map((row) => [row.conflict_case_id, row]));

    const records = ((samplesResult.data ?? []) as ProcessedSample[]).flatMap((sample) => {
      const qc = latestQcBySample.get(sample.sample_id);
      const openConflict = openConflictBySample.get(sample.sample_id);
      const resolvedConflict = resolvedConflictBySample.get(sample.sample_id);
      if (openConflict || qc?.qc_status !== "PASS") return [];
      const submissions = submissionsBySample.get(sample.sample_id) ?? [];
      if (!submissions.length) return [];
      const raw = rawById.get(sample.raw_id);
      const base = consensus(submissions);
      const decision = resolvedConflict ? decisionByConflict.get(resolvedConflict.id) : null;
      const finalLabels = decision?.final_strategy_labels as Record<string, number> | null;
      const finalEvidence = decision?.final_evidence as Record<string, string> | null;
      return [{
        version: parsed.data.version,
        sample_id: sample.sample_id,
        source: sample.source_name || sample.source_id,
        category: sample.project_category,
        url: sample.canonical_url_clean || sample.article_url,
        publish_datetime: sample.publish_datetime_iso,
        headline_raw: sample.headline_raw,
        headline_clean: sample.headline_annotation,
        lead: sample.lead_clean,
        thumbnail_url: raw?.thumbnail_url ?? sample.thumbnail_image_path,
        image_path: sample.standard_image_path ?? sample.original_image_path ?? "",
        crawl_datetime: raw?.crawl_datetime_iso ?? new Date().toISOString(),
        image_status: sample.image_status,
        duplicate_status: sample.duplicate_status,
        clickbait_label: decision?.final_clickbait_label ?? base.clickbait_label,
        HED: finalLabels?.HED ?? base.HED,
        BST: finalLabels?.BST ?? base.BST,
        ATT: finalLabels?.ATT ?? base.ATT,
        SLF: finalLabels?.SLF ?? base.SLF,
        FSD: finalLabels?.FSD ?? base.FSD,
        CGB: finalLabels?.CGB ?? base.CGB,
        EI: finalLabels?.EI ?? base.EI,
        evidence_spans: finalEvidence ? [finalEvidence.clickbaitEvidence, finalEvidence.strategyEvidence].filter(Boolean).join(" | ") : base.evidence_spans,
        annotator_id: decision?.decision_id ?? "CONSENSUS",
        annotation_note: decision?.decision_note ?? base.annotation_note
      }];
    });

    const datasetPath = "06_Final_Dataset/ViClickStance_" + parsed.data.version + ".csv";
    const versionPayload = {
      version: parsed.data.version,
      status: parsed.data.freeze ? "FROZEN" : "DRAFT",
      frozen_by: parsed.data.freeze ? auth.profile.id : null,
      frozen_at: parsed.data.freeze ? new Date().toISOString() : null,
      dataset_path: datasetPath,
      data_dictionary_path: "06_Final_Dataset/Data_Dictionary.xlsx",
      datasheet_path: "06_Final_Dataset/Datasheet.docx",
      statistics_path: "06_Final_Dataset/Dataset_Statistics.xlsx",
      changelog_path: "06_Final_Dataset/Changelog.md",
      note: "Materialized from QC PASS and resolved adjudication cases.",
      updated_at: new Date().toISOString()
    };
    const { data: versionRow, error: versionError } = await supabaseAdmin!.from("dataset_versions").upsert(versionPayload, { onConflict: "version" }).select("id").single();
    if (versionError) throw new Error(versionError.message);

    if (records.length) {
      const { error: recordsError } = await supabaseAdmin!.from("final_dataset_records").upsert(records, { onConflict: "version,sample_id" });
      if (recordsError) throw new Error(recordsError.message);
    }

    let driveResult: Awaited<ReturnType<typeof uploadFinalDatasetToDrive>> | null = null;
    let driveWarning = "";
    if (isGoogleDriveConfigured()) {
      try {
        driveResult = await uploadFinalDatasetToDrive({
          version: parsed.data.version,
          records,
          generatedBy: auth.profile.id
        });
      } catch (driveError) {
        driveWarning = driveError instanceof Error ? driveError.message : "Không tạo được final dataset trên Drive.";
      }
    }

    await supabaseAdmin!.from("export_jobs").insert({
      dataset_version_id: versionRow.id,
      export_type: "FINAL_DATASET_MATERIALIZE",
      status: "COMPLETED",
      runtime_storage_path: datasetPath,
      drive_storage_path: driveResult?.basePath ?? null,
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      job_note: "Materialized " + records.length + " final records."
    });

    return Response.json({ success: true, version: parsed.data.version, recordCount: records.length, datasetPath, drive: driveResult, driveWarning });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Cannot materialize final dataset." }, { status: 500 });
  }
}






