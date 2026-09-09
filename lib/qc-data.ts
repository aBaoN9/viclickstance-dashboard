import "server-only";
import { buildQcAssessment, QC_STRATEGY_KEYS, qcBinary, type QcSubmissionInput } from "@/lib/qc-workflow";
import { supabaseAdmin } from "@/lib/supabase-admin";

type AnyRow = Record<string, any>;

async function fetchAll(table: string, columns: string, configure?: (query: any) => any) {
  const rows: AnyRow[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let query: any = supabaseAdmin!.from(table).select(columns).range(from, from + pageSize - 1);
    if (configure) query = configure(query);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function groupBy<T extends Record<string, any>>(rows: T[], key: keyof T) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const value = String(row[key] ?? "");
    const current = map.get(value) ?? [];
    current.push(row);
    map.set(value, current);
  }
  return map;
}

function codeFromProfile(profile: AnyRow | null | undefined) {
  return profile?.full_name?.match(/^([A-Z]\d{2})\b/i)?.[1]?.toUpperCase() ?? profile?.full_name ?? "--";
}

function objectValue(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {}
  }
  return {};
}

export async function loadQcWorkspaceData() {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase server.");
  const [samples, rawRows, assignments, submissions, reviews, conflicts, decisions, runs, batches, projectBatches] = await Promise.all([
    fetchAll("processed_samples", "sample_id,raw_id,processing_run_id,headline_raw,headline_annotation,lead_clean,body_excerpt_clean,source_id,source_name,project_category,publish_month,publish_datetime_iso,canonical_url_clean,article_url,thumbnail_image_path,standard_image_path,original_image_path,image_status,duplicate_status,overall_status,rejection_reason,processing_note,updated_at", (query) => query.eq("overall_status", "VALID").order("sample_id", { ascending: true })),
    fetchAll("raw_articles", "raw_id,thumbnail_url,drive_upload_status,crawl_batch_id,crawl_datetime_iso"),
    fetchAll("annotation_assignments", "id,annotation_batch_id,sample_id,annotator_id,status,assigned_at,due_at,submitted_at,assignment_note,profiles:annotator_id(id,full_name,role)", (query) => query.order("assigned_at", { ascending: true })),
    fetchAll("annotation_submissions", "id,assignment_id,sample_id,clickbait_label,hed,bst,att,slf,fsd,cgb,ei,clickbait_evidence,strategy_evidence,confidence,needs_review,annotation_note,submitted_at"),
    fetchAll("qc_reviews", "id,sample_id,reviewer_id,qc_status,issue_type,issue_note,reviewed_at", (query) => query.order("reviewed_at", { ascending: false })),
    fetchAll("conflict_cases", "id,sample_id,conflict_type,status,case_note,opened_at,resolved_at", (query) => query.order("opened_at", { ascending: false })),
    fetchAll("adjudication_decisions", "id,conflict_case_id,decision_id,final_clickbait_label,final_strategy_labels,final_evidence,decision_note,decided_by,decided_at", (query) => query.order("decided_at", { ascending: false })),
    fetchAll("processing_runs", "id,run_code,collection_batch_id,assigned_processor_code,status"),
    fetchAll("collection_batches", "crawl_batch_id,project_batch_id,source_id,batch_month,project_category,assignee_code,status"),
    fetchAll("project_batches", "id,project_batch_code,batch_title,month_start,month_end,status")
  ]);

  const rawById = new Map(rawRows.map((row) => [row.raw_id, row]));
  const assignmentsBySample = groupBy(assignments, "sample_id");
  const assignmentById = new Map(assignments.map((row) => [row.id, row]));
  const submissionsBySample = groupBy(submissions, "sample_id");
  const reviewsBySample = groupBy(reviews, "sample_id");
  const conflictsBySample = groupBy(conflicts, "sample_id");
  const decisionsByConflict = groupBy(decisions, "conflict_case_id");
  const runById = new Map(runs.map((row) => [row.id, row]));
  const batchById = new Map(batches.map((row) => [row.crawl_batch_id, row]));
  const projectBatchById = new Map(projectBatches.map((row) => [row.id, row]));

  const rows = samples.map((sample) => {
    const sampleAssignments = assignmentsBySample.get(sample.sample_id) ?? [];
    const normalizedSubmissions: QcSubmissionInput[] = (submissionsBySample.get(sample.sample_id) ?? []).map((submission) => {
      const assignment = assignmentById.get(submission.assignment_id);
      const profile = assignment?.profiles;
      return {
        assignmentId: submission.assignment_id,
        annotatorId: assignment?.annotator_id ?? submission.assignment_id,
        clickbaitLabel: qcBinary(submission.clickbait_label),
        strategies: Object.fromEntries(QC_STRATEGY_KEYS.map((key) => [key, qcBinary(submission[key.toLowerCase()])])) as QcSubmissionInput["strategies"],
        clickbaitEvidence: submission.clickbait_evidence ?? "",
        strategyEvidence: submission.strategy_evidence ?? "",
        confidence: Number(submission.confidence ?? 0),
        needsReview: qcBinary(submission.needs_review),
        annotationNote: submission.annotation_note ?? "",
        assignedAt: assignment?.assigned_at ?? null,
        submittedAt: submission.submitted_at ?? assignment?.submitted_at ?? null,
        annotatorCode: codeFromProfile(profile),
        annotatorName: profile?.full_name ?? null
      } as QcSubmissionInput & { annotatorCode: string; annotatorName: string | null };
    });
    const latestQc = (reviewsBySample.get(sample.sample_id) ?? [])[0] ?? null;
    const sampleConflicts = conflictsBySample.get(sample.sample_id) ?? [];
    const openConflict = sampleConflicts.find((item) => item.status === "OPEN") ?? null;
    const resolvedConflicts = sampleConflicts.filter((item) => item.status === "RESOLVED");
    const resolvedConflict = resolvedConflicts.find((item) => (decisionsByConflict.get(item.id) ?? []).length > 0) ?? resolvedConflicts[0] ?? null;
    const decision = resolvedConflict ? (decisionsByConflict.get(resolvedConflict.id) ?? [])[0] ?? null : null;
    const finalStrategyLabels = objectValue(decision?.final_strategy_labels);
    const finalEvidence = objectValue(decision?.final_evidence);
    const normalizedDecision = decision ? {
      finalClickbaitLabel: decision.final_clickbait_label,
      finalStrategyLabels,
      clickbaitEvidence: typeof finalEvidence.clickbaitEvidence === "string" ? finalEvidence.clickbaitEvidence : "",
      strategyEvidence: typeof finalEvidence.strategyEvidence === "string" ? finalEvidence.strategyEvidence : "",
      decisionNote: typeof decision.decision_note === "string" ? decision.decision_note : ""
    } : null;
    const pendingReannotation = sampleAssignments.some((item) => item.assignment_note?.includes("qc_reannotation=true") && !["SUBMITTED", "REVIEWED"].includes(item.status));
    const raw = rawById.get(sample.raw_id);
    const run = runById.get(sample.processing_run_id);
    const batch = batchById.get(run?.collection_batch_id);
    const projectBatch = projectBatchById.get(batch?.project_batch_id);
    const assessment = buildQcAssessment({
      sampleId: sample.sample_id,
      headline: sample.headline_annotation ?? "",
      submissions: normalizedSubmissions,
      latestQcStatus: latestQc?.qc_status ?? null,
      openConflict: Boolean(openConflict),
      resolvedConflict: Boolean(resolvedConflict),
      decision: normalizedDecision,
      dependencyOk: Boolean(raw && sample.processing_run_id),
      pendingReannotation
    });
    return {
      sampleId: sample.sample_id,
      rawId: sample.raw_id,
      headline: sample.headline_annotation,
      headlineRaw: sample.headline_raw,
      lead: sample.lead_clean,
      bodyExcerpt: sample.body_excerpt_clean,
      sourceId: sample.source_id,
      sourceName: sample.source_name,
      category: sample.project_category,
      publishMonth: sample.publish_month,
      publishDatetime: sample.publish_datetime_iso,
      articleUrl: sample.canonical_url_clean || sample.article_url,
      thumbnailUrl: raw?.thumbnail_url || sample.thumbnail_image_path,
      imagePath: sample.standard_image_path || sample.original_image_path,
      imageStatus: sample.image_status,
      duplicateStatus: sample.duplicate_status,
      processingRunCode: run?.run_code ?? null,
      collectionBatchId: run?.collection_batch_id ?? raw?.crawl_batch_id ?? null,
      projectBatchCode: projectBatch?.project_batch_code ?? null,
      projectBatchTitle: projectBatch?.batch_title ?? null,
      processorCode: run?.assigned_processor_code ?? null,
      dependencyOk: Boolean(raw && sample.processing_run_id),
      driveStatus: raw?.drive_upload_status ?? null,
      crawlDatetime: raw?.crawl_datetime_iso ?? null,
      requiredAnnotators: assessment.requiredAnnotators,
      submittedCount: assessment.submittedCount,
      hasEnoughSubmissions: assessment.hasEnough,
      validationIssues: [...assessment.validationIssues, ...assessment.adjudicationIssues],
      adjudicationIssues: assessment.adjudicationIssues,
      validAdjudication: assessment.validAdjudication,
      disagreements: assessment.disagreements,
      state: assessment.state,
      qcStatus: latestQc?.qc_status ?? null,
      issueType: latestQc?.issue_type ?? null,
      issueNote: latestQc?.issue_note ?? null,
      reviewedAt: latestQc?.reviewed_at ?? null,
      conflictId: openConflict?.id ?? resolvedConflict?.id ?? null,
      conflictType: openConflict?.conflict_type ?? resolvedConflict?.conflict_type ?? null,
      conflictStatus: openConflict?.status ?? resolvedConflict?.status ?? null,
      conflictOpenedAt: openConflict?.opened_at ?? resolvedConflict?.opened_at ?? null,
      decision,
      finalReady: assessment.finalReady,
      submissions: normalizedSubmissions
    };
  });

  const stateCounts = rows.reduce<Record<string, number>>((acc, row) => { acc[row.state] = (acc[row.state] ?? 0) + 1; return acc; }, {});
  return {
    rows,
    counts: {
      validProcessed: rows.length,
      waitingAnnotations: stateCounts.WAITING_ANNOTATION ?? 0,
      waitingReannotation: stateCounts.WAITING_REANNOTATION ?? 0,
      consensusReady: stateCounts.CONSENSUS_READY ?? 0,
      manualReview: stateCounts.MANUAL_REVIEW ?? 0,
      openConflicts: rows.filter((row) => row.conflictStatus === "OPEN" || row.state === "CONFLICT").length,
      qcPass: rows.filter((row) => row.qcStatus === "PASS").length,
      qcReject: rows.filter((row) => row.qcStatus === "REJECT").length,
      resolvedConflicts: rows.filter((row) => row.conflictStatus === "RESOLVED").length,
      finalReady: rows.filter((row) => row.finalReady).length,
      decisions: decisions.length
    },
    generatedAt: new Date().toISOString()
  };
}
