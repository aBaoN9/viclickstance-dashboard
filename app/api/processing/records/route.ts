import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { processingRunAccessResponse } from "@/lib/processing-run-access";
import { isGoogleDriveConfigured, uploadProcessedSampleToDrive } from "@/lib/google-drive";

const postSchema = z.object({
  batchId: z.string().min(1),
  rawId: z.string().min(1),
  headlineAnnotation: z.string().min(1),
  leadClean: z.string().optional().nullable(),
  bodyExcerptClean: z.string().optional().nullable(),
  projectCategory: z.string().min(1),
  overallStatus: z.enum(["VALID", "REVIEW", "REJECTED"]),
  textQualityStatus: z.enum(["PASS", "REVIEW", "REJECT"]),
  imageQualityStatus: z.enum(["PASS", "REVIEW", "REJECT"]),
  metadataQualityStatus: z.enum(["PASS", "REVIEW", "REJECT"]),
  duplicateStatus: z.enum(["UNIQUE", "REVIEW", "DUPLICATE"]),
  rejectionReason: z.string().optional().nullable(),
  processingNote: z.string().optional().nullable()
});

type ProcessingRunRef = { id: string; run_code: string | null; collection_batch_id: string | null; raw_snapshot_id: string | null; assigned_processor_code: string | null; status: string | null };

function sampleIdFromRawId(rawId: string) {
  let hash = 2166136261;
  for (let index = 0; index < rawId.length; index += 1) {
    hash ^= rawId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `VCS${String(Math.abs(hash) % 10000000).padStart(7, "0")}`;
}

function countWords(value: string | null | undefined) {
  return value?.trim() ? value.trim().split(/\s+/).filter(Boolean).length : 0;
}

function publishMonth(value: string | null | undefined) {
  return value?.slice(0, 7) || null;
}

function missingColumnName(message: string) {
  return message.match(/Could not find the '([^']+)' column/)?.[1] ?? null;
}

async function upsertProcessedSample(payload: Record<string, unknown>) {
  const workingPayload = { ...payload };
  const removedColumns: string[] = [];

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { error } = await supabaseAdmin!.from("processed_samples").upsert(workingPayload, { onConflict: "sample_id" });
    if (!error) return { removedColumns };

    const column = missingColumnName(error.message);
    if (!column || !(column in workingPayload)) throw error;
    delete workingPayload[column];
    removedColumns.push(column);
  }

  throw new Error("processed_samples schema cache is missing too many columns.");
}

async function resolveRun(batchId: string): Promise<ProcessingRunRef | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId);
  const query = supabaseAdmin!.from("processing_runs").select("id, run_code, collection_batch_id, raw_snapshot_id, assigned_processor_code, status");
  const { data, error } = isUuid ? await query.eq("id", batchId).maybeSingle() : await query.eq("run_code", batchId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function rawIdsForRun(run: ProcessingRunRef) {
  const { data, error } = await supabaseAdmin!
    .from("processing_run_raw_items")
    .select("raw_id")
    .eq("processing_run_id", run.id)
    .order("ordinal");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.raw_id as string);
}

