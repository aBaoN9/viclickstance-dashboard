import { unstable_cache } from "next/cache";
import { DATASET_CONFIG, WORKFLOW } from "@/lib/viclickstance-schema";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const colors = ["#3b82f6", "#fb923c", "#10b981", "#8b5cf6", "#f59e0b", "#14b8a6", "#ef4444", "#64748b"];
const PAGE_SIZE = 1000;
const CHUNK_SIZE = 150;
type Row = Record<string, any>;
type Filter = { column: string; value: string | string[] };

function chunks<T>(items: T[], size = CHUNK_SIZE) {
  const output: T[][] = [];
  for (let index = 0; index < items.length; index += size) output.push(items.slice(index, index + size));
  return output;
}

async function readRows(table: string, columns: string, orderColumn: string, errors: string[], filter?: Filter) {
  const values = Array.isArray(filter?.value) ? chunks(filter.value) : [filter?.value];
  if (Array.isArray(filter?.value) && !filter.value.length) return [] as Row[];
  const rows: Row[] = [];
  for (const value of values) {
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = supabaseAdmin!.from(table).select(columns).order(orderColumn).range(from, from + PAGE_SIZE - 1);
      if (filter && typeof value === "string") query = query.eq(filter.column, value);
      if (filter && Array.isArray(value)) query = query.in(filter.column, value);
      const { data, error } = await query;
      if (error) {
        errors.push(`${table}: ${error.message}`);
        break;
      }
      const page = (data ?? []) as Row[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }
  return rows;
}

async function countTable(table: string) {
  const { count, error } = await supabaseAdmin!.from(table).select("*", { count: "exact", head: true });
  return { count: count ?? 0, error: error?.message };
}

function grouped(rows: Row[], key: string) {
  const result = new Map<string, number>();
  for (const row of rows) {
    const value = String(row[key] ?? "Chưa rõ");
    result.set(value, (result.get(value) ?? 0) + 1);
  }
  return result;
}

function percent(value: number, target: number) {
  return target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
}

function distribution(rows: Row[], key: string) {
  const values = grouped(rows, key);
  return [...values.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value], index) => ({
    name,
    value,
    percent: rows.length ? `${Math.round((value / rows.length) * 1000) / 10}%` : "0%",
    color: colors[index % colors.length]
  }));
}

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

function uniqueCount(rows: Row[], key: string) {
  return new Set(rows.map((row) => row[key]).filter(Boolean)).size;
}

