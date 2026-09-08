import { createHash } from "crypto";
import { gzipSync } from "zlib";
import sharp from "sharp";
import { z } from "zod";
import { fetchArticlePage } from "@/lib/article-page-fetch";
import { requireApiProfile } from "@/lib/api-auth";
import { acquireCollectionBatchSaveLock, CollectionSaveBusyError } from "@/lib/collection-save-lock";
import { estimatedArticleWordCount, readableTextFromHtml } from "@/lib/collection-excerpt";
import { normalizeGuideUrl, publicationMonthInVietnam } from "@/lib/collection-guide-validation";
import { runCollectionHandoffCheck } from "@/lib/collection-handoff-check";
import { withRawDriveManifestLock } from "@/lib/drive-manifest-lock";
import { isGoogleDriveConfigured, rawDriveBasePath, syncCollectionRawToDrive } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";

const rawSelectWithDrive = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, body_word_count, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, drive_upload_status, drive_error, drive_uploaded_at, created_at, updated_at";
const rawSelectFallback = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, body_word_count, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, created_at, updated_at";
const recordSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()]));
const patchSchema = z.object({
  rawId: z.string().regex(/^VCS_SRC\d{2}_\d{6}_\d{5}$/),
  expectedUpdatedAt: z.string().min(1),
  mode: z.enum(["PATCH", "REPLACE_ARTICLE"]).optional().default("PATCH"),
  replacementReason: z.string().trim().max(1000).optional().default(""),
  raw: recordSchema.optional().default({}),
  image: recordSchema.optional().default({}),
  crawlLog: recordSchema.optional().default({}),
  imageUpload: z.object({ base64: z.string().min(1), mimeType: z.string().min(1), originalName: z.string().optional() }).optional().nullable()
});

const editableRawFields = new Set([
  "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "category_raw", "subcategory_raw", "project_category",
  "publish_datetime_raw", "publish_datetime_iso", "updated_datetime_iso", "timezone", "crawl_datetime_iso", "author_raw", "article_type", "language",
  "thumbnail_url", "image_alt", "image_caption", "image_credit", "http_status", "page_status", "collection_note"
]);
const editableImageFields = new Set(["image_url", "mime_type", "image_width", "image_height", "file_size_bytes", "download_status", "is_main_image", "is_placeholder", "image_note"]);
const editableLogFields = new Set(["requested_url", "final_url", "request_datetime", "http_status", "retry_count", "content_type", "elapsed_ms", "error_type", "error_message", "crawler_version"]);
const writableStatuses = new Set(["OPEN", "IN_PROGRESS", "NEED_MORE"]);

function normalizeStatus(value: unknown) { return String(value ?? "OPEN").trim().toUpperCase().replace(/\s+/g, "_"); }
function missingDriveColumns(message: string) { return /drive_upload_status|drive_error|drive_uploaded_at/i.test(message); }
function textValue(value: unknown) { return value === null || value === undefined ? "" : String(value).trim(); }
function cleanString(value: unknown) { const text = textValue(value); return text || null; }
function cleanNumber(value: unknown) { const text = textValue(value); if (!text) return null; const number = Number(text); return Number.isFinite(number) ? number : null; }
function cleanFlag(value: unknown) { return value === true || value === 1 || value === "1" || textValue(value).toLowerCase() === "true" ? 1 : 0; }
function wordCount(value: unknown) { const text = textValue(value); return text ? text.split(/\s+/).filter(Boolean).length : 0; }
function pickEditable(input: Record<string, unknown>, allowed: Set<string>, numeric = new Set<string>(), flags = new Set<string>()) {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key)) continue;
    payload[key] = numeric.has(key) ? cleanNumber(value) : flags.has(key) ? cleanFlag(value) : cleanString(value);
  }
  return payload;
}
function normalizePageStatus(value: unknown) { const status = textValue(value).toLowerCase(); return ["valid", "rejected", "error", "review"].includes(status) ? status : "review"; }
function normalizeArticleType(value: unknown) { const type = textValue(value).toLowerCase(); return ["analysis", "interview", "opinion", "other"].includes(type) ? type : "News"; }
function hostMatchesSource(urlValue: unknown, domainValue: unknown) {
  try {
    const host = new URL(textValue(urlValue)).hostname.toLowerCase().replace(/^www\./, "");
    const domain = textValue(domainValue).toLowerCase().replace(/^www\./, "");
    return Boolean(domain && (host === domain || host.endsWith(`.${domain}`)));
  } catch { return false; }
}

