import "server-only";
import { isGoogleDriveConfigured, uploadQualityControlReportsToDrive } from "@/lib/google-drive";
import { loadQcWorkspaceData } from "@/lib/qc-data";
import { QC_STRATEGY_KEYS } from "@/lib/qc-workflow";

export async function syncQualityControlReports() {
  if (!isGoogleDriveConfigured()) return { skipped: true, reason: "Google Drive chưa được cấu hình." };
  const workspace = await loadQcWorkspaceData();
  const sampleRows = workspace.rows.map((row) => ({ sample_id: row.sampleId, raw_id: row.rawId, project_batch: row.projectBatchCode, collection_batch: row.collectionBatchId, source_id: row.sourceId, category: row.category, publish_month: row.publishMonth, required_annotators: row.requiredAnnotators, submitted_annotators: row.submittedCount, qc_state: row.state, qc_status: row.qcStatus, conflict_status: row.conflictStatus, conflict_type: row.conflictType, final_ready: row.finalReady ? 1 : 0, reviewed_at: row.reviewedAt }));
  const annotators = new Map<string, { annotator_id: string; annotator_code: string; submissions: number; clickbait_positive: number; confidence_1: number; needs_review: number; strategy_positive: number }>();
  const distribution = new Map<string, number>();
  for (const row of workspace.rows) for (const submission of row.submissions as any[]) {
    const key = submission.annotatorId;
    const current = annotators.get(key) ?? { annotator_id: key, annotator_code: submission.annotatorCode ?? "--", submissions: 0, clickbait_positive: 0, confidence_1: 0, needs_review: 0, strategy_positive: 0 };
    current.submissions += 1;
    current.clickbait_positive += submission.clickbaitLabel;
    current.confidence_1 += submission.confidence === 1 ? 1 : 0;
    current.needs_review += submission.needsReview;
    current.strategy_positive += QC_STRATEGY_KEYS.reduce((sum, strategy) => sum + submission.strategies[strategy], 0);
    annotators.set(key, current);
    distribution.set("clickbait_" + submission.clickbaitLabel, (distribution.get("clickbait_" + submission.clickbaitLabel) ?? 0) + 1);
    for (const strategy of QC_STRATEGY_KEYS) distribution.set(strategy + "_" + submission.strategies[strategy], (distribution.get(strategy + "_" + submission.strategies[strategy]) ?? 0) + 1);
  }
  const issueRows = workspace.rows.flatMap((row) => [...row.disagreements.map((code) => ({ sample_id: row.sampleId, issue_code: code, issue_type: "DISAGREEMENT", message: code, qc_state: row.state })), ...row.validationIssues.map((issue) => ({ sample_id: row.sampleId, issue_code: issue.code, issue_type: issue.severity, message: issue.message, qc_state: row.state }))]);
  const checklistRows = Object.entries(workspace.counts).map(([check_name, value]) => ({ generated_at: workspace.generatedAt, check_name, value, status: check_name === "openConflicts" && value > 0 ? "ATTENTION" : "INFO" }));
  return uploadQualityControlReportsToDrive({ sampleRows, annotatorRows: [...annotators.values()], distributionRows: [...distribution.entries()].map(([metric, value]) => ({ metric, value })), issueRows, checklistRows });
}