async function buildDashboardSummary(requestedScope: string) {
  const errors: string[] = [];
  const [projectBatches, profiles, sourceCount, categoryCount, exportCount] = await Promise.all([
    readRows("project_batches", "id, project_batch_code, batch_title, target_count, source_ids, category_codes, month_start, month_end, deadline, status, created_at", "created_at", errors),
    readRows("profiles", "id, role, is_active", "id", errors),
    countTable("official_sources"),
    countTable("project_categories"),
    countTable("export_jobs")
  ]);
  projectBatches.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  if (sourceCount.error) errors.push(`official_sources: ${sourceCount.error}`);
  if (categoryCount.error) errors.push(`project_categories: ${categoryCount.error}`);
  if (exportCount.error) errors.push(`export_jobs: ${exportCount.error}`);

  const latestBatch = projectBatches[0] ?? null;
  const overall = requestedScope === "overall";
  const selectedBatch = overall ? null : requestedScope === "latest" ? latestBatch : projectBatches.find((batch) => batch.id === requestedScope) ?? latestBatch;
  const collectionFilter = overall || !selectedBatch ? undefined : { column: "project_batch_id", value: selectedBatch.id };
  const collectionBatches = await readRows("collection_batches", "crawl_batch_id, project_batch_id, source_id, project_category, target_count, assignee_code, status", "crawl_batch_id", errors, collectionFilter);
  const collectionIds = collectionBatches.map((batch) => batch.crawl_batch_id);
  const rawFilter = overall ? undefined : { column: "crawl_batch_id", value: collectionIds };
  const runFilter = overall ? undefined : { column: "collection_batch_id", value: collectionIds };
  const [rawRows, processingRuns] = await Promise.all([
    readRows("raw_articles", "raw_id, source_name, project_category, crawl_batch_id, drive_upload_status, page_status, collection_note, created_at, html_file_name, image_file_name", "raw_id", errors, rawFilter),
    readRows("processing_runs", "id, collection_batch_id, status, input_count", "id", errors, runFilter)
  ]);

  const runIds = processingRuns.map((run) => run.id);
  const rawIds = rawRows.map((row) => row.raw_id);
  const processedRows = overall
    ? await readRows("processed_samples", "sample_id, raw_id, processing_run_id, headline_annotation, source_name, project_category, overall_status, created_at", "sample_id", errors)
    : await readRows("processed_samples", "sample_id, raw_id, processing_run_id, headline_annotation, source_name, project_category, overall_status, created_at", "sample_id", errors, { column: "processing_run_id", value: runIds });
  if (!overall && rawIds.length) {
    const legacy = await readRows("processed_samples", "sample_id, raw_id, processing_run_id, headline_annotation, source_name, project_category, overall_status, created_at", "sample_id", errors, { column: "raw_id", value: rawIds });
    const merged = new Map([...processedRows, ...legacy].map((row) => [row.sample_id, row]));
    processedRows.splice(0, processedRows.length, ...merged.values());
  }

  const sampleIds = processedRows.map((row) => row.sample_id);
  const sampleFilter = overall ? undefined : { column: "sample_id", value: sampleIds };
  const [images, assignments, submissions, qcRows, conflicts, finalRows, stageAssignments] = await Promise.all([
    readRows("image_manifest", "id, raw_id, download_status", "id", errors, overall ? undefined : { column: "raw_id", value: rawIds }),
    readRows("annotation_assignments", "id, sample_id, status", "id", errors, sampleFilter),
    readRows("annotation_submissions", "id, sample_id, clickbait_label, submitted_at", "id", errors, sampleFilter),
    readRows("qc_reviews", "id, sample_id", "id", errors, sampleFilter),
    readRows("conflict_cases", "id, sample_id, status", "id", errors, sampleFilter),
    readRows("final_dataset_records", "sample_id, version", "sample_id", errors, sampleFilter),
    readRows("batch_stage_assignments", "id, project_batch_id, stage", "id", errors, overall || !selectedBatch ? undefined : { column: "project_batch_id", value: selectedBatch.id })
  ]);

  const profileCounts = grouped(profiles, "role");
  const activeCounts = grouped(profiles.filter((profile) => profile.is_active !== false), "role");
  const memberInfo = (role: string) => ({ total: profileCounts.get(role) ?? 0, active: activeCounts.get(role) ?? 0 });
  const roles = {
    collection: memberInfo("COLLECTION_MEMBER"),
    processing: memberInfo("PROCESSING_MEMBER"),
    annotation: memberInfo("ANNOTATION_MEMBER")
  };
  const target = overall ? projectBatches.reduce((sum, batch) => sum + Number(batch.target_count ?? 0), 0) : Number(selectedBatch?.target_count ?? 0);
  const excludedRawRows = rawRows.filter((row) => row.page_status !== "valid" || String(row.collection_note ?? "").includes("DQ_EXCLUDED:OUT_OF_SCOPE_MONTH"));
  const excludedRawIds = new Set(excludedRawRows.map((row) => row.raw_id));
  const eligibleRawRows = rawRows.filter((row) => !excludedRawIds.has(row.raw_id));
  const eligibleRawIds = new Set(eligibleRawRows.map((row) => row.raw_id));
  const validProcessed = processedRows.filter((row) => row.overall_status === "VALID" && eligibleRawIds.has(row.raw_id));
  const validSampleIds = new Set(validProcessed.map((row) => row.sample_id));
  const eligibleAssignments = assignments.filter((row) => validSampleIds.has(row.sample_id));
  const eligibleSubmissions = submissions.filter((row) => validSampleIds.has(row.sample_id));
  const eligibleQcRows = qcRows.filter((row) => validSampleIds.has(row.sample_id));
  const eligibleConflicts = conflicts.filter((row) => validSampleIds.has(row.sample_id));
  const eligibleFinalRows = finalRows.filter((row) => validSampleIds.has(row.sample_id));
  const annotationTarget = validProcessed.reduce((sum, row) => sum + requiredAnnotators(row.sample_id), 0);
  const annotatedSamples = uniqueCount(eligibleSubmissions, "sample_id");
  const qcSamples = uniqueCount(eligibleQcRows, "sample_id");
  const finalSamples = uniqueCount(eligibleFinalRows, "sample_id");
  const resolvedConflicts = eligibleConflicts.filter((row) => row.status === "RESOLVED").length;
  const rawByBatch = grouped(rawRows, "crawl_batch_id");
  const driveAudit = grouped(rawRows, "drive_upload_status");
  const driveSuccess = rawRows.filter((row) => row.drive_upload_status === "SUCCESS").length;
  const driveSuccessByBatch = grouped(rawRows.filter((row) => row.drive_upload_status === "SUCCESS"), "crawl_batch_id");
  const validImages = images.filter((row) => eligibleRawIds.has(row.raw_id) && String(row.download_status).toLowerCase() === "success").length;
  const eligibleImages = images.filter((row) => eligibleRawIds.has(row.raw_id));
  const pipelineValues = [
    sourceCount.count >= DATASET_CONFIG.sourceCount && categoryCount.count >= DATASET_CONFIG.categoryCount ? 100 : 0,
    percent(eligibleRawRows.length, target),
    percent(validProcessed.length, eligibleRawRows.length),
    percent(eligibleSubmissions.length, annotationTarget),
    percent(qcSamples, validProcessed.length),
    percent(resolvedConflicts, eligibleConflicts.length),
    percent(finalSamples, validProcessed.length),
    overall && exportCount.count > 0 ? 100 : 0
  ];
  const labelRows = [
    { name: "Clickbait", value: eligibleSubmissions.filter((row) => Number(row.clickbait_label) === 1).length, color: colors[0] },
    { name: "Không clickbait", value: eligibleSubmissions.filter((row) => Number(row.clickbait_label) === 0).length, color: colors[1] }
  ].filter((item) => item.value > 0).map((item) => ({ ...item, percent: eligibleSubmissions.length ? `${Math.round((item.value / eligibleSubmissions.length) * 1000) / 10}%` : "0%" }));
  const batch = selectedBatch ? {
    id: selectedBatch.id,
    code: selectedBatch.project_batch_code,
    title: selectedBatch.batch_title,
    target: Number(selectedBatch.target_count ?? 0),
    sourceCount: selectedBatch.source_ids?.length ?? 0,
    categoryCount: selectedBatch.category_codes?.length ?? 0,
    monthStart: selectedBatch.month_start,
    monthEnd: selectedBatch.month_end,
    deadline: selectedBatch.deadline,
    status: selectedBatch.status,
    createdAt: selectedBatch.created_at
  } : null;

  return {
    success: true,
    generatedAt: new Date().toISOString(),
    health: errors.length ? "needs_attention" : "connected",
    errors,
    latestBatchId: latestBatch?.id ?? null,
    batchOptions: projectBatches.map((item) => ({
      id: item.id,
      code: item.project_batch_code,
      title: item.batch_title,
      target: Number(item.target_count ?? 0),
      createdAt: item.created_at,
      status: item.status
    })),
    roles,
    scope: {
      key: overall ? "overall" : selectedBatch?.id ?? "latest",
      kind: overall ? "overall" : "batch",
      label: overall ? "Toàn dự án" : selectedBatch?.project_batch_code ?? "Batch mới nhất",
      batch,
      counts: {
        target,
        projectBatches: overall ? projectBatches.length : selectedBatch ? 1 : 0,
        collectionBatches: collectionBatches.length,
        rawArticles: rawRows.length,
        eligibleRawArticles: eligibleRawRows.length,
        excludedRawArticles: excludedRawRows.length,
        driveSuccess,
        processingRuns: processingRuns.length,
        processedSamples: processedRows.length,
        validProcessedSamples: validProcessed.length,
        annotationAssignments: eligibleAssignments.length,
        annotationSubmissions: eligibleSubmissions.length,
        annotatedSamples,
        annotationTarget,
        qcReviews: qcSamples,
        conflicts: eligibleConflicts.length,
        resolvedConflicts,
        finalDatasetRecords: finalSamples,
        stageAssignments: stageAssignments.length
      },
      coverage: percent(eligibleRawRows.length, target),
      roleProgress: [
        {
          role: "COLLECTION_MEMBER",
          label: "Role 1 · Thu thập",
          members: roles.collection.total,
          activeMembers: roles.collection.active,
          done: eligibleRawRows.length,
          target,
          note: `${rawRows.length} raw đã lưu · ${excludedRawRows.length} raw bị loại trừ`
        },
        {
          role: "PROCESSING_MEMBER",
          label: "Role 2 · Xử lý",
          members: roles.processing.total,
          activeMembers: roles.processing.active,
          done: processedRows.length,
          target: eligibleRawRows.length,
          note: `${processingRuns.length} run · ${validProcessed.length} mẫu VALID`
        },
        {
          role: "ANNOTATION_MEMBER",
          label: "Role 3 · Gán nhãn",
          members: roles.annotation.total,
          activeMembers: roles.annotation.active,
          done: eligibleSubmissions.length,
          target: annotationTarget,
          note: `${annotatedSamples} mẫu đã có nhãn · chính sách 2–3 annotator/mẫu`
        }
      ],
      distributions: {
        sources: distribution(eligibleRawRows, "source_name"),
        categories: distribution(eligibleRawRows, "project_category"),
        labels: labelRows
      },
      imageQuality: {
        valid: validImages,
        total: eligibleImages.length,
        percent: eligibleImages.length ? Math.round((validImages / eligibleImages.length) * 1000) / 10 : 0
      },
      driveAudit: Object.fromEntries(driveAudit.entries()),
      recentSamples: [...processedRows]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 10)
        .map((sample) => ({
          id: sample.sample_id,
          rawId: sample.raw_id,
          title: sample.headline_annotation,
          source: sample.source_name,
          category: sample.project_category,
          status: sample.overall_status,
          time: sample.created_at
        })),
      collectionBatches: collectionBatches.map((item) => ({
        batchCode: item.crawl_batch_id,
        sourceId: item.source_id,
        category: item.project_category,
        assignee: item.assignee_code ?? "--",
        status: item.status,
        target: Number(item.target_count ?? 0),
        saved: rawByBatch.get(item.crawl_batch_id) ?? 0,
        driveSuccess: driveSuccessByBatch.get(item.crawl_batch_id) ?? 0
      })),
      pipeline: WORKFLOW.map((name, index) => ({
        name,
        value: pipelineValues[index] ?? 0,
        status: pipelineValues[index] >= 100 ? "done" : pipelineValues[index] > 0 ? "active" : "todo"
      }))
    }
  };
}

