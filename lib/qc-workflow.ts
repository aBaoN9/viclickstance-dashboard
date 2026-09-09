export const QC_STRATEGY_KEYS = ["HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI"] as const;

export type QcStrategyKey = (typeof QC_STRATEGY_KEYS)[number];
export type QcState = "WAITING_ANNOTATION" | "WAITING_REANNOTATION" | "CONSENSUS_READY" | "MANUAL_REVIEW" | "CONFLICT" | "QC_PASSED" | "ADJUDICATED" | "REJECTED";

export type QcSubmissionInput = {
  assignmentId: string;
  annotatorId: string;
  clickbaitLabel: number;
  strategies: Record<QcStrategyKey, number>;
  clickbaitEvidence: string;
  strategyEvidence: string;
  confidence: number;
  needsReview: number;
  annotationNote: string;
  assignedAt?: string | null;
  submittedAt?: string | null;
};

export type QcAdjudicationDecisionInput = {
  finalClickbaitLabel: unknown;
  finalStrategyLabels: Partial<Record<QcStrategyKey, unknown>> | null;
  clickbaitEvidence: string;
  strategyEvidence: string;
  decisionNote: string;
};

export type QcValidationIssue = {
  code: string;
  message: string;
  severity: "REVIEW" | "CONFLICT";
  annotatorId?: string;
};

const MANUAL_QC_OVERRIDABLE_ISSUES = new Set(["ANNOTATION_TOO_FAST"]);

export function isManualQcOverridableIssue(code: string) {
  return MANUAL_QC_OVERRIDABLE_ISSUES.has(code);
}

export function qcBinary(value: unknown) {
  return value === true || value === 1 || value === "1" ? 1 : 0;
}

export function requiredAnnotators(sampleId: string) {
  let hash = 2166136261;
  for (const char of sampleId) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 5 === 0 ? 3 : 2;
}

function normalizedText(value: string) {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi-VN");
}

export function splitEvidence(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const flattened = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? Object.values(parsed as Record<string, unknown>) : [];
      const values = flattened.flatMap((item) => Array.isArray(item) ? item : [item]).filter((item): item is string => typeof item === "string");
      if (values.length) return values.map((item) => item.trim()).filter(Boolean);
    } catch {}
  }
  return trimmed.split(/[\n;|]+/).map((item) => item.trim()).filter(Boolean);
}

export function evidenceAppearsInHeadline(headline: string, evidence: string) {
  const normalizedHeadline = normalizedText(headline);
  return splitEvidence(evidence).every((span) => normalizedHeadline.includes(normalizedText(span)));
}

function evidenceSignature(value: string) {
  return splitEvidence(value).map(normalizedText).sort().join("|");
}

function positiveStrategies(submission: QcSubmissionInput) {
  return QC_STRATEGY_KEYS.filter((key) => submission.strategies[key] === 1);
}

