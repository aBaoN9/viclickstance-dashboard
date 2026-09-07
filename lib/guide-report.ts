import "server-only";
import { buildPersonalProgress, loadCachedProgressDataset } from "@/lib/member-progress";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { DATASET_CONFIG, DATASET_SCHEMA, OFFICIAL_CATEGORIES, OFFICIAL_SOURCES, SOURCE_OF_TRUTH, WORKFLOW } from "@/lib/viclickstance-schema";
import type { WorkbookSheet } from "@/lib/xlsx-workbook";

type Row = Record<string, any>;
export type GuideReportStatus = "VALID_ONLY" | "ALL";
export type GuideReportFilters = { projectBatchId?: string; month?: string; sourceId?: string; category?: string; status: GuideReportStatus };
export type GuideReport = { generatedAt: string; fileName: string; title: string; filters: GuideReportFilters; sheets: WorkbookSheet[]; counts: Record<string, number> };

async function fetchAll(table: string, columns: string, configure?: (query: any) => any) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase server.");
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let query: any = supabaseAdmin.from(table).select(columns).range(from, from + 999);
    if (configure) query = configure(query);
    const { data, error } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function fetchOptional(table: string, columns: string) {
  try {
    return await fetchAll(table, columns);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("schema cache") || message.includes("does not exist")) return [];
    throw error;
  }
}

function value(row: Row | undefined, key: string) {
  const cell = row?.[key];
  if (cell === null || cell === undefined) return "";
  return typeof cell === "object" ? JSON.stringify(cell) : cell;
}

function tableRows(rows: Row[], fields: readonly string[], extraFields: readonly string[] = []) {
  const columns = [...fields, ...extraFields];
  return [columns, ...rows.map((row) => columns.map((field) => value(row, field)))];
}

function safePart(input: string | undefined, fallback: string) {
  return (input || fallback).replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || fallback;
}

function sourceName(sourceId: string) {
  return OFFICIAL_SOURCES.find((source) => source.id === sourceId)?.name ?? sourceId;
}

function categoryName(category: string) {
  return OFFICIAL_CATEGORIES.find((item) => item.code === category)?.name ?? category;
}

function filterDescription(filters: GuideReportFilters, projectBatch?: Row) {
  return [
    projectBatch ? `Batch ${projectBatch.project_batch_code}` : "Toàn dự án",
    filters.month ? `tháng ${filters.month}` : null,
    filters.sourceId ? `${filters.sourceId} - ${sourceName(filters.sourceId)}` : null,
    filters.category ? `${filters.category} - ${categoryName(filters.category)}` : null,
    filters.status === "VALID_ONLY" ? "chỉ dữ liệu đạt/VALID" : "gồm VALID, REVIEW và REJECTED"
  ].filter(Boolean).join(" · ");
}

function issueRows(input: { rawRows: Row[]; processedRows: Row[]; submissions: Row[]; reviews: Row[]; conflicts: Row[]; issueLogs: Row[] }) {
  const rows: unknown[][] = [["issue_scope", "entity_id", "status", "issue_type", "description", "reported_at"]];
  for (const row of input.rawRows.filter((item) => item.page_status !== "valid" || item.drive_upload_status !== "SUCCESS")) rows.push(["ROLE_1", row.raw_id, row.page_status, row.drive_error ? "DRIVE_UPLOAD" : "RAW_QUALITY", row.drive_error || row.collection_note || "Raw cần kiểm tra", row.updated_at || row.created_at]);
  for (const row of input.processedRows.filter((item) => item.overall_status !== "VALID")) rows.push(["ROLE_2", row.sample_id, row.overall_status, row.rejection_reason || "PROCESSING_REVIEW", row.processing_note || "Mẫu cần xử lý/review", row.updated_at || row.processing_datetime]);
  for (const row of input.submissions.filter((item) => Number(item.needs_review) === 1)) rows.push(["ROLE_3", row.sample_id, "NEEDS_REVIEW", "ANNOTATION_REVIEW", row.annotation_note || "Annotator đánh dấu cần review", row.submitted_at]);
  for (const row of input.reviews.filter((item) => item.qc_status !== "PASS")) rows.push(["QC", row.sample_id, row.qc_status, row.issue_type || "QC_REVIEW", row.issue_note || "QC cần xử lý", row.reviewed_at]);
  for (const row of input.conflicts.filter((item) => item.status === "OPEN")) rows.push(["ADJUDICATION", row.sample_id, row.status, row.conflict_type, row.case_note || "Conflict chưa phân xử", row.opened_at]);
  for (const row of input.issueLogs) rows.push([row.team || "ISSUE_LOG", row.affected_file || row.issue_id, row.status, row.issue_type, row.description, row.date || row.created_at]);
  return rows;
}