type RpcSummary = Record<string, any>;

function numeric(value: unknown) {
  return Number(value ?? 0);
}

function rpcDistribution(items: Row[], total: number) {
  return items.map((item, index) => ({
    name: item.name === "Unknown" ? "Chưa rõ" : String(item.name ?? "Chưa rõ"),
    value: numeric(item.value),
    percent: total ? `${Math.round((numeric(item.value) / total) * 1000) / 10}%` : "0%",
    color: colors[index % colors.length]
  }));
}

function formatRpcSummary(data: RpcSummary) {
  const rpcCounts = data.counts ?? {};
  const counts = {
    target: numeric(rpcCounts.target),
    projectBatches: numeric(rpcCounts.project_batches),
    collectionBatches: numeric(rpcCounts.collection_batches),
    rawArticles: numeric(rpcCounts.raw_articles),
    eligibleRawArticles: numeric(rpcCounts.eligible_raw_articles),
    excludedRawArticles: numeric(rpcCounts.excluded_raw_articles),
    driveSuccess: numeric(rpcCounts.drive_success),
    processingRuns: numeric(rpcCounts.processing_runs),
    processedSamples: numeric(rpcCounts.processed_samples),
    validProcessedSamples: numeric(rpcCounts.valid_processed_samples),
    annotationAssignments: numeric(rpcCounts.annotation_assignments),
    annotationSubmissions: numeric(rpcCounts.annotation_submissions),
    annotatedSamples: numeric(rpcCounts.annotated_samples),
    annotationTarget: numeric(rpcCounts.annotation_target),
    qcReviews: numeric(rpcCounts.qc_reviews),
    conflicts: numeric(rpcCounts.conflicts),
    resolvedConflicts: numeric(rpcCounts.resolved_conflicts),
    finalDatasetRecords: numeric(rpcCounts.final_dataset_records),
    stageAssignments: numeric(rpcCounts.stage_assignments)
  };
  const selectedBatch = data.selectedBatch;
  const batch = selectedBatch ? {
    id: selectedBatch.id,
    code: selectedBatch.project_batch_code,
    title: selectedBatch.batch_title,
    target: numeric(selectedBatch.target_count),
    sourceCount: selectedBatch.source_ids?.length ?? 0,
    categoryCount: selectedBatch.category_codes?.length ?? 0,
    monthStart: selectedBatch.month_start,
    monthEnd: selectedBatch.month_end,
    deadline: selectedBatch.deadline,
    status: selectedBatch.status,
    createdAt: selectedBatch.created_at
  } : null;
  const roles = data.roles ?? {
    collection: { total: 0, active: 0 },
    processing: { total: 0, active: 0 },
    annotation: { total: 0, active: 0 }
  };
  const imageValid = numeric(data.imageQuality?.valid);
  const imageTotal = numeric(data.imageQuality?.total);
  const labelRows = (data.labelDistribution ?? [])
    .map((item: Row) => ({
      name: numeric(item.label) === 1 ? "Clickbait" : "Không clickbait",
      value: numeric(item.value),
      color: numeric(item.label) === 1 ? colors[0] : colors[1]
    }))
    .filter((item: Row) => item.value > 0)
    .map((item: Row) => ({
      ...item,
      percent: counts.annotationSubmissions ? `${Math.round((item.value / counts.annotationSubmissions) * 1000) / 10}%` : "0%"
    }));
  const pipelineValues = [
    numeric(data.sourceCount) >= DATASET_CONFIG.sourceCount && numeric(data.categoryCount) >= DATASET_CONFIG.categoryCount ? 100 : 0,
    percent(counts.eligibleRawArticles, counts.target),
    percent(counts.validProcessedSamples, counts.eligibleRawArticles),
    percent(counts.annotationSubmissions, counts.annotationTarget),
    percent(counts.qcReviews, counts.validProcessedSamples),
    percent(counts.resolvedConflicts, counts.conflicts),
    percent(counts.finalDatasetRecords, counts.validProcessedSamples),
    data.overall && numeric(data.exportCount) > 0 ? 100 : 0
  ];

  return {
    success: true,
    generatedAt: new Date().toISOString(),
    health: "connected",
    errors: [] as string[],
    latestBatchId: data.latestBatchId ?? null,
    batchOptions: data.batchOptions ?? [],
    roles,
    scope: {
      key: data.overall ? "overall" : selectedBatch?.id ?? "latest",
      kind: data.overall ? "overall" : "batch",
      label: data.overall ? "Toàn dự án" : selectedBatch?.project_batch_code ?? "Batch mới nhất",
      batch,
      counts,
      coverage: percent(counts.eligibleRawArticles, counts.target),
      roleProgress: [
        {
          role: "COLLECTION_MEMBER",
          label: "Role 1 · Thu thập",
          members: numeric(roles.collection?.total),
          activeMembers: numeric(roles.collection?.active),
          done: counts.eligibleRawArticles,
          target: counts.target,
          note: `${counts.rawArticles} raw đã lưu · ${counts.excludedRawArticles} raw bị loại trừ`
        },
        {
          role: "PROCESSING_MEMBER",
          label: "Role 2 · Xử lý",
          members: numeric(roles.processing?.total),
          activeMembers: numeric(roles.processing?.active),
          done: counts.processedSamples,
          target: counts.eligibleRawArticles,
          note: `${counts.processingRuns} run · ${counts.validProcessedSamples} mẫu VALID`
        },
        {
          role: "ANNOTATION_MEMBER",
          label: "Role 3 · Gán nhãn",
          members: numeric(roles.annotation?.total),
          activeMembers: numeric(roles.annotation?.active),
          done: counts.annotationSubmissions,
          target: counts.annotationTarget,
          note: `${counts.annotatedSamples} mẫu đã có nhãn · chính sách 2–3 annotator/mẫu`
        }
      ],
      distributions: {
        sources: rpcDistribution(data.sourceDistribution ?? [], counts.eligibleRawArticles),
        categories: rpcDistribution(data.categoryDistribution ?? [], counts.eligibleRawArticles),
        labels: labelRows
      },
      imageQuality: {
        valid: imageValid,
        total: imageTotal,
        percent: imageTotal ? Math.round((imageValid / imageTotal) * 1000) / 10 : 0
      },
      driveAudit: data.driveAudit ?? {},
      recentSamples: (data.recentSamples ?? []).map((sample: Row) => ({
        id: sample.sample_id,
        rawId: sample.raw_id,
        title: sample.headline_annotation,
        source: sample.source_name,
        category: sample.project_category,
        status: sample.overall_status,
        time: sample.created_at
      })),
      collectionBatches: data.collectionBatches ?? [],
      pipeline: WORKFLOW.map((name, index) => ({
        name,
        value: pipelineValues[index] ?? 0,
        status: pipelineValues[index] >= 100 ? "done" : pipelineValues[index] > 0 ? "active" : "todo"
      }))
    }
  };
}