export function validateQcSubmission(headline: string, submission: QcSubmissionInput): QcValidationIssue[] {
  const issues: QcValidationIssue[] = [];
  const strategies = positiveStrategies(submission);
  if (submission.confidence === 1 && submission.needsReview !== 1) issues.push({ code: "CONFIDENCE_REVIEW_MISMATCH", message: "confidence = 1 nhưng needs_review chưa bật.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (submission.needsReview === 1 || submission.confidence === 1) issues.push({ code: "ANNOTATOR_REVIEW_FLAG", message: "Annotator đánh dấu đây là trường hợp khó cần phân xử.", severity: "CONFLICT", annotatorId: submission.annotatorId });
  if (submission.clickbaitLabel === 1 && !submission.clickbaitEvidence.trim()) issues.push({ code: "MISSING_CLICKBAIT_EVIDENCE", message: "Clickbait dương nhưng thiếu clickbait_evidence.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (strategies.length && !submission.strategyEvidence.trim()) issues.push({ code: "MISSING_STRATEGY_EVIDENCE", message: "Có strategy dương nhưng thiếu strategy_evidence.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (!strategies.length && submission.strategyEvidence.trim()) issues.push({ code: "ORPHAN_STRATEGY_EVIDENCE", message: "Không có strategy dương nhưng vẫn có strategy_evidence.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (submission.clickbaitEvidence.trim() && !evidenceAppearsInHeadline(headline, submission.clickbaitEvidence)) issues.push({ code: "CLICKBAIT_EVIDENCE_NOT_IN_HEADLINE", message: "clickbait_evidence không xuất hiện trong headline_annotation.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (submission.strategyEvidence.trim() && !evidenceAppearsInHeadline(headline, submission.strategyEvidence)) issues.push({ code: "STRATEGY_EVIDENCE_NOT_IN_HEADLINE", message: "strategy_evidence không xuất hiện trong headline_annotation.", severity: "REVIEW", annotatorId: submission.annotatorId });
  const assignedAt = submission.assignedAt ? Date.parse(submission.assignedAt) : Number.NaN;
  const submittedAt = submission.submittedAt ? Date.parse(submission.submittedAt) : Number.NaN;
  if (Number.isFinite(assignedAt) && Number.isFinite(submittedAt) && submittedAt - assignedAt >= 0 && submittedAt - assignedAt < 10_000) issues.push({ code: "ANNOTATION_TOO_FAST", message: "Thời gian từ nhận đến nộp dưới 10 giây, cần kiểm tra thủ công.", severity: "REVIEW", annotatorId: submission.annotatorId });
  if (/\bDATA_ERROR\b/i.test(submission.annotationNote)) issues.push({ code: "DATA_ERROR", message: "Annotator báo headline có lỗi dữ liệu.", severity: "CONFLICT", annotatorId: submission.annotatorId });
  return issues;
}

export function uniqueQcSubmissions(submissions: QcSubmissionInput[]) {
  const latest = new Map<string, QcSubmissionInput>();
  for (const submission of submissions) latest.set(submission.annotatorId || submission.assignmentId, submission);
  return [...latest.values()];
}

export function detectQcDisagreements(submissions: QcSubmissionInput[]) {
  const unique = uniqueQcSubmissions(submissions);
  const conflicts: string[] = [];
  if (new Set(unique.map((item) => item.clickbaitLabel)).size > 1) conflicts.push("CLICKBAIT_LABEL");
  for (const key of QC_STRATEGY_KEYS) if (new Set(unique.map((item) => item.strategies[key])).size > 1) conflicts.push(key);
  if (unique.length > 1 && new Set(unique.map((item) => evidenceSignature(item.clickbaitEvidence))).size > 1) conflicts.push("CLICKBAIT_EVIDENCE");
  if (unique.length > 1 && new Set(unique.map((item) => evidenceSignature(item.strategyEvidence))).size > 1) conflicts.push("STRATEGY_EVIDENCE");
  return conflicts;
}

function isBinaryLabel(value: unknown) {
  return value === 0 || value === 1 || value === "0" || value === "1" || value === false || value === true;
}

export function validateQcAdjudicationDecision(headline: string, decision: QcAdjudicationDecisionInput): QcValidationIssue[] {
  const issues: QcValidationIssue[] = [];
  if (!isBinaryLabel(decision.finalClickbaitLabel)) issues.push({ code: "INVALID_FINAL_CLICKBAIT_LABEL", message: "Nhãn clickbait cuối phải là 0 hoặc 1.", severity: "CONFLICT" });
  for (const key of QC_STRATEGY_KEYS) {
    if (!isBinaryLabel(decision.finalStrategyLabels?.[key])) issues.push({ code: "INVALID_FINAL_STRATEGY_" + key, message: "Nhãn " + key + " cuối phải là 0 hoặc 1.", severity: "CONFLICT" });
  }
  const clickbaitLabel = qcBinary(decision.finalClickbaitLabel);
  const positiveStrategies = QC_STRATEGY_KEYS.filter((key) => qcBinary(decision.finalStrategyLabels?.[key]) === 1);
  if (clickbaitLabel === 1 && !decision.clickbaitEvidence.trim()) issues.push({ code: "MISSING_FINAL_CLICKBAIT_EVIDENCE", message: "Clickbait cuối bằng 1 nhưng thiếu evidence.", severity: "CONFLICT" });
  if (positiveStrategies.length && !decision.strategyEvidence.trim()) issues.push({ code: "MISSING_FINAL_STRATEGY_EVIDENCE", message: "Có strategy cuối bằng 1 nhưng thiếu evidence.", severity: "CONFLICT" });
  if (!positiveStrategies.length && decision.strategyEvidence.trim()) issues.push({ code: "ORPHAN_FINAL_STRATEGY_EVIDENCE", message: "Không có strategy cuối bằng 1 nhưng vẫn có evidence.", severity: "CONFLICT" });
  if (decision.clickbaitEvidence.trim() && !evidenceAppearsInHeadline(headline, decision.clickbaitEvidence)) issues.push({ code: "FINAL_CLICKBAIT_EVIDENCE_NOT_IN_HEADLINE", message: "Clickbait evidence cuối không nằm trong headline.", severity: "CONFLICT" });
  if (decision.strategyEvidence.trim() && !evidenceAppearsInHeadline(headline, decision.strategyEvidence)) issues.push({ code: "FINAL_STRATEGY_EVIDENCE_NOT_IN_HEADLINE", message: "Strategy evidence cuối không nằm trong headline.", severity: "CONFLICT" });
  if (decision.decisionNote.trim().length < 5) issues.push({ code: "MISSING_FINAL_DECISION_REASON", message: "Quyết định phân xử thiếu lý do đủ rõ.", severity: "CONFLICT" });
  return issues;
}

export function buildQcAssessment(input: {
  sampleId: string;
  headline: string;
  submissions: QcSubmissionInput[];
  latestQcStatus: "PASS" | "REVIEW" | "REJECT" | null;
  openConflict: boolean;
  resolvedConflict: boolean;
  decision?: QcAdjudicationDecisionInput | null;
  dependencyOk: boolean;
  pendingReannotation?: boolean;
}) {
  const submissions = uniqueQcSubmissions(input.submissions);
  const required = requiredAnnotators(input.sampleId);
  const validationIssues = submissions.flatMap((submission) => validateQcSubmission(input.headline, submission));
  const blockingValidationIssues = validationIssues.filter((issue) => !isManualQcOverridableIssue(issue.code));
  const disagreements = detectQcDisagreements(submissions);
  const hasEnough = submissions.length >= required;
  const needsAdjudication = disagreements.length > 0 || validationIssues.some((issue) => issue.severity === "CONFLICT");
  const adjudicationIssues = input.decision ? validateQcAdjudicationDecision(input.headline, input.decision) : input.resolvedConflict ? [{ code: "MISSING_ADJUDICATION_DECISION", message: "Conflict đã đóng nhưng thiếu quyết định phân xử.", severity: "CONFLICT" as const }] : [];
  const validAdjudication = input.resolvedConflict && Boolean(input.decision) && adjudicationIssues.length === 0;
  let state: QcState;
  if (input.latestQcStatus === "REJECT" || !input.dependencyOk) state = "REJECTED";
  else if (input.pendingReannotation) state = "WAITING_REANNOTATION";
  else if (!hasEnough) state = "WAITING_ANNOTATION";
  else if (input.openConflict) state = "CONFLICT";
  else if (input.resolvedConflict) state = validAdjudication && input.latestQcStatus === "PASS" ? "ADJUDICATED" : "CONFLICT";
  else if (needsAdjudication) state = "CONFLICT";
  else if (input.latestQcStatus === "PASS") state = "QC_PASSED";
  else if (validationIssues.length || input.latestQcStatus === "REVIEW") state = "MANUAL_REVIEW";
  else state = "CONSENSUS_READY";
  const unresolvedChecksPassed = !input.resolvedConflict && blockingValidationIssues.length === 0 && disagreements.length === 0;
  const finalReady = input.dependencyOk && !input.pendingReannotation && hasEnough && input.latestQcStatus === "PASS" && !input.openConflict && (validAdjudication || unresolvedChecksPassed);
  return { submissions, requiredAnnotators: required, submittedCount: submissions.length, hasEnough, validationIssues, blockingValidationIssues, adjudicationIssues, validAdjudication, disagreements, needsAdjudication, state, finalReady };
}