function dictionaryRows() {
  const descriptions: Record<string, string> = { articlesRaw: "Dữ liệu bài báo do Role 1 thu thập.", imageManifest: "Manifest ảnh gắn với raw_id.", crawlLog: "Nhật ký tải và truy cập nguồn.", processedSamples: "Bản đã kiểm tra/làm sạch của Role 2.", annotationOutput: "Nhãn và evidence do Role 3 nộp.", finalDataset: "Schema dữ liệu cuối sau QC và phân xử." };
  const rows: unknown[][] = [["schema", "field_order", "field_name", "description", "source_of_truth"]];
  for (const [schema, fields] of Object.entries(DATASET_SCHEMA)) fields.forEach((field, index) => rows.push([schema, index + 1, field, descriptions[schema] || "Trường dữ liệu theo guide.", SOURCE_OF_TRUTH.join("; ")]));
  return rows;
}

export async function loadGuideReportOptions() {
  const [projectBatches, collectionBatches] = await Promise.all([
    fetchAll("project_batches", "id,project_batch_code,batch_title,month_start,month_end,status,created_at", (query) => query.order("created_at", { ascending: false })),
    fetchAll("collection_batches", "project_batch_id,batch_month,source_id,project_category")
  ]);
  return {
    projectBatches: projectBatches.map((row) => ({ id: row.id, code: row.project_batch_code, title: row.batch_title, monthStart: row.month_start, monthEnd: row.month_end, status: row.status })),
    months: [...new Set(collectionBatches.map((row) => String(row.batch_month || "")).filter(Boolean))].sort().reverse(),
    sources: OFFICIAL_SOURCES.map((source) => ({ id: source.id, name: source.name, domain: source.domain, active: source.isActiveByDefault })),
    categories: OFFICIAL_CATEGORIES.map((category) => ({ code: category.code, name: category.name }))
  };
}