async function buildRpcDashboardSummary(requestedScope: string) {
  const { data, error } = await supabaseAdmin!.rpc("viclick_dashboard_summary", { p_scope: requestedScope });
  if (error) throw new Error(`Dashboard RPC: ${error.message}`);
  return formatRpcSummary((data ?? {}) as RpcSummary);
}

const inFlightSummaries = new Map<string, Promise<any>>();

function singleFlightSummary<T>(key: string, loader: () => Promise<T>) {
  const active = inFlightSummaries.get(key);
  if (active) return active as Promise<T>;
  const request = loader().finally(() => inFlightSummaries.delete(key));
  inFlightSummaries.set(key, request);
  return request;
}

const loadCachedDashboardSummary = unstable_cache(buildRpcDashboardSummary, ["dashboard-summary-v3"], { revalidate: 45 });

export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const requestedScope = url.searchParams.get("scope") ?? "latest";
  const forceRefresh = url.searchParams.get("refresh") === "1";
  try {
    const requestKey = `${forceRefresh ? "fresh" : "cached"}:${requestedScope}`;
    const payload = await singleFlightSummary(requestKey, () => forceRefresh
      ? buildRpcDashboardSummary(requestedScope)
      : loadCachedDashboardSummary(requestedScope));
    return Response.json(payload, {
      headers: {
        "X-ViClickStance-Cache": forceRefresh ? "bypass" : "45s",
        "X-ViClickStance-Aggregation": "supabase-rpc"
      }
    });
  } catch (error) {
    try {
      const fallback = await singleFlightSummary(`legacy:${requestedScope}`, () => buildDashboardSummary(requestedScope));
      fallback.health = "needs_attention";
      fallback.errors = [...fallback.errors, error instanceof Error ? error.message : "Dashboard RPC failed."];
      return Response.json(fallback, {
        headers: {
          "X-ViClickStance-Cache": "fallback",
          "X-ViClickStance-Aggregation": "legacy"
        }
      });
    } catch (fallbackError) {
      return Response.json({ success: false, message: fallbackError instanceof Error ? fallbackError.message : "Dashboard load failed." }, { status: 500 });
    }
  }
}
