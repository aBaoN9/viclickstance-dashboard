import "server-only";
import { unstable_cache } from "next/cache";
import { loadQcWorkspaceData } from "@/lib/qc-data";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Row = Record<string, any>;
async function all(table: string, columns: string, configure?: (query: any) => any) { const rows: Row[] = []; for (let from = 0; ; from += 1000) { let query: any = supabaseAdmin!.from(table).select(columns).range(from, from + 999); if (configure) query = configure(query); const { data, error } = await query; if (error) throw new Error(error.message); rows.push(...(data ?? [])); if (!data || data.length < 1000) break; } return rows; }

async function buildProjectPreviewRows() {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase server.");
  const [qc, rawRows, processedRows, runItems, runs, batches, projectBatches, assignments, submissions, finalRows] = await Promise.all([
    loadQcWorkspaceData(),
    all("raw_articles", "raw_id,source_id,source_name,project_category,publish_datetime_iso,headline_raw,article_url,canonical_url,crawl_batch_id,collector_id,drive_upload_status,drive_metadata_path,drive_html_path,created_at"),
    all("processed_samples", "sample_id,raw_id,processing_run_id,headline_annotation,project_category,publish_month,overall_status,rejection_reason,image_status,duplicate_status,updated_at"),
    all("processing_run_raw_items", "processing_run_id,raw_id,item_status,ordinal"),
    all("processing_runs", "id,run_code,collection_batch_id,assigned_processor_code,status,output_drive_path"),
    all("collection_batches", "crawl_batch_id,project_batch_id,batch_month,source_id,project_category,status,assignee_code"),
    all("project_batches", "id,project_batch_code,batch_title,month_start,month_end,status"),
    all("annotation_assignments", "sample_id,status,annotator_id"),
    all("annotation_submissions", "sample_id,assignment_id"),
    all("final_dataset_records", "version,sample_id")
  ]);
  const processedByRaw = new Map(processedRows.map((row) => [row.raw_id, row]));
  const runItemByRaw = new Map(runItems.map((row) => [row.raw_id, row]));
  const runById = new Map(runs.map((row) => [row.id, row]));
  const batchById = new Map(batches.map((row) => [row.crawl_batch_id, row]));
  const projectBatchById = new Map(projectBatches.map((row) => [row.id, row]));
  const qcBySample = new Map(qc.rows.map((row) => [row.sampleId, row]));
  const assignmentCounts = new Map<string, Set<string>>();
  for (const assignment of assignments) { const set = assignmentCounts.get(assignment.sample_id) ?? new Set<string>(); if (assignment.annotator_id) set.add(assignment.annotator_id); assignmentCounts.set(assignment.sample_id, set); }
  const submissionCounts = new Map<string, number>();
  for (const submission of submissions) submissionCounts.set(submission.sample_id, (submissionCounts.get(submission.sample_id) ?? 0) + 1);
  const finalVersions = new Map<string, string[]>();
  for (const row of finalRows) { const current = finalVersions.get(row.sample_id) ?? []; current.push(row.version); finalVersions.set(row.sample_id, current); }
  const rows = rawRows.map((raw) => {
    const processed = processedByRaw.get(raw.raw_id);
    const runItem = runItemByRaw.get(raw.raw_id);
    const run = runById.get(processed?.processing_run_id ?? runItem?.processing_run_id);
    const batch = batchById.get(raw.crawl_batch_id ?? run?.collection_batch_id);
    const projectBatch = projectBatchById.get(batch?.project_batch_id);
    const qcRow = processed ? qcBySample.get(processed.sample_id) : null;
    const versions = processed ? finalVersions.get(processed.sample_id) ?? [] : [];
    let stage = "RAW_ONLY";
    if (versions.length) stage = "FINAL_EXPORTED";
    else if (qcRow?.finalReady) stage = "FINAL_READY";
    else if (qcRow?.state === "CONFLICT" || qcRow?.state === "MANUAL_REVIEW" || qcRow?.state === "WAITING_REANNOTATION") stage = "WAITING_QC";
    else if (qcRow?.state === "WAITING_ANNOTATION" || qcRow?.state === "CONSENSUS_READY") stage = "ANNOTATION";
    else if (processed?.overall_status === "REJECTED") stage = "ROLE2_REJECTED";
    else if (processed?.overall_status === "REVIEW") stage = "ROLE2_REVIEW";
    else if (processed?.overall_status === "VALID") stage = "ROLE2_VALID";
    else if (runItem) stage = "WAITING_ROLE2";
    return {
      rawId: raw.raw_id,
      sampleId: processed?.sample_id ?? null,
      headline: processed?.headline_annotation ?? raw.headline_raw,
      sourceId: raw.source_id,
      sourceName: raw.source_name,
      category: processed?.project_category ?? raw.project_category,
      publishMonth: processed?.publish_month ?? raw.publish_datetime_iso?.slice(0, 7) ?? batch?.batch_month ?? null,
      articleUrl: raw.canonical_url || raw.article_url,
      collectorId: raw.collector_id,
      processorCode: run?.assigned_processor_code ?? null,
      projectBatchCode: projectBatch?.project_batch_code ?? null,
      collectionBatchId: raw.crawl_batch_id,
      processingRunCode: run?.run_code ?? null,
      processingItemStatus: runItem?.item_status ?? null,
      processedStatus: processed?.overall_status ?? null,
      rejectionReason: processed?.rejection_reason ?? null,
      annotationAssignments: processed ? assignmentCounts.get(processed.sample_id)?.size ?? 0 : 0,
      annotationSubmissions: processed ? submissionCounts.get(processed.sample_id) ?? 0 : 0,
      qcState: qcRow?.state ?? null,
      qcStatus: qcRow?.qcStatus ?? null,
      conflictStatus: qcRow?.conflictStatus ?? null,
      finalReady: qcRow?.finalReady ?? false,
      finalVersions: versions,
      driveStatus: raw.drive_upload_status ?? null,
      driveMetadataPath: raw.drive_metadata_path ?? null,
      driveHtmlPath: raw.drive_html_path ?? null,
      stage,
      updatedAt: processed?.updated_at ?? raw.created_at
    };
  });
  return { rows, generatedAt: new Date().toISOString() };
}

export const loadProjectPreviewRows = unstable_cache(buildProjectPreviewRows, ["project-preview-rows-v2"], { revalidate: 60 });