async function prepareImage(upload: NonNullable<z.infer<typeof patchSchema>["imageUpload"]>) {
  const input = Buffer.from(upload.base64, "base64");
  if (!input.length) throw new Error("File ảnh thay thế bị rỗng.");
  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try { metadata = await sharp(input).metadata(); } catch { throw new Error("Không đọc được ảnh thay thế. Hãy dùng JPG, PNG, WebP hoặc AVIF hợp lệ."); }
  const originalExtension = textValue(upload.originalName).split(".").pop()?.toLowerCase() ?? "";
  const detected = String(metadata.format ?? "").toLowerCase();
  const isAvif = detected === "avif" || originalExtension === "avif" || upload.mimeType.toLowerCase() === "image/avif";
  let output = input;
  let extension = detected === "jpeg" ? "jpg" : detected;
  let mimeType = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
  let width = metadata.width ?? null;
  let height = metadata.height ?? null;
  if (isAvif) {
    const converted = await sharp(input).rotate().jpeg({ quality: 92, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    output = converted.data; extension = "jpg"; mimeType = "image/jpeg"; width = converted.info.width; height = converted.info.height;
  }
  if (!["jpg", "png", "webp"].includes(extension)) throw new Error("Ảnh thay thế phải là JPG, PNG, WebP hoặc AVIF.");
  return {
    base64: output.toString("base64"), mimeType, extension, width, height, fileSizeBytes: output.length,
    sha256: createHash("sha256").update(output).digest("hex"),
    downloadStatus: width && height && width >= 300 && height >= 200 && output.length >= 10 * 1024 ? "success" : "review"
  };
}

async function fetchHtml(url: string) {
  const page = await fetchArticlePage(url, { timeoutMs: 20000, maxHtmlChars: 2_000_000, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36" });
  if (page.httpStatus < 200 || page.httpStatus >= 400 || !page.html) throw new Error(`Không tải được HTML bài thay thế (HTTP ${page.httpStatus}).`);
  return { content: gzipSync(Buffer.from(page.html, "utf8")), httpStatus: page.httpStatus, readableText: readableTextFromHtml(page.html) };
}

async function loadRaw(rawId: string) {
  let result = await supabaseAdmin!.from("raw_articles").select(rawSelectWithDrive).eq("raw_id", rawId).maybeSingle();
  if (result.error && missingDriveColumns(result.error.message)) {
    const fallback = await supabaseAdmin!.from("raw_articles").select(rawSelectFallback).eq("raw_id", rawId).maybeSingle();
    result = fallback.error ? fallback : { ...fallback, data: fallback.data ? { ...fallback.data, drive_upload_status: "PENDING", drive_error: null, drive_uploaded_at: null } : fallback.data };
  }
  return result;
}
async function loadRelated(rawId: string) {
  const [image, log] = await Promise.all([
    supabaseAdmin!.from("image_manifest").select("raw_id, image_url, local_image_path, image_extension, mime_type, image_width, image_height, file_size_bytes, sha256, download_status, is_main_image, is_placeholder, image_note, created_at, updated_at").eq("raw_id", rawId).maybeSingle(),
    supabaseAdmin!.from("crawl_logs").select("raw_id, request_id, requested_url, final_url, request_datetime, http_status, retry_count, content_type, elapsed_ms, error_type, error_message, crawler_version, created_at").eq("raw_id", rawId).maybeSingle()
  ]);
  return { image: image.data ?? null, crawlLog: log.data ?? null, error: image.error ?? log.error };
}
async function downstreamUsage(rawId: string) {
  const [items, processed] = await Promise.all([
    supabaseAdmin!.from("processing_run_raw_items").select("raw_id", { count: "exact", head: true }).eq("raw_id", rawId),
    supabaseAdmin!.from("processed_samples").select("raw_id", { count: "exact", head: true }).eq("raw_id", rawId)
  ]);
  if (items.error) throw items.error;
  if (processed.error) throw processed.error;
  return { processingRunItems: items.count ?? 0, processedSamples: processed.count ?? 0 };
}
async function setDriveStatus(rawId: string, status: "SUCCESS" | "FAILED", message = "") {
  const result = await supabaseAdmin!.from("raw_articles").update({ drive_upload_status: status, drive_error: message || null, drive_uploaded_at: status === "SUCCESS" ? new Date().toISOString() : null }).eq("raw_id", rawId);
  if (result.error && !missingDriveColumns(result.error.message)) throw result.error;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;
  const rawId = new URL(request.url).searchParams.get("rawId") ?? "";
  if (!rawId) return Response.json({ success: false, message: "Thiếu rawId." }, { status: 400 });
  const raw = await loadRaw(rawId);
  if (raw.error) return Response.json({ success: false, message: raw.error.message }, { status: 500 });
  if (!raw.data) return Response.json({ success: false, message: "Không tìm thấy bài đã lưu trong Supabase." }, { status: 404 });
  const related = await loadRelated(rawId);
  if (related.error) return Response.json({ success: false, message: related.error.message }, { status: 500 });
  return Response.json({ success: true, raw: raw.data, image: related.image, crawlLog: related.crawlLog });
}

export async function PATCH(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Payload sửa raw không hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  if (!isGoogleDriveConfigured()) return Response.json({ success: false, message: "Google Drive chưa được cấu hình; không sửa raw để tránh lệch Supabase/Drive." }, { status: 503 });

  const { rawId } = parsed.data;
  let releaseLock: (() => Promise<void>) | null = null;
  try {
    const initial = await loadRaw(rawId);
    if (initial.error) throw initial.error;
    if (!initial.data) return Response.json({ success: false, message: "Không tìm thấy raw cần sửa." }, { status: 404 });
    releaseLock = await acquireCollectionBatchSaveLock(initial.data.crawl_batch_id);
    const current = await loadRaw(rawId);
    if (current.error) throw current.error;
    if (!current.data) return Response.json({ success: false, message: "Raw vừa không còn tồn tại." }, { status: 404 });
    const currentRaw = current.data;
    if (currentRaw.updated_at !== parsed.data.expectedUpdatedAt) return Response.json({ success: false, code: "RAW_EDIT_STALE", message: "Raw vừa được thay đổi ở nơi khác. Hãy mở lại trước khi lưu." }, { status: 409 });

    const profileCode = auth.profile.email?.split("@")[0]?.toUpperCase() ?? "";
    const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
    if (!isManager && textValue(currentRaw.collector_id).toUpperCase() !== profileCode) return Response.json({ success: false, message: "Chỉ người thu thập của raw này mới được sửa." }, { status: 403 });
    const batchResult = await supabaseAdmin!.from("collection_batches").select("crawl_batch_id, source_id, batch_month, project_category, assignee_code, status").eq("crawl_batch_id", currentRaw.crawl_batch_id).maybeSingle();
    if (batchResult.error) throw batchResult.error;
    const batch = batchResult.data;
    if (!batch) return Response.json({ success: false, message: "Không tìm thấy batch gốc của raw." }, { status: 404 });
    if (!writableStatuses.has(normalizeStatus(batch.status))) return Response.json({ success: false, message: "Batch đã gửi sang Xử lý hoặc đã khóa; raw chỉ được xem lại." }, { status: 409 });
    const usage = await downstreamUsage(rawId);
    if (Object.values(usage).some((count) => count > 0)) return Response.json({ success: false, code: "RAW_EDIT_DOWNSTREAM_LOCKED", message: "Raw đã được snapshot/đưa sang Role 2 nên không được thay bài hoặc sửa nội dung gốc.", usage }, { status: 409 });
    const related = await loadRelated(rawId);
    if (related.error) throw related.error;
    if (!related.image || !related.crawlLog) return Response.json({ success: false, message: "Raw thiếu image_manifest hoặc crawl_log nên chưa thể sửa an toàn." }, { status: 409 });

    const rawPayload = pickEditable(parsed.data.raw, editableRawFields, new Set(["http_status"]));
    const articleUrl = normalizeGuideUrl(rawPayload.article_url ?? currentRaw.article_url);
    const canonicalUrl = normalizeGuideUrl(rawPayload.canonical_url ?? articleUrl);
    const articleChanged = articleUrl !== normalizeGuideUrl(currentRaw.article_url) || canonicalUrl !== normalizeGuideUrl(currentRaw.canonical_url);
    if (articleChanged && parsed.data.mode !== "REPLACE_ARTICLE") return Response.json({ success: false, code: "RAW_REPLACEMENT_CONFIRM_REQUIRED", message: "Bạn đang đổi bài báo. Hãy dùng chế độ Thay bài, nhập lý do và tải ảnh mới." }, { status: 409 });
    if (!articleChanged && parsed.data.mode === "REPLACE_ARTICLE") return Response.json({ success: false, message: "URL bài mới chưa khác bài hiện tại." }, { status: 400 });
    if (articleChanged && parsed.data.replacementReason.trim().length < 10) return Response.json({ success: false, message: "Thay bài cần ghi lý do ít nhất 10 ký tự." }, { status: 400 });
    if (articleChanged && !parsed.data.imageUpload) return Response.json({ success: false, message: "Thay bài bắt buộc tải ảnh chính của bài mới." }, { status: 400 });
    if (!hostMatchesSource(articleUrl, currentRaw.source_domain) || !hostMatchesSource(canonicalUrl, currentRaw.source_domain)) return Response.json({ success: false, message: `Bài thay thế phải thuộc đúng nguồn ${currentRaw.source_domain}.` }, { status: 400 });

    const publishIso = rawPayload.publish_datetime_iso ?? rawPayload.publish_datetime_raw ?? currentRaw.publish_datetime_iso;
    if (publicationMonthInVietnam(publishIso) !== batch.batch_month) return Response.json({ success: false, message: `Ngày xuất bản phải thuộc tháng ${batch.batch_month} của batch.` }, { status: 400 });
    if (textValue(rawPayload.project_category ?? currentRaw.project_category) !== batch.project_category) return Response.json({ success: false, message: `Raw này thuộc batch category ${batch.project_category}; Role 1 không được chuyển sang nhóm khác.` }, { status: 400 });
    const duplicate = await supabaseAdmin!.from("raw_articles").select("raw_id").eq("crawl_batch_id", currentRaw.crawl_batch_id).eq("canonical_url", canonicalUrl).neq("raw_id", rawId).maybeSingle();
    if (duplicate.error) throw duplicate.error;
    if (duplicate.data) return Response.json({ success: false, message: `Bài này đã được dùng ở ${duplicate.data.raw_id} trong cùng batch.` }, { status: 409 });

    const now = new Date().toISOString();
    let htmlContent: Buffer | null = null;
    let preparedImage: Awaited<ReturnType<typeof prepareImage>> | null = parsed.data.imageUpload ? await prepareImage(parsed.data.imageUpload) : null;
    if (articleChanged) {
      if (!preparedImage) return Response.json({ success: false, message: "Thay bài bắt buộc có ảnh chính đã xử lý hợp lệ." }, { status: 400 });
      const fetched = await fetchHtml(articleUrl);
      htmlContent = fetched.content;
      const currentNote = textValue(rawPayload.collection_note ?? currentRaw.collection_note);
      Object.assign(rawPayload, {
        article_url: articleUrl, canonical_url: canonicalUrl, body_word_count: estimatedArticleWordCount(null, fetched.readableText),
        crawl_datetime_iso: now, thumbnail_url: cleanString(parsed.data.image.image_url ?? rawPayload.thumbnail_url),
        image_file_name: `${rawId}.${preparedImage.extension}`, html_file_name: currentRaw.html_file_name || `${rawId}.html.gz`,
        http_status: fetched.httpStatus, page_status: normalizePageStatus(rawPayload.page_status ?? "valid"), article_type: normalizeArticleType(rawPayload.article_type ?? currentRaw.article_type),
        collection_note: `${currentNote}${currentNote ? "\n" : ""}RAW_REPLACED=${JSON.stringify({ replacedAt: now, replacedBy: profileCode || auth.profile.id, previousArticleUrl: currentRaw.article_url, reason: parsed.data.replacementReason.trim() })}`,
        updated_at: now
      });
      if (!textValue(rawPayload.headline_raw) || !textValue(rawPayload.lead_raw) || !textValue(rawPayload.body_excerpt_raw) || !textValue(rawPayload.thumbnail_url)) return Response.json({ success: false, message: "Bài thay thế phải có headline, lead, body excerpt và URL ảnh chính." }, { status: 400 });
    } else Object.assign(rawPayload, { updated_at: now });
    if (preparedImage) rawPayload.image_file_name = `${rawId}.${preparedImage.extension}`;
    if (!rawPayload.publish_datetime_raw && rawPayload.publish_datetime_iso) rawPayload.publish_datetime_raw = rawPayload.publish_datetime_iso;
    if (!rawPayload.publish_datetime_iso && rawPayload.publish_datetime_raw) rawPayload.publish_datetime_iso = rawPayload.publish_datetime_raw;

    const driveBasePath = rawDriveBasePath(currentRaw.source_id, batch.batch_month, currentRaw.source_name);
    const imagePayload = pickEditable(parsed.data.image, editableImageFields, new Set(["image_width", "image_height", "file_size_bytes"]), new Set(["is_main_image", "is_placeholder"]));
    const logPayload = pickEditable(parsed.data.crawlLog, editableLogFields, new Set(["http_status", "retry_count", "elapsed_ms"]));
    if (imagePayload.image_url) rawPayload.thumbnail_url = imagePayload.image_url;
    if (preparedImage) {
      Object.assign(imagePayload, { image_url: cleanString(parsed.data.image.image_url ?? rawPayload.thumbnail_url ?? currentRaw.thumbnail_url), local_image_path: `${driveBasePath}/images/${rawPayload.image_file_name}`, image_extension: preparedImage.extension, mime_type: preparedImage.mimeType, image_width: preparedImage.width, image_height: preparedImage.height, file_size_bytes: preparedImage.fileSizeBytes, sha256: preparedImage.sha256, download_status: preparedImage.downloadStatus, is_main_image: 1, is_placeholder: 0, image_note: cleanString(imagePayload.image_note) ?? (articleChanged ? `Ảnh mới khi thay bài ${now}.` : `Ảnh được thay thủ công ${now}.`), updated_at: now });
      rawPayload.thumbnail_url = imagePayload.image_url;
    }
    if (articleChanged && preparedImage) {
      Object.assign(logPayload, { requested_url: articleUrl, final_url: canonicalUrl, request_datetime: now, http_status: rawPayload.http_status, retry_count: 0, content_type: "text/html", error_type: null, error_message: null, crawler_version: cleanString(logPayload.crawler_version) ?? "manual-replacement-v1" });
    }

    const oldRaw = currentRaw as Record<string, unknown>;
    const oldImage = related.image as Record<string, unknown>;
    const oldLog = related.crawlLog as Record<string, unknown>;
    const rollback = async () => {
      await supabaseAdmin!.from("raw_articles").update(Object.fromEntries(Object.keys(rawPayload).map((key) => [key, oldRaw[key]]))).eq("raw_id", rawId);
      if (Object.keys(imagePayload).length) await supabaseAdmin!.from("image_manifest").update(Object.fromEntries(Object.keys(imagePayload).map((key) => [key, oldImage[key]]))).eq("raw_id", rawId);
      const logRollback = Object.fromEntries(Object.keys(logPayload).filter((key) => key !== "request_id" && key !== "raw_id").map((key) => [key, oldLog[key]]));
      if (Object.keys(logRollback).length) await supabaseAdmin!.from("crawl_logs").update(logRollback).eq("raw_id", rawId);
    };

    const rawUpdate = await supabaseAdmin!.from("raw_articles").update(rawPayload).eq("raw_id", rawId).eq("updated_at", parsed.data.expectedUpdatedAt).select("*").maybeSingle();
    if (rawUpdate.error) throw rawUpdate.error;
    if (!rawUpdate.data) return Response.json({ success: false, code: "RAW_EDIT_STALE", message: "Raw vừa được sửa ở nơi khác; hệ thống chưa ghi thay đổi." }, { status: 409 });
    if (Object.keys(imagePayload).length) { const result = await supabaseAdmin!.from("image_manifest").update(imagePayload).eq("raw_id", rawId); if (result.error) { await rollback(); throw result.error; } }
    if (Object.keys(logPayload).length) { const result = await supabaseAdmin!.from("crawl_logs").update(logPayload).eq("raw_id", rawId); if (result.error) { await rollback(); throw result.error; } }

    const nextRaw = { ...oldRaw, ...rawPayload };
    const nextImage = { ...oldImage, ...imagePayload };
    const nextLog = { ...oldLog, ...logPayload };
    try {
      const drive = await withRawDriveManifestLock(() => syncCollectionRawToDrive({
        rawId, sourceId: textValue(currentRaw.source_id), sourceName: textValue(currentRaw.source_name), month: batch.batch_month,
        imageFileName: textValue(nextRaw.image_file_name), previousImageFileName: textValue(oldRaw.image_file_name), htmlFileName: textValue(nextRaw.html_file_name),
        rows: {
          articlesRaw: nextRaw as Record<string, string | number | boolean | null | undefined>,
          imageManifest: nextImage as Record<string, string | number | boolean | null | undefined>,
          crawlLog: nextLog as Record<string, string | number | boolean | null | undefined>
        },
        imageUpload: preparedImage ? { base64: preparedImage.base64, mimeType: preparedImage.mimeType } : null, htmlContent,
        backup: { raw: oldRaw, image: oldImage, crawlLog: oldLog }, changedBy: profileCode || auth.profile.id,
        changeReason: articleChanged ? parsed.data.replacementReason.trim() : preparedImage ? "Thay ảnh raw trước khi handoff" : "Sửa metadata raw trước khi handoff"
      }));
      let driveStatusWarning = "";
      try {
        await setDriveStatus(rawId, "SUCCESS");
      } catch (statusError) {
        driveStatusWarning = statusError instanceof Error ? statusError.message : "Không cập nhật được trạng thái Drive.";
      }
      const refreshed = await loadRaw(rawId);
      const refreshedRelated = await loadRelated(rawId);
      const handoff = await runCollectionHandoffCheck(currentRaw.crawl_batch_id).catch(() => null);
      return Response.json({ success: true, replacement: articleChanged, imageReplacement: Boolean(preparedImage), backupPath: drive.backupPath, driveStatusWarning, handoff, message: articleChanged ? `Đã thay bài cho ${rawId}, giữ nguyên raw_id và đồng bộ Supabase/Drive.` : preparedImage ? `Đã thay ảnh cho ${rawId}, cập nhật image_manifest và đồng bộ Drive.` : `Đã sửa ${rawId} và đồng bộ Supabase/Drive.`, raw: refreshed.data, image: refreshedRelated.image, crawlLog: refreshedRelated.crawlLog });
    } catch (driveError) {
      await rollback();
      return Response.json({ success: false, code: "RAW_DRIVE_SYNC_FAILED", message: "Drive đồng bộ thất bại nên Supabase đã rollback về bản cũ. Không có raw_id nào bị đổi.", detail: driveError instanceof Error ? driveError.message : String(driveError) }, { status: 502 });
    }
  } catch (error) {
    if (error instanceof CollectionSaveBusyError) return Response.json({ success: false, code: "RAW_EDIT_BUSY", message: "Batch đang có thao tác lưu/sửa khác. Hãy chờ vài giây rồi thử lại." }, { status: 409 });
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không sửa được raw." }, { status: 500 });
  } finally { await releaseLock?.(); }
}
