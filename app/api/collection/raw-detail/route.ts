import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const rawDetailSelectWithDriveStatus = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, drive_upload_status, drive_error, drive_uploaded_at, created_at";
const rawDetailSelectFallback = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, created_at";

const patchSchema = z.object({
  rawId: z.string().min(1),
  raw: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()])).optional().default({}),
  image: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()])).optional().default({}),
  crawlLog: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()])).optional().default({})
});

const editableRawFields = new Set([
  "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "category_raw", "subcategory_raw", "project_category",
  "publish_datetime_raw", "publish_datetime_iso", "updated_datetime_iso", "timezone", "crawl_datetime_iso", "author_raw", "article_type", "language",
  "thumbnail_url", "image_alt", "image_caption", "image_credit", "http_status", "page_status", "collection_note"
]);
const editableImageFields = new Set(["image_url", "mime_type", "image_width", "image_height", "file_size_bytes", "download_status", "is_main_image", "is_placeholder", "image_note"]);
const editableLogFields = new Set(["requested_url", "final_url", "request_datetime", "http_status", "retry_count", "content_type", "elapsed_ms", "error_type", "error_message", "crawler_version"]);
const lockedCollectionStatuses = new Set(["READY_FOR_PROCESSING", "PARTIAL_PROCESSING", "PROCESSING", "PROCESSED", "READY_FOR_ANNOTATION"]);

function normalizeCollectionStatus(status: unknown) {
  return String(status ?? "OPEN").trim().toUpperCase().replace(/\s+/g, "_");
}

function isCollectionLocked(status: unknown) {
  return lockedCollectionStatuses.has(normalizeCollectionStatus(status));
}

function missingDriveStatusColumn(message: string) {
  return /drive_upload_status|drive_error|drive_uploaded_at/i.test(message);
}

function cleanString(value: unknown) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

function cleanNumber(value: unknown) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function cleanFlag(value: unknown) {
  if (value === true || value === 1 || value === "1" || String(value).toLowerCase() === "true") return 1;
  return 0;
}

function pickEditable(input: Record<string, unknown>, allowed: Set<string>, numericFields = new Set<string>(), flagFields = new Set<string>()) {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key)) continue;
    if (numericFields.has(key)) payload[key] = cleanNumber(value);
    else if (flagFields.has(key)) payload[key] = cleanFlag(value);
    else payload[key] = cleanString(value);
  }
  return payload;
}

async function loadRaw(rawId: string) {
  let rawResult = await supabaseAdmin!
    .from("raw_articles")
    .select(rawDetailSelectWithDriveStatus)
    .eq("raw_id", rawId)
    .maybeSingle();
  if (rawResult.error && missingDriveStatusColumn(rawResult.error.message)) {
    const fallbackResult = await supabaseAdmin!
      .from("raw_articles")
      .select(rawDetailSelectFallback)
      .eq("raw_id", rawId)
      .maybeSingle();
    rawResult = fallbackResult.error ? fallbackResult : {
      ...fallbackResult,
      data: fallbackResult.data ? { ...fallbackResult.data, drive_upload_status: "PENDING", drive_error: null, drive_uploaded_at: null } : fallbackResult.data
    };
  }
  return rawResult;
}

async function loadRelated(rawId: string) {
  const [imageResult, logResult] = await Promise.all([
    supabaseAdmin!.from("image_manifest").select("raw_id, image_url, local_image_path, image_extension, mime_type, image_width, image_height, file_size_bytes, download_status, is_main_image, is_placeholder, image_note").eq("raw_id", rawId).maybeSingle(),
    supabaseAdmin!.from("crawl_logs").select("raw_id, request_id, requested_url, final_url, request_datetime, http_status, retry_count, content_type, elapsed_ms, error_type, error_message, crawler_version").eq("raw_id", rawId).maybeSingle()
  ]);
  return { image: imageResult.data ?? null, crawlLog: logResult.data ?? null, error: imageResult.error ?? logResult.error };
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const rawId = url.searchParams.get("rawId") ?? "";
  if (!rawId) return Response.json({ success: false, message: "Thiếu rawId." }, { status: 400 });

  const { data: raw, error: rawError } = await loadRaw(rawId);
  if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });
  if (!raw) return Response.json({ success: false, message: "Không tìm thấy bài đã lưu trong Supabase." }, { status: 404 });

  const related = await loadRelated(rawId);
  if (related.error) return Response.json({ success: false, message: related.error.message }, { status: 500 });
  return Response.json({ success: true, raw, image: related.image, crawlLog: related.crawlLog });
}

export async function PATCH(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Payload sửa raw không hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });

  const { rawId } = parsed.data;
  const current = await loadRaw(rawId);
  if (current.error) return Response.json({ success: false, message: current.error.message }, { status: 500 });
  if (!current.data) return Response.json({ success: false, message: "Không tìm thấy raw cần sửa." }, { status: 404 });

  const profileCode = auth.profile.email?.split("@")[0]?.toUpperCase() ?? "";
  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  if (!isManager && String(current.data.collector_id ?? "").toUpperCase() !== profileCode) {
    return Response.json({ success: false, message: "Chỉ người thu thập của raw này mới được sửa." }, { status: 403 });
  }

  const { data: batch, error: batchError } = await supabaseAdmin!
    .from("collection_batches")
    .select("crawl_batch_id, status")
    .eq("crawl_batch_id", current.data.crawl_batch_id)
    .maybeSingle();
  if (batchError) return Response.json({ success: false, message: batchError.message }, { status: 500 });
  if (isCollectionLocked(batch?.status)) {
    return Response.json({ success: false, message: "Batch đã gửi sang Xử lý, raw chỉ được xem lại." }, { status: 409 });
  }

  const rawPayload = pickEditable(parsed.data.raw, editableRawFields, new Set(["http_status"]));
  if (!rawPayload.publish_datetime_raw && rawPayload.publish_datetime_iso) rawPayload.publish_datetime_raw = rawPayload.publish_datetime_iso;
  if (!rawPayload.publish_datetime_iso && rawPayload.publish_datetime_raw) rawPayload.publish_datetime_iso = rawPayload.publish_datetime_raw;
  if (Object.keys(rawPayload).length) {
    const { error } = await supabaseAdmin!.from("raw_articles").update(rawPayload).eq("raw_id", rawId);
    if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  }

  const imagePayload = pickEditable(parsed.data.image, editableImageFields, new Set(["image_width", "image_height", "file_size_bytes"]), new Set(["is_main_image", "is_placeholder"]));
  if (Object.keys(imagePayload).length) {
    const { error } = await supabaseAdmin!.from("image_manifest").update(imagePayload).eq("raw_id", rawId);
    if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  }

  const logPayload = pickEditable(parsed.data.crawlLog, editableLogFields, new Set(["http_status", "retry_count", "elapsed_ms"]));
  if (Object.keys(logPayload).length) {
    const { error } = await supabaseAdmin!.from("crawl_logs").update(logPayload).eq("raw_id", rawId);
    if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  }

  const { data: raw, error: rawError } = await loadRaw(rawId);
  if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });
  const related = await loadRelated(rawId);
  if (related.error) return Response.json({ success: false, message: related.error.message }, { status: 500 });
  return Response.json({ success: true, message: "Đã cập nhật raw.", raw, image: related.image, crawlLog: related.crawlLog });
}