export async function buildGuideReport(filters: GuideReportFilters): Promise<GuideReport> {
  const [projectBatches, collectionBatches, rawRowsAll, imageRows, processedRowsAll, processingRuns, annotationAssignments, annotationSubmissions, qcReviews, conflicts, decisions, finalRowsAll, issueLogs, progressDataset] = await Promise.all([
    fetchAll("project_batches", "id,project_batch_code,batch_title,target_count,source_ids,category_codes,month_start,month_end,deadline,status,created_at"),
    fetchAll("collection_batches", "crawl_batch_id,project_batch_id,source_id,batch_month,project_category,target_count,assignee_code,status"),
    fetchAll("raw_articles", "*"),
    fetchAll("image_manifest", "*"),
    fetchAll("processed_samples", "*"),
    fetchAll("processing_runs", "id,run_code,collection_batch_id,assigned_processor_code,status,started_at,completed_at"),
    fetchAll("annotation_assignments", "id,annotation_batch_id,sample_id,annotator_id,status,assigned_at,due_at,submitted_at,assignment_note"),
    fetchAll("annotation_submissions", "*"),
    fetchAll("qc_reviews", "*"),
    fetchAll("conflict_cases", "*"),
    fetchAll("adjudication_decisions", "*"),
    fetchAll("final_dataset_records", "*"),
    fetchOptional("issue_logs", "*"),
    loadCachedProgressDataset()
  ]);

  const selectedProjectBatch = filters.projectBatchId ? projectBatches.find((row) => row.id === filters.projectBatchId) : undefined;
  if (filters.projectBatchId && !selectedProjectBatch) throw new Error("Batch được chọn không còn tồn tại.");
  const collectionById = new Map(collectionBatches.map((row) => [row.crawl_batch_id, row]));
  const allowedCollectionIds = new Set(collectionBatches.filter((row) => {
    if (filters.projectBatchId && row.project_batch_id !== filters.projectBatchId) return false;
    if (filters.month && row.batch_month !== filters.month) return false;
    if (filters.sourceId && row.source_id !== filters.sourceId) return false;
    if (filters.category && row.project_category !== filters.category) return false;
    return true;
  }).map((row) => row.crawl_batch_id));

  const rawRows = rawRowsAll.filter((row) => {
    const batch = collectionById.get(row.crawl_batch_id);
    if ((filters.projectBatchId || filters.month || filters.sourceId || filters.category) && !allowedCollectionIds.has(row.crawl_batch_id)) return false;
    if (!batch && filters.projectBatchId) return false;
    if (filters.month && !batch && String(row.publish_datetime_iso || "").slice(0, 7) !== filters.month) return false;
    if (filters.sourceId && row.source_id !== filters.sourceId) return false;
    if (filters.category && row.project_category !== filters.category) return false;
    return filters.status === "ALL" || row.page_status === "valid";
  });
  const rawIds = new Set(rawRows.map((row) => row.raw_id));
  const imageManifest = imageRows.filter((row) => rawIds.has(row.raw_id));
  const processedRows = processedRowsAll.filter((row) => rawIds.has(row.raw_id) && (filters.status === "ALL" || row.overall_status === "VALID"));
  const sampleIds = new Set(processedRows.map((row) => row.sample_id));
  const runIds = new Set(processedRows.map((row) => row.processing_run_id).filter(Boolean));
  const selectedRuns = processingRuns.filter((row) => runIds.has(row.id));
  const assignments = annotationAssignments.filter((row) => sampleIds.has(row.sample_id));
  const assignmentIds = new Set(assignments.map((row) => row.id));
  const submissions = annotationSubmissions.filter((row) => sampleIds.has(row.sample_id) && assignmentIds.has(row.assignment_id));
  const submissionsBySample = new Map<string, Row[]>();
  for (const submission of submissions) submissionsBySample.set(submission.sample_id, [...(submissionsBySample.get(submission.sample_id) ?? []), submission]);
  const reviews = qcReviews.filter((row) => sampleIds.has(row.sample_id));
  const selectedConflicts = conflicts.filter((row) => sampleIds.has(row.sample_id));
  const conflictIds = new Set(selectedConflicts.map((row) => row.id));
  const selectedDecisions = decisions.filter((row) => conflictIds.has(row.conflict_case_id));
  const finalRows = finalRowsAll.filter((row) => sampleIds.has(row.sample_id));

  const description = filterDescription(filters, selectedProjectBatch);
  const generatedAt = new Date().toISOString();
  const sourceCategory = new Map<string, { sourceId: string; category: string; raw: number; valid: number; final: number }>();
  for (const source of OFFICIAL_SOURCES) for (const category of OFFICIAL_CATEGORIES) sourceCategory.set(`${source.id}|${category.code}`, { sourceId: source.id, category: category.code, raw: 0, valid: 0, final: 0 });
  for (const row of rawRows) { const item = sourceCategory.get(`${row.source_id}|${row.project_category}`); if (item) item.raw += 1; }
  for (const row of processedRows.filter((item) => item.overall_status === "VALID")) { const item = sourceCategory.get(`${row.source_id}|${row.project_category}`); if (item) item.valid += 1; }
  const processedBySample = new Map(processedRows.map((row) => [row.sample_id, row]));
  for (const row of finalRows) { const processed = processedBySample.get(row.sample_id); const item = processed ? sourceCategory.get(`${processed.source_id}|${processed.project_category}`) : undefined; if (item) item.final += 1; }
  const sourceTotals = new Map<string, number>();
  for (const item of sourceCategory.values()) sourceTotals.set(item.sourceId, (sourceTotals.get(item.sourceId) ?? 0) + item.final);

  const memberRows: unknown[][] = [["member_code", "member_name", "role", "active", "today", "this_week", "all_time", "sent_downstream", "assigned_target", "in_progress", "drafts", "open_issues"]];
  for (const member of progressDataset.members) {
    const report = buildPersonalProgress(progressDataset, member, 1, 10);
    memberRows.push([member.code, member.name, member.roleLabel, member.isActive, report.summary.today, report.summary.thisWeek, report.summary.allTime, report.summary.sentDownstream, report.summary.assignedTarget, report.summary.inProgress, report.summary.drafts, report.summary.issues]);
  }

  const assignmentById = new Map(assignments.map((row) => [row.id, row]));
  const annotationRows = submissions.map((row) => {
    const assignment = assignmentById.get(row.assignment_id);
    return { sample_id: row.sample_id, clickbait_label: row.clickbait_label, HED: row.hed, BST: row.bst, ATT: row.att, SLF: row.slf, FSD: row.fsd, CGB: row.cgb, EI: row.ei, clickbait_evidence: row.clickbait_evidence, strategy_evidence: row.strategy_evidence, confidence: row.confidence, needs_review: row.needs_review, annotation_note: row.annotation_note, assignment_id: row.assignment_id, annotation_batch_id: assignment?.annotation_batch_id, annotator_id: assignment?.annotator_id, assignment_status: assignment?.status, submitted_at: row.submitted_at };
  });
  const decisionByConflict = new Map(selectedDecisions.map((row) => [row.conflict_case_id, row]));
  const conflictBySample = new Map(selectedConflicts.map((row) => [row.sample_id, row]));
  const qcRows = reviews.map((row) => {
    const conflict = conflictBySample.get(row.sample_id);
    const decision = conflict ? decisionByConflict.get(conflict.id) : undefined;
    return { ...row, conflict_id: conflict?.id, conflict_type: conflict?.conflict_type, conflict_status: conflict?.status, case_note: conflict?.case_note, decision_id: decision?.decision_id, final_clickbait_label: decision?.final_clickbait_label, final_strategy_labels: decision?.final_strategy_labels, final_evidence: decision?.final_evidence, decision_note: decision?.decision_note, decided_at: decision?.decided_at };
  });
  const finalGuideRows = finalRows.map((row) => {
    const processed = processedBySample.get(row.sample_id);
    const conflict = conflictBySample.get(row.sample_id);
    const decision = conflict ? decisionByConflict.get(conflict.id) : undefined;
    const representative = (submissionsBySample.get(row.sample_id) ?? []).sort((left, right) => String(right.submitted_at).localeCompare(String(left.submitted_at)))[0];
    const finalEvidence = decision?.final_evidence && typeof decision.final_evidence === "object" ? decision.final_evidence : {};
    return { sample_id: row.sample_id, source_id: processed?.source_id, source_name: processed?.source_name || row.source, source_domain: processed?.source_domain, article_url: processed?.article_url || row.url, headline_annotation: processed?.headline_annotation || row.headline_clean, project_category: processed?.project_category || row.category, publish_datetime_iso: processed?.publish_datetime_iso || row.publish_datetime, standard_image_path: processed?.standard_image_path || row.image_path, clickbait_label: decision?.final_clickbait_label ?? row.clickbait_label, HED: row.hed, BST: row.bst, ATT: row.att, SLF: row.slf, FSD: row.fsd, CGB: row.cgb, EI: row.ei, clickbait_evidence: finalEvidence.clickbait_evidence || finalEvidence.clickbaitEvidence || representative?.clickbait_evidence || row.evidence_spans || "", strategy_evidence: finalEvidence.strategy_evidence || finalEvidence.strategyEvidence || representative?.strategy_evidence || row.evidence_spans || "", final_confidence: representative?.confidence || "", finalized_by: decision?.decided_by || row.annotator_id, finalized_at: decision?.decided_at || "" };
  });

  const counts = { raw: rawRows.length, images: imageManifest.length, processed: processedRows.length, validProcessed: processedRows.filter((row) => row.overall_status === "VALID").length, processingRuns: selectedRuns.length, annotationAssignments: assignments.length, annotationSubmissions: submissions.length, qcReviews: reviews.length, openConflicts: selectedConflicts.filter((row) => row.status === "OPEN").length, finalRecords: finalRows.length };
  const sheets: WorkbookSheet[] = [
    { name: "00_README", rows: [["Mục", "Nội dung"], ["Tên báo cáo", "ViClickStance - Báo cáo dữ liệu theo guide"], ["Phạm vi", description], ["Sinh lúc", generatedAt], ["Nguồn sự thật", "Supabase + Google Drive; file này là bản báo cáo một chiều"], ["Cảnh báo", "Không chỉnh file này rồi coi là đã sửa dữ liệu gốc. Mọi thay đổi nghiệp vụ phải thực hiện trên web."], ["Tài liệu chuẩn", SOURCE_OF_TRUTH.join("; ")], ["Kho quản lý", "00_Project_Management/Reports"], ["Các tầng", WORKFLOW.join(" → ")]] },
    { name: "01_OVERVIEW", rows: [["Chỉ số", "Giá trị", "Ghi chú"], ["Phạm vi", description, "Bộ lọc tại thời điểm xuất"], ["Raw", counts.raw, "Role 1"], ["Ảnh", counts.images, "image_manifest"], ["Processing run", counts.processingRuns, "Các run có mẫu thuộc phạm vi"], ["Processed", counts.processed, "Role 2"], ["Processed VALID", counts.validProcessed, "Đầu vào hợp lệ cho Role 3"], ["Lượt gán nhãn", counts.annotationSubmissions, "Một sample có thể có nhiều annotator"], ["QC reviews", counts.qcReviews, "Kiểm tra chất lượng"], ["Conflict đang mở", counts.openConflicts, "Cần phân xử"], ["Final records", counts.finalRecords, "Đã có trong dataset version"], ["Mục tiêu raw", DATASET_CONFIG.rawTarget, "Toàn dự án"], ["Mục tiêu final", DATASET_CONFIG.finalTarget, "Toàn dự án"], ["Kho thời gian", DATASET_CONFIG.publishWindow, "Theo guide"], ["Tỷ lệ ảnh tối thiểu", DATASET_CONFIG.imageSuccessMinimum, "Theo guide"]] },
    { name: "02_MEMBER_PROGRESS", rows: memberRows },
    { name: "03_SOURCE_CATEGORY", rows: [["source_id", "source_name", "category", "category_name", "raw_count", "valid_processed", "final_count", "final_source_total", "final_share_percent", "guide_check_25_percent"], ...[...sourceCategory.values()].filter((item) => !filters.sourceId || item.sourceId === filters.sourceId).filter((item) => !filters.category || item.category === filters.category).map((item) => { const total = sourceTotals.get(item.sourceId) ?? 0; const share = total ? Math.round(item.final / total * 10000) / 100 : 0; return [item.sourceId, sourceName(item.sourceId), item.category, categoryName(item.category), item.raw, item.valid, item.final, total, share, total && share > 25 ? "VƯỢT 25%" : "OK/CHƯA ĐỦ DỮ LIỆU"]; })] },
    { name: "04_RAW_ARTICLES", rows: tableRows(rawRows, DATASET_SCHEMA.articlesRaw, ["drive_upload_status", "drive_error", "created_at", "updated_at"]) },
    { name: "05_PROCESSED", rows: tableRows(processedRows, DATASET_SCHEMA.processedSamples, ["processing_run_id", "raw_snapshot_id", "project_category_status", "created_at", "updated_at"]) },
    { name: "06_ANNOTATIONS", rows: tableRows(annotationRows, DATASET_SCHEMA.annotationOutput, ["assignment_id", "annotation_batch_id", "annotator_id", "assignment_status", "submitted_at"]) },
    { name: "07_QC", rows: tableRows(qcRows, ["sample_id", "reviewer_id", "qc_status", "issue_type", "issue_note", "reviewed_at", "conflict_id", "conflict_type", "conflict_status", "case_note", "decision_id", "final_clickbait_label", "final_strategy_labels", "final_evidence", "decision_note", "decided_at"]) },
    { name: "08_FINAL_DATASET", rows: tableRows(finalGuideRows, DATASET_SCHEMA.finalDataset) },
    { name: "09_ISSUES", rows: issueRows({ rawRows, processedRows, submissions, reviews, conflicts: selectedConflicts, issueLogs }) },
    { name: "10_DATA_DICTIONARY", rows: dictionaryRows() }
  ];

  const fileName = `ViClickStance_Report_${safePart(selectedProjectBatch?.project_batch_code, "ALL")}_${safePart(filters.month, "ALL")}_${new Date().toISOString().slice(0, 10).replaceAll("-", "")}.xlsx`;
  return { generatedAt, fileName, title: `ViClickStance · ${description}`, filters, sheets, counts };
}
