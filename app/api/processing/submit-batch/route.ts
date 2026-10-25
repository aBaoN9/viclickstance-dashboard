import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { checkGoogleDriveConnection, isGoogleDriveConfigured, uploadProcessingBatchOutputsToDrive } from "@/lib/google-drive";
import { driveFailureKind } from "@/lib/drive-retry-policy";
import { elapsedMs, errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { processingRunAccessResponse } from "@/lib/processing-run-access";

const schema = z.object({ batchId: z.string().min(1) });

type ProcessingRunRef = {
  id: string;
  run_code: string | null;
  input_count: number | null;
  collection_batch_id: string | null;
  processing_version: string | null;
  assigned_processor_code: string | null;
  status: string | null;
};

async function resolveRun(batchId: string): Promise<ProcessingRunRef | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId);
  const query = supabaseAdmin!.from("processing_runs").select("id, run_code, input_count, collection_batch_id, processing_version, assigned_processor_code, status");
  const { data, error } = isUuid ? await query.eq("id", batchId).maybeSingle() : await query.eq("run_code", batchId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function countBy(rows: Record<string, unknown>[], key: string) {
  return rows.reduce((counts, row) => {
    const value = String(row[key] ?? "UNKNOWN");
    counts[value] = Number(counts[value] ?? 0) + 1;
    return counts;
  }, {} as Record<string, number>);
}

function metricRows(metrics: Record<string, unknown>) {
  return Object.entries(metrics).map(([metric, value]) => ({ metric, value }));
}

function textValue(value: unknown) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function validateProcessingRows(rawIds: string[], processedRows: Record<string, unknown>[]) {
  const issues: Array<{ rawId: string; code: string; message: string }> = [];
  const processedByRawId = new Map(processedRows.map((row) => [textValue(row.raw_id), row]));

  for (const rawId of rawIds) {
    const row = processedByRawId.get(rawId);
    if (!row) {
      issues.push({ rawId, code: "MISSING_PROCESSED", message: "Raw này chưa có bản processed." });
      continue;
    }

    const status = textValue(row.overall_status);
    const textStatus = textValue(row.text_quality_status);
    const imageStatus = textValue(row.image_quality_status);
    const metadataStatus = textValue(row.metadata_quality_status);
    const duplicateStatus = textValue(row.duplicate_status);
    const note = textValue(row.processing_note);
    const reason = textValue(row.rejection_reason);

    if (!textValue(row.sample_id)) issues.push({ rawId, code: "MISSING_SAMPLE_ID", message: "Thiếu sample_id." });
    if (!textValue(row.headline_annotation)) issues.push({ rawId, code: "MISSING_HEADLINE_ANNOTATION", message: "Thiếu headline_annotation." });
    if (!textValue(row.source_id)) issues.push({ rawId, code: "MISSING_SOURCE", message: "Thiếu source_id." });
    if (!textValue(row.project_category)) issues.push({ rawId, code: "MISSING_CATEGORY", message: "Thiếu project_category." });
    if (!textValue(row.publish_datetime_iso)) issues.push({ rawId, code: "MISSING_PUBLISH_DATETIME", message: "Thiếu publish_datetime_iso." });
    if (!textValue(row.canonical_url_clean)) issues.push({ rawId, code: "MISSING_CANONICAL_URL", message: "Thiếu canonical_url_clean." });

    if (status === "VALID") {
      if (textStatus !== "PASS") issues.push({ rawId, code: "VALID_TEXT_NOT_PASS", message: "VALID yêu cầu text_quality_status = PASS." });
      if (imageStatus !== "PASS") issues.push({ rawId, code: "VALID_IMAGE_NOT_PASS", message: "VALID yêu cầu image_quality_status = PASS." });
      if (metadataStatus !== "PASS") issues.push({ rawId, code: "VALID_METADATA_NOT_PASS", message: "VALID yêu cầu metadata_quality_status = PASS." });
      if (duplicateStatus === "DUPLICATE") issues.push({ rawId, code: "VALID_DUPLICATE", message: "Mẫu DUPLICATE không được đi annotation-ready." });
      if (!textValue(row.thumbnail_image_path) && !textValue(row.original_image_path)) issues.push({ rawId, code: "VALID_IMAGE_PATH_MISSING", message: "VALID yêu cầu có đường dẫn ảnh processed hoặc ảnh gốc." });
    }

    if (status === "REVIEW" && !note && !reason) issues.push({ rawId, code: "REVIEW_NOTE_MISSING", message: "Mẫu REVIEW cần processing_note hoặc rejection_reason." });
    if (status === "REJECTED" && !reason) issues.push({ rawId, code: "REJECT_REASON_MISSING", message: "Mẫu REJECTED cần rejection_reason." });
  }

  return issues;
}

function clusterRows(rows: Record<string, unknown>[], key: string) {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const value = textValue(row[key]) || "UNASSIGNED";
    groups.set(value, [...(groups.get(value) ?? []), row]);
  }
  return Array.from(groups.entries()).map(([cluster_id, rowsInCluster]) => ({
    [key]: cluster_id,
    sample_count: rowsInCluster.length,
    sample_ids: rowsInCluster.map((row) => textValue(row.sample_id)).filter(Boolean).join("|"),
    raw_ids: rowsInCluster.map((row) => textValue(row.raw_id)).filter(Boolean).join("|")
  }));
}

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const startedAt = performance.now();
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin nộp batch xử lý chưa hợp lệ." }, { status: 400 });

  try {
    const run = await resolveRun(parsed.data.batchId);
    if (!run) return Response.json({ success: false, message: "Không tìm thấy processing run." }, { status: 404 });
    const denied = processingRunAccessResponse(auth.profile, run, true);
    if (denied) return denied;

    const [itemsResult, processedResult, validResult] = await Promise.all([
      supabaseAdmin!.from("processing_run_raw_items").select("raw_id", { count: "exact" }).eq("processing_run_id", run.id).order("ordinal"),
      supabaseAdmin!.from("processed_samples").select("sample_id", { count: "exact" }).eq("processing_run_id", run.id),
      supabaseAdmin!.from("processed_samples").select("sample_id", { count: "exact", head: true }).eq("processing_run_id", run.id).eq("overall_status", "VALID")
    ]);
    const error = itemsResult.error ?? processedResult.error ?? validResult.error;
    if (error) return Response.json({ success: false, message: error.message }, { status: 500 });

    const rawCount = itemsResult.count ?? run.input_count ?? 0;
    const processedCount = processedResult.count ?? 0;
    const validCount = validResult.count ?? 0;
    if (rawCount > 0 && processedCount < rawCount) {
      return Response.json({ success: false, message: `Batch còn ${rawCount - processedCount} raw chưa lưu bản processed.` }, { status: 409 });
    }
    if (!isGoogleDriveConfigured()) {
      return Response.json({ success: false, message: "Chưa cấu hình Google Drive nên chưa thể nộp batch xử lý theo guide." }, { status: 500 });
    }

    const rawIds = (itemsResult.data ?? []).map((row) => row.raw_id as string);
    const [processedRowsResult, imageRowsResult] = await Promise.all([
      supabaseAdmin!.from("processed_samples").select("*").eq("processing_run_id", run.id).order("sample_id"),
      rawIds.length ? supabaseAdmin!.from("image_manifest").select("*").in("raw_id", rawIds).order("raw_id") : Promise.resolve({ data: [], error: null })
    ]);
    const exportError = processedRowsResult.error ?? imageRowsResult.error;
    if (exportError) return Response.json({ success: false, message: exportError.message }, { status: 500 });

    const processedRows = (processedRowsResult.data ?? []) as Record<string, unknown>[];
    const processingIssues = validateProcessingRows(rawIds, processedRows);
    if (processingIssues.length) {
      const preview = processingIssues.slice(0, 6).map((issue) => `${issue.rawId}: ${issue.message}`).join(" | ");
      return Response.json({ success: false, message: `Batch chưa đủ điều kiện nộp xử lý: ${preview}${processingIssues.length > 6 ? ` và ${processingIssues.length - 6} lỗi khác.` : ""}`, issues: processingIssues }, { status: 409 });
    }

    const validRows = processedRows.filter((row) => row.overall_status === "VALID");
    const reviewRows = processedRows.filter((row) => row.overall_status === "REVIEW");
    const rejectedRows = processedRows.filter((row) => row.overall_status === "REJECTED");
    const duplicateRows = processedRows.filter((row) => row.duplicate_status && row.duplicate_status !== "UNIQUE");
    const eventRows = clusterRows(validRows, "event_cluster_id");
    const annotationReadyRows = validRows.map((row) => ({
      sample_id: row.sample_id,
      headline_annotation: row.headline_annotation,
      batch_id: run.run_code ?? run.id,
      annotation_status: "READY"
    }));
    const hiddenMetadataRows = validRows.map((row) => ({
      sample_id: row.sample_id,
      raw_id: row.raw_id,
      source_id: row.source_id,
      source_name: row.source_name,
      source_domain: row.source_domain,
      article_url: row.article_url,
      canonical_url_clean: row.canonical_url_clean,
      project_category: row.project_category,
      publish_month: row.publish_month,
      original_image_path: row.original_image_path,
      thumbnail_image_path: row.thumbnail_image_path,
      event_cluster_id: row.event_cluster_id,
      processing_version: row.processing_version
    }));
    const summaryRows = metricRows({
      run_code: run.run_code ?? run.id,
      processing_version: run.processing_version ?? "v0.1",
      input_raw_samples: rawCount,
      processed_samples: processedCount,
      valid_samples: validRows.length,
      review_samples: reviewRows.length,
      rejected_samples: rejectedRows.length,
      duplicate_samples: duplicateRows.length,
      image_rows: imageRowsResult.data?.length ?? 0,
      source_distribution: JSON.stringify(countBy(processedRows, "source_id")),
      category_distribution: JSON.stringify(countBy(processedRows, "project_category")),
      month_distribution: JSON.stringify(countBy(processedRows, "publish_month")),
      exported_at: new Date().toISOString()
    });

    let driveResult: Awaited<ReturnType<typeof uploadProcessingBatchOutputsToDrive>>;
    try {
      await checkGoogleDriveConnection();
      driveResult = await uploadProcessingBatchOutputsToDrive({
        runCode: run.run_code ?? run.id,
        processingVersion: run.processing_version ?? "v0.1",
        processedRows,
        annotationReadyRows,
        hiddenMetadataRows,
        rejectedRows,
        reviewRows,
        imageManifestRows: (imageRowsResult.data ?? []) as Record<string, unknown>[],
        duplicateRows,
        eventRows,
        summaryRows
      });
    } catch (driveError) {
      if (driveFailureKind(driveError) === "AUTH") {
        const detail = errorMessage(driveError, "Cần kiểm tra quyền kết nối Google Drive.").replace(/^DRIVE_AUTH_REQUIRED:\s*/, "");
        const message = `Chưa thể nộp batch vì kết nối Google Drive cần được PM kiểm tra. ${detail} Các mẫu đã xử lý vẫn được lưu, không cần làm lại; nộp lại batch sau khi PM khôi phục kết nối.`;
        await logOperationalEvent({ requestId, severity: "WARNING", area: "PROCESSING", action: "SUBMIT_BATCH", status: "DRIVE_AUTH_REQUIRED", message, profile: auth.profile, batchId: run.run_code ?? run.id, durationMs: elapsedMs(startedAt) });
        return responseWithRequestId({ success: false, code: "PROCESSING_DRIVE_AUTH_REQUIRED", requiresAuth: true, message }, requestId, { status: 409 });
      }
      const message = `Chưa xuất được Drive theo guide: ${errorMessage(driveError, "lỗi không xác định")}`;
      await logOperationalEvent({ requestId, severity: "ERROR", area: "PROCESSING", action: "SUBMIT_BATCH", status: "DRIVE_FAILED", message, profile: auth.profile, batchId: run.run_code ?? run.id, durationMs: elapsedMs(startedAt) });
      return responseWithRequestId({ success: false, code: "PROCESSING_DRIVE_EXPORT_FAILED", message }, requestId, { status: 500 });
    }

    const { error: updateError } = await supabaseAdmin!
      .from("processing_runs")
      .update({ status: "READY_FOR_ANNOTATION", completed_at: new Date().toISOString(), output_drive_path: driveResult.basePath })
      .eq("id", run.id);
    if (updateError) return Response.json({ success: false, message: updateError.message }, { status: 500 });

    if (run.collection_batch_id) {
      await supabaseAdmin!.from("collection_batches").update({ status: "PROCESSED", updated_at: new Date().toISOString() }).eq("crawl_batch_id", run.collection_batch_id);
    }

    await logOperationalEvent({ requestId, severity: "INFO", area: "PROCESSING", action: "SUBMIT_BATCH", status: "SUCCESS", message: `Đã nộp ${run.run_code ?? run.id}: ${validCount} mẫu VALID.`, profile: auth.profile, batchId: run.run_code ?? run.id, durationMs: elapsedMs(startedAt), details: { rawCount, processedCount, validCount, drivePath: driveResult.basePath } });
    return responseWithRequestId({ success: true, message: `Đã nộp ${run.run_code ?? run.id}: ${processedCount}/${rawCount} processed, ${validCount} mẫu VALID vào annotation-ready. Drive: ${driveResult.basePath}.`, rawCount, processedCount, validCount, drive: driveResult }, requestId);
  } catch (error) {
    const message = errorMessage(error, "Không nộp được batch xử lý.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "PROCESSING", action: "SUBMIT_BATCH", status: "FAILED", message, profile: auth.profile, batchId: parsed.success ? parsed.data.batchId : null, durationMs: elapsedMs(startedAt) });
    return responseWithRequestId({ success: false, code: "PROCESSING_SUBMIT_FAILED", message }, requestId, { status: 500 });
  }
}