async function loadRecords(run: ProcessingRunRef) {
  const rawIds = await rawIdsForRun(run);
  if (!rawIds.length) return { run, records: [] };

  const { data: rawRows, error: rawError } = await supabaseAdmin!
    .from("raw_articles")
    .select("raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_iso, updated_datetime_iso, thumbnail_url, image_file_name, html_file_name, page_status, collector_id, crawl_batch_id")
    .in("raw_id", rawIds)
    .order("raw_id");
  if (rawError) throw new Error(rawError.message);

  const [imagesResult, processedResult] = await Promise.all([
    supabaseAdmin!.from("image_manifest").select("raw_id, image_url, local_image_path, image_extension, mime_type, image_width, image_height, file_size_bytes, sha256, download_status, is_main_image, is_placeholder, image_note").in("raw_id", rawIds),
    supabaseAdmin!.from("processed_samples").select("sample_id, raw_id, headline_annotation, lead_clean, body_excerpt_clean, project_category, overall_status, text_quality_status, image_quality_status, metadata_quality_status, duplicate_status, rejection_reason, processing_note, updated_at").eq("processing_run_id", run.id).in("raw_id", rawIds)
  ]);
  if (imagesResult.error) throw new Error(imagesResult.error.message);
  if (processedResult.error) throw new Error(processedResult.error.message);

  const imageByRawId = new Map((imagesResult.data ?? []).map((row) => [row.raw_id, row]));
  const processedByRawId = new Map((processedResult.data ?? []).map((row) => [row.raw_id, row]));
  const rawOrder = new Map(rawIds.map((rawId, index) => [rawId, index]));
  const records = (rawRows ?? [])
    .sort((left, right) => (rawOrder.get(left.raw_id) ?? 0) - (rawOrder.get(right.raw_id) ?? 0))
    .map((raw) => ({ raw, image: imageByRawId.get(raw.raw_id) ?? null, processed: processedByRawId.get(raw.raw_id) ?? null }));
  return { run, records };
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") ?? "";
  if (!batchId) return Response.json({ success: false, message: "Thiếu batchId." }, { status: 400 });

  try {
    const run = await resolveRun(batchId);
    if (!run) return Response.json({ success: false, message: "Processing run not found." }, { status: 404 });
    const denied = processingRunAccessResponse(auth.profile, run);
    if (denied) return denied;
    const { records } = await loadRecords(run);
    return Response.json({ success: true, run, records });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Kh\u00f4ng t\u1ea3i \u0111\u01b0\u1ee3c d\u1eef li\u1ec7u x\u1eed l\u00fd." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin xử lý chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });

  const run = await resolveRun(parsed.data.batchId);
  if (!run) return Response.json({ success: false, message: "Kh\u00f4ng t\u00ecm th\u1ea5y processing run." }, { status: 404 });
  const denied = processingRunAccessResponse(auth.profile, run, true);
  if (denied) return denied;

  const { data: runItem, error: itemError } = await supabaseAdmin!
    .from("processing_run_raw_items")
    .select("processing_run_id, raw_id, item_status")
    .eq("processing_run_id", run.id)
    .eq("raw_id", parsed.data.rawId)
    .maybeSingle();
  if (itemError) return Response.json({ success: false, message: itemError.message }, { status: 500 });
  if (!runItem) return Response.json({ success: false, message: "Raw sample không thuộc processing run này." }, { status: 403 });

  const { data: raw, error: rawError } = await supabaseAdmin!
    .from("raw_articles")
    .select("raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_iso, updated_datetime_iso, page_status, collection_note")
    .eq("raw_id", parsed.data.rawId)
    .maybeSingle();
  if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });
  if (!raw) return Response.json({ success: false, message: "Kh\u00f4ng t\u00ecm th\u1ea5y raw sample trong run." }, { status: 404 });
  if (raw.page_status !== "valid") {
    const excluded = String(raw.collection_note ?? "").includes("DQ_EXCLUDED:OUT_OF_SCOPE_MONTH");
    return Response.json({ success: false, message: excluded ? "Raw này đã bị loại trừ vì bài không thuộc tháng được giao. Dữ liệu cũ chỉ được giữ để truy vết." : `Raw có page_status=${raw.page_status || "trống"}, không được xử lý tiếp.` }, { status: 409 });
  }
  if (!raw.publish_datetime_iso) return Response.json({ success: false, message: "Raw sample thiếu publish_datetime_iso, cần trả về Thu thập." }, { status: 400 });

  const { data: images } = await supabaseAdmin!
    .from("image_manifest")
    .select("raw_id, local_image_path, image_width, image_height, file_size_bytes, sha256, download_status, is_main_image")
    .eq("raw_id", parsed.data.rawId)
    .order("is_main_image", { ascending: false })
    .limit(1);
  const image = images?.[0] ?? null;

  const { data: existingProcessed, error: existingError } = await supabaseAdmin!
    .from("processed_samples")
    .select("sample_id")
    .eq("raw_id", raw.raw_id)
    .maybeSingle();
  if (existingError) return Response.json({ success: false, message: existingError.message }, { status: 500 });

  const note = [run.run_code ?? run.id, parsed.data.processingNote ?? ""].filter(Boolean).join(" | ");
  const canonicalUrl = raw.canonical_url || raw.article_url;
  const payload = {
    sample_id: existingProcessed?.sample_id ?? sampleIdFromRawId(raw.raw_id),
    raw_id: raw.raw_id,
    processing_run_id: run.id,
    raw_snapshot_id: run.raw_snapshot_id,
    processing_version: "v0.1",
    processing_datetime: new Date().toISOString(),
    source_id: raw.source_id,
    source_name: raw.source_name,
    source_domain: raw.source_domain,
    article_url: raw.article_url,
    final_url: canonicalUrl,
    canonical_url_clean: canonicalUrl,
    headline_raw: raw.headline_raw,
    headline_annotation: parsed.data.headlineAnnotation,
    headline_model: null,
    lead_raw: raw.lead_raw,
    lead_clean: parsed.data.leadClean ?? raw.lead_raw,
    body_excerpt_clean: parsed.data.bodyExcerptClean ?? raw.body_excerpt_raw,
    headline_char_count: parsed.data.headlineAnnotation.length,
    headline_word_count: countWords(parsed.data.headlineAnnotation),
    language_detected: "vi",
    language_confidence: 1,
    category_raw: raw.category_raw,
    subcategory_raw: raw.subcategory_raw,
    project_category: parsed.data.projectCategory,
    project_category_status: parsed.data.metadataQualityStatus,
    publish_datetime_iso: raw.publish_datetime_iso,
    updated_datetime_iso: raw.updated_datetime_iso,
    publish_month: publishMonth(raw.publish_datetime_iso),
    original_image_path: image?.local_image_path ?? null,
    standard_image_path: image?.local_image_path ?? null,
    thumbnail_image_path: image?.local_image_path ?? null,
    image_width: image?.image_width ?? null,
    image_height: image?.image_height ?? null,
    image_file_size: image?.file_size_bytes ?? null,
    image_sha256: image?.sha256 ?? null,
    image_status: image?.download_status ?? null,
    duplicate_status: parsed.data.duplicateStatus,
    text_quality_status: parsed.data.textQualityStatus,
    image_quality_status: parsed.data.imageQualityStatus,
    metadata_quality_status: parsed.data.metadataQualityStatus,
    overall_status: parsed.data.overallStatus,
    rejection_reason: parsed.data.rejectionReason || null,
    reviewer_id: auth.profile.id,
    processing_note: note,
    updated_at: new Date().toISOString()
  };

  let schemaFallbackColumns: string[] = [];
  try {
    const result = await upsertProcessedSample(payload);
    schemaFallbackColumns = result.removedColumns;
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Kh\u00f4ng l\u01b0u \u0111\u01b0\u1ee3c b\u1ea3n processed." }, { status: 500 });
  }

  await supabaseAdmin!
    .from("processing_run_raw_items")
    .update({ item_status: parsed.data.overallStatus === "VALID" ? "PROCESSED" : parsed.data.overallStatus })
    .eq("processing_run_id", run.id)
    .eq("raw_id", raw.raw_id);

  let driveResult: Awaited<ReturnType<typeof uploadProcessedSampleToDrive>> | null = null;
  let driveWarning = "";
  if (isGoogleDriveConfigured()) {
    try {
      driveResult = await uploadProcessedSampleToDrive({
        runCode: run.run_code ?? run.id,
        sampleId: String(payload.sample_id),
        rawId: raw.raw_id,
        overallStatus: parsed.data.overallStatus,
        processedRow: payload,
        annotationReadyRow: parsed.data.overallStatus === "VALID" ? {
          sample_id: payload.sample_id,
          raw_id: raw.raw_id,
          headline_annotation: parsed.data.headlineAnnotation,
          source_id: raw.source_id,
          category: parsed.data.projectCategory,
          canonical_url: canonicalUrl,
          event_cluster_id: "",
          annotation_batch_id: run.run_code ?? run.id
        } : null,
        issueRow: parsed.data.overallStatus !== "VALID" ? {
          logged_at: new Date().toISOString(),
          raw_id: raw.raw_id,
          issue_type: parsed.data.overallStatus,
          severity: parsed.data.overallStatus === "REJECTED" ? "HIGH" : "MEDIUM",
          description: parsed.data.rejectionReason || parsed.data.processingNote || "",
          resolution: parsed.data.overallStatus === "REJECTED" ? "Không đưa sang gán nhãn" : "Chờ kiểm tra lại",
          status: parsed.data.overallStatus
        } : null
      });
    } catch (driveError) {
      driveWarning = driveError instanceof Error ? driveError.message : "Không lưu được file processed lên Drive.";
    }
  }

  const destination =
    parsed.data.overallStatus === "VALID"
      ? "Đã đưa mẫu VALID vào processed và annotation-ready."
      : parsed.data.overallStatus === "REJECTED"
        ? "Đã lưu mẫu REJECTED vào processed report."
        : "Đã lưu mẫu REVIEW vào processing issue log.";
  const schemaNote = schemaFallbackColumns.length ? " Supabase đang thiếu cột " + schemaFallbackColumns.join(", ") + "; đã lưu phần dữ liệu tương thích trước." : "";
  const driveNote = driveResult ? ` Drive: ${driveResult.basePath}.` : driveWarning ? ` Drive: ${driveWarning}` : "";

  return Response.json({ success: true, sampleId: payload.sample_id, schemaFallbackColumns, drive: driveResult, driveWarning, message: `Đã lưu xử lý cho ${raw.raw_id}. ${destination}${driveNote}${schemaNote}` });
}


