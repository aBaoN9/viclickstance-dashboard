import { DATASET_CONFIG, WORKFLOW } from "@/lib/viclickstance-schema";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const chartColors = ["#3b82f6", "#fb923c", "#10b981", "#8b5cf6", "#f59e0b", "#14b8a6", "#ef4444", "#64748b", "#d946ef", "#94a3b8"];
const RAW_TARGET = 11000;
const FINAL_TARGET = Number.parseInt(DATASET_CONFIG.finalTarget.replace(/\D/g, ""), 10) || 8000;

type TableCount = { count: number; error?: string };

async function countTable(table: string): Promise<TableCount> {
  const { count, error } = await supabaseAdmin!.from(table).select("*", { count: "exact", head: true });
  return { count: count ?? 0, error: error?.message };
}

function percent(value: number, total: number) {
  if (!total) return "0%";
  return `${Math.round((value / total) * 1000) / 10}%`;
}

function toDistribution(rows: Array<Record<string, unknown>>, key: string) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const label = typeof row[key] === "string" && row[key] ? row[key] as string : "Chưa rõ";
    map.set(label, (map.get(label) ?? 0) + 1);
  }
  const total = rows.length;
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, value], index) => ({ name, value, percent: percent(value, total), color: chartColors[index % chartColors.length] }));
}

function pipelineStatus(value: number) {
  if (value >= 100) return "done";
  if (value > 0) return "active";
  return "todo";
}

function groupCount(rows: Array<Record<string, unknown>>, key: string) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const label = String(row[key] ?? "Chưa rõ");
    map.set(label, (map.get(label) ?? 0) + 1);
  }
  return map;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;

  const countEntries = await Promise.all([
    ["profiles", countTable("profiles")],
    ["officialSources", countTable("official_sources")],
    ["projectCategories", countTable("project_categories")],
    ["projectBatches", countTable("project_batches")],
    ["collectionBatches", countTable("collection_batches")],
    ["rawArticles", countTable("raw_articles")],
    ["imageManifest", countTable("image_manifest")],
    ["processingRuns", countTable("processing_runs")],
    ["processedSamples", countTable("processed_samples")],
    ["annotationBatches", countTable("annotation_batches")],
    ["annotationAssignments", countTable("annotation_assignments")],
    ["annotationSubmissions", countTable("annotation_submissions")],
    ["qcReviews", countTable("qc_reviews")],
    ["conflictCases", countTable("conflict_cases")],
    ["datasetVersions", countTable("dataset_versions")],
    ["exportJobs", countTable("export_jobs")],
    ["finalDatasetRecords", countTable("final_dataset_records")]
  ].map(async ([key, promise]) => [key, await promise] as const));

  const countResults = Object.fromEntries(countEntries) as Record<string, TableCount>;
  const counts = Object.fromEntries(Object.entries(countResults).map(([key, value]) => [key, value.count])) as Record<string, number>;
  const errors = Object.entries(countResults).flatMap(([key, value]) => value.error ? [`${key}: ${value.error}`] : []);

  const [
    profileRowsResult,
    rawRowsResult,
    imageRowsResult,
    recentRowsResult,
    annotationRowsResult,
    conflictRowsResult,
    latestProjectBatchResult
  ] = await Promise.all([
    supabaseAdmin!.from("profiles").select("full_name, role, team_name, is_active"),
    supabaseAdmin!.from("raw_articles").select("raw_id, source_name, project_category, crawl_batch_id, drive_upload_status, drive_error, created_at, html_file_name, image_file_name").order("created_at", { ascending: false }).limit(20000),
    supabaseAdmin!.from("image_manifest").select("download_status").limit(20000),
    supabaseAdmin!.from("processed_samples").select("sample_id, raw_id, headline_annotation, source_name, project_category, overall_status, created_at").order("created_at", { ascending: false }).limit(10),
    supabaseAdmin!.from("annotation_submissions").select("clickbait_label").limit(20000),
    supabaseAdmin!.from("conflict_cases").select("status").limit(20000),
    supabaseAdmin!.from("project_batches").select("id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, status, created_at").order("created_at", { ascending: false }).limit(1)
  ]);

  if (profileRowsResult.error) errors.push(`profiles distribution: ${profileRowsResult.error.message}`);
  if (rawRowsResult.error) errors.push(`raw_articles distribution: ${rawRowsResult.error.message}`);
  if (imageRowsResult.error) errors.push(`image_manifest distribution: ${imageRowsResult.error.message}`);
  if (recentRowsResult.error) errors.push(`processed_samples recent: ${recentRowsResult.error.message}`);
  if (annotationRowsResult.error) errors.push(`annotation_submissions distribution: ${annotationRowsResult.error.message}`);
  if (conflictRowsResult.error) errors.push(`conflict_cases status: ${conflictRowsResult.error.message}`);
  if (latestProjectBatchResult.error) errors.push(`project_batches latest: ${latestProjectBatchResult.error.message}`);

  const profileRows = profileRowsResult.data ?? [];
  const rawRows = rawRowsResult.data ?? [];
  const imageRows = imageRowsResult.data ?? [];
  const recentRows = recentRowsResult.data ?? [];
  const annotationRows = annotationRowsResult.data ?? [];
  const conflictRows = conflictRowsResult.data ?? [];
  const latestProjectBatch = latestProjectBatchResult.data?.[0] ?? null;
  const latestProjectBatchId = latestProjectBatch?.id ?? null;

  const latestCollectionBatchesResult = latestProjectBatchId
    ? await supabaseAdmin!.from("collection_batches").select("crawl_batch_id, source_id, batch_month, project_category, target_count, assignee_code, status, range_start, range_end, project_batch_id, batch_note").eq("project_batch_id", latestProjectBatchId)
    : { data: [], error: null as { message: string } | null };
  const latestAssignmentsResult = latestProjectBatchId
    ? await supabaseAdmin!.from("batch_stage_assignments").select("stage, member_code, target_count, status, range_start, range_end, folder_path, file_manifest").eq("project_batch_id", latestProjectBatchId)
    : { data: [], error: null as { message: string } | null };

  if (latestCollectionBatchesResult.error) errors.push(`collection_batches latest: ${latestCollectionBatchesResult.error.message}`);
  if (latestAssignmentsResult.error) errors.push(`batch_stage_assignments latest: ${latestAssignmentsResult.error.message}`);

  const latestCollectionBatches = latestCollectionBatchesResult.data ?? [];
  const latestAssignments = latestAssignmentsResult.data ?? [];
  const latestBatchIds = latestCollectionBatches.map((batch) => batch.crawl_batch_id);
  const rawByBatch = groupCount(rawRows, "crawl_batch_id");
  const rawByDrive = groupCount(rawRows, "drive_upload_status");
  const latestRawRows = latestBatchIds.length ? rawRows.filter((row) => latestBatchIds.includes(String(row.crawl_batch_id ?? ""))) : [];
  const latestRawByDrive = groupCount(latestRawRows, "drive_upload_status");
  const latestProcessingRunsResult = latestBatchIds.length
    ? await supabaseAdmin!.from("processing_runs").select("id, run_code, status, assigned_processor_code, input_count, collection_batch_id, completed_at, submitted_at").in("collection_batch_id", latestBatchIds)
    : { data: [], error: null as { message: string } | null };
  if (latestProcessingRunsResult.error) errors.push(`processing_runs latest: ${latestProcessingRunsResult.error.message}`);
  const latestProcessingRuns = latestProcessingRunsResult.data ?? [];
  const latestProcessingRunIds = latestProcessingRuns.map((run) => run.id);
  const latestAnnotationBatchesResult = latestProcessingRunIds.length
    ? await supabaseAdmin!.from("annotation_batches").select("annotation_batch_id, processing_run_id, batch_status, sample_count, created_at").in("processing_run_id", latestProcessingRunIds)
    : { data: [], error: null as { message: string } | null };
  if (latestAnnotationBatchesResult.error) errors.push(`annotation_batches latest: ${latestAnnotationBatchesResult.error.message}`);
  const latestAnnotationBatches = latestAnnotationBatchesResult.data ?? [];

  const latestBatchProgress = latestCollectionBatches.map((batch) => ({
    batchCode: batch.crawl_batch_id,
    sourceId: batch.source_id,
    category: batch.project_category,
    assignee: batch.assignee_code,
    status: batch.status,
    target: Number(batch.target_count ?? 0),
    saved: Number(rawByBatch.get(batch.crawl_batch_id) ?? 0),
    driveSuccess: Number(latestRawRows.filter((raw) => raw.crawl_batch_id === batch.crawl_batch_id && raw.drive_upload_status === "SUCCESS").length)
  }));

  const profileCounts = groupCount(profileRows, "role");
  const activeProfileCounts = groupCount(profileRows.filter((row) => row.is_active !== false), "role");
  const collectionMembers = Number(profileCounts.get("COLLECTION_MEMBER") ?? 0);
  const processingMembers = Number(profileCounts.get("PROCESSING_MEMBER") ?? 0);
  const annotationMembers = Number(profileCounts.get("ANNOTATION_MEMBER") ?? 0);
  const activeCollectionMembers = Number(activeProfileCounts.get("COLLECTION_MEMBER") ?? 0);
  const activeProcessingMembers = Number(activeProfileCounts.get("PROCESSING_MEMBER") ?? 0);
  const activeAnnotationMembers = Number(activeProfileCounts.get("ANNOTATION_MEMBER") ?? 0);

  const resolvedConflicts = conflictRows.filter((row) => row.status === "RESOLVED").length;
  const totalConflicts = conflictRows.length;
  const labelDistribution = [
    { name: "Clickbait", value: annotationRows.filter((row) => row.clickbait_label === 1).length, color: chartColors[0] },
    { name: "Không clickbait", value: annotationRows.filter((row) => row.clickbait_label === 0).length, color: chartColors[1] }
  ].filter((item) => item.value > 0).map((item) => ({ ...item, percent: percent(item.value, annotationRows.length) }));
  const validImages = imageRows.filter((row) => row.download_status === "success").length;
  const imageQuality = {
    valid: validImages,
    total: imageRows.length,
    percent: imageRows.length ? Math.round((validImages / imageRows.length) * 1000) / 10 : 0
  };

  const pipelineValues = [
    counts.officialSources >= 10 && counts.projectCategories >= 10 ? 100 : 0,
    Math.min(100, Math.round((counts.rawArticles / RAW_TARGET) * 100)),
    counts.rawArticles ? Math.min(100, Math.round((counts.processedSamples / Math.max(counts.rawArticles, 1)) * 100)) : 0,
    counts.annotationAssignments ? Math.min(100, Math.round((counts.annotationSubmissions / counts.annotationAssignments) * 100)) : 0,
    counts.processedSamples ? Math.min(100, Math.round((counts.qcReviews / counts.processedSamples) * 100)) : 0,
    totalConflicts ? Math.min(100, Math.round((resolvedConflicts / totalConflicts) * 100)) : 0,
    counts.processedSamples ? Math.min(100, Math.round((counts.finalDatasetRecords / counts.processedSamples) * 100)) : 0,
    counts.exportJobs ? 100 : 0
  ];

  const currentCampaignRawCount = latestRawRows.length;
  const currentCampaignCompletedStages = [
    currentCampaignRawCount > 0,
    counts.processedSamples > 0,
    counts.annotationSubmissions > 0,
    counts.qcReviews > 0,
    counts.finalDatasetRecords > 0
  ].filter(Boolean).length;

  return Response.json({
    success: true,
    generatedAt: new Date().toISOString(),
    counts,
    readiness: Math.min(100, Math.round((counts.processedSamples / FINAL_TARGET) * 100)),
    activeCoverage: Math.min(100, Math.round((counts.rawArticles / RAW_TARGET) * 100)),
    health: errors.length ? "needs_attention" : "connected",
    errors,
    roles: {
      collection: { total: collectionMembers, active: activeCollectionMembers },
      processing: { total: processingMembers, active: activeProcessingMembers },
      annotation: { total: annotationMembers, active: activeAnnotationMembers }
    },
    latestProjectBatch: latestProjectBatch ? {
      code: latestProjectBatch.project_batch_code,
      title: latestProjectBatch.batch_title,
      target: latestProjectBatch.target_count,
      sourceCount: latestProjectBatch.source_ids?.length ?? 0,
      categoryCount: latestProjectBatch.category_codes?.length ?? 0,
      status: latestProjectBatch.status,
      createdAt: latestProjectBatch.created_at,
      collectionBatchCount: latestCollectionBatches.length,
      collectionTargetTotal: latestCollectionBatches.reduce((sum, batch) => sum + Number(batch.target_count ?? 0), 0),
      collectionOpenCount: latestCollectionBatches.filter((batch) => batch.status === "OPEN").length,
      collectionReadyCount: latestCollectionBatches.filter((batch) => batch.status === "READY_FOR_PROCESSING").length,
      collectionLockedCount: latestCollectionBatches.filter((batch) => batch.status !== "OPEN" && batch.status !== "READY_FOR_PROCESSING").length,
      rawCount: currentCampaignRawCount,
      processedCount: counts.processedSamples,
      annotationCount: counts.annotationSubmissions,
      processingRunCount: latestProcessingRuns.length,
      annotationBatchCount: latestAnnotationBatches.length,
      stageAssignmentsCount: latestAssignments.length,
      completedStages: currentCampaignCompletedStages
    } : null,
    currentCampaign: {
      rawCount: currentCampaignRawCount,
      processedCount: counts.processedSamples,
      annotationCount: counts.annotationSubmissions,
      completedStages: currentCampaignCompletedStages
    },
    roleProgress: [
      {
        role: "COLLECTION_MEMBER",
        label: "Role 1 · Thu thập",
        members: collectionMembers,
        activeMembers: activeCollectionMembers,
        done: counts.rawArticles,
        target: latestProjectBatch?.target_count ?? 0,
        note: `${counts.collectionBatches} batch con · Drive raw ${counts.rawArticles} bài`
      },
      {
        role: "PROCESSING_MEMBER",
        label: "Role 2 · Xử lý",
        members: processingMembers,
        activeMembers: activeProcessingMembers,
        done: counts.processedSamples,
        target: counts.rawArticles,
        note: `${counts.processingRuns} run · ${latestProcessingRuns.filter((run) => run.status === "READY").length} run chờ nhận`
      },
      {
        role: "ANNOTATION_MEMBER",
        label: "Role 3 · Gán nhãn",
        members: annotationMembers,
        activeMembers: activeAnnotationMembers,
        done: counts.annotationSubmissions,
        target: counts.processedSamples,
        note: `${counts.annotationBatches} annotation batch · ${counts.annotationAssignments} assignment`
      }
    ],
    distributions: {
      sources: toDistribution(rawRows, "source_name"),
      categories: toDistribution(rawRows, "project_category"),
      labels: labelDistribution
    },
    imageQuality,
    driveAudit: {
      raw: Object.fromEntries(rawByDrive.entries()),
      latestCampaignRaw: Object.fromEntries(latestRawByDrive.entries())
    },
    recentSamples: recentRows.map((sample) => ({
      id: sample.sample_id,
      rawId: sample.raw_id,
      title: sample.headline_annotation,
      source: sample.source_name,
      category: sample.project_category,
      status: sample.overall_status,
      time: sample.created_at
    })),
    latestCollectionBatches: latestBatchProgress.sort((a, b) => a.batchCode.localeCompare(b.batchCode)),
    latestAssignments: latestAssignments.map((assignment) => ({
      stage: assignment.stage,
      memberCode: assignment.member_code,
      target: assignment.target_count,
      status: assignment.status,
      rangeStart: assignment.range_start,
      rangeEnd: assignment.range_end,
      folderPath: assignment.folder_path,
      hasDrive: Boolean(assignment.file_manifest && typeof assignment.file_manifest === "object" && (assignment.file_manifest as { drive?: unknown }).drive)
    })),
    pipeline: WORKFLOW.map((name, index) => ({
      name,
      value: pipelineValues[index] ?? 0,
      status: pipelineStatus(pipelineValues[index] ?? 0)
    }))
  });
}
