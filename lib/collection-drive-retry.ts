import { createHash } from "crypto";
import { gzipSync } from "zlib";
import sharp from "sharp";
import { fetchArticlePage } from "@/lib/article-page-fetch";
import { withRawDriveManifestLock } from "@/lib/drive-manifest-lock";
import { isGoogleDriveConfigured, uploadCollectionRawToDrive } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { DATASET_SCHEMA } from "@/lib/viclickstance-schema";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function csvValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return String(value);
}

function pickFields(row: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.map((field) => [field, csvValue(row[field])])) as Record<string, string | number | boolean | null>;
}

function decodeHtml(value: string) {
  return value.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
}

function metaImageUrl(html: string) {
  const patterns = [
    /<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+(?:property|name)=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:image["']/i
  ];
  return decodeHtml(patterns.map((pattern) => html.match(pattern)?.[1] ?? "").find(Boolean) ?? "");
}

function absoluteUrl(value: unknown, baseUrl: string) {
  const candidate = text(value);
  if (!candidate) return "";
  try {
    return new URL(candidate, baseUrl).toString();
  } catch {
    return "";
  }
}

async function downloadImage(url: string, referer: string) {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          "Accept-Language": "vi,en-US;q=0.8",
          Referer: referer,
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36"
        }
      });
      if (!response.ok) throw new Error(`Ảnh trả về HTTP ${response.status}.`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error("Ảnh tải về rỗng.");
      return bytes;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Không tải được ảnh bài báo.");
}

async function normalizeImage(bytes: Buffer, fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "jpg";
  let pipeline = sharp(bytes).rotate();
  if (extension === "webp") pipeline = pipeline.webp({ quality: 90 });
  else if (extension === "png") pipeline = pipeline.png();
  else pipeline = pipeline.jpeg({ quality: 92, mozjpeg: true });
  const result = await pipeline.toBuffer({ resolveWithObject: true });
  return {
    bytes: result.data,
    extension: extension === "jpeg" ? "jpg" : extension,
    mimeType: extension === "webp" ? "image/webp" : extension === "png" ? "image/png" : "image/jpeg",
    width: result.info.width,
    height: result.info.height,
    sha256: createHash("sha256").update(result.data).digest("hex")
  };
}

export async function retryCollectionRawDrive(rawId: string) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  if (!isGoogleDriveConfigured()) throw new Error("Google Drive chưa được cấu hình trên server.");

  const { data: raw, error: rawError } = await supabaseAdmin.from("raw_articles").select("*").eq("raw_id", rawId).maybeSingle();
  if (rawError) throw rawError;
  if (!raw) throw new Error("Không tìm thấy raw cần đồng bộ Drive.");
  const [{ data: image, error: imageError }, { data: crawlLog, error: logError }, { data: batch, error: batchError }] = await Promise.all([
    supabaseAdmin.from("image_manifest").select("*").eq("raw_id", rawId).maybeSingle(),
    supabaseAdmin.from("crawl_logs").select("*").eq("raw_id", rawId).maybeSingle(),
    supabaseAdmin.from("collection_batches").select("crawl_batch_id,batch_month,assignee_code,status").eq("crawl_batch_id", raw.crawl_batch_id).maybeSingle()
  ]);
  if (imageError) throw imageError;
  if (logError) throw logError;
  if (batchError) throw batchError;
  if (!image || !crawlLog || !batch) throw new Error("Raw chưa đủ image_manifest, crawl_log hoặc collection batch để retry.");

  const articleUrl = text(raw.article_url);
  const page = await fetchArticlePage(articleUrl, {
    timeoutMs: 20_000,
    maxAttempts: 3,
    maxHtmlChars: 2_000_000,
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36"
  });
  const storedImageUrl = [image.image_url, raw.thumbnail_url].map((value) => text(value)).find((value) => /^https?:\/\//i.test(value)) ?? "";
  const resolvedImageUrl = absoluteUrl(storedImageUrl || metaImageUrl(page.html), page.finalUrl || articleUrl);
  if (!resolvedImageUrl) throw new Error("Không tìm thấy URL ảnh đầy đủ trong bài báo để phục hồi Drive.");
  const normalizedImage = await normalizeImage(await downloadImage(resolvedImageUrl, page.finalUrl || articleUrl), text(raw.image_file_name));
  const now = new Date().toISOString();
  const nextRaw = { ...raw, thumbnail_url: resolvedImageUrl } as Record<string, unknown>;
  const nextImage = {
    ...image,
    image_url: resolvedImageUrl,
    image_extension: normalizedImage.extension,
    mime_type: normalizedImage.mimeType,
    image_width: normalizedImage.width,
    image_height: normalizedImage.height,
    file_size_bytes: normalizedImage.bytes.length,
    sha256: normalizedImage.sha256,
    download_status: "success",
    image_note: `${text(image.image_note)}${text(image.image_note) ? " " : ""}Drive retry ${now}.`,
    updated_at: now
  } as Record<string, unknown>;

  const drive = await withRawDriveManifestLock(() => uploadCollectionRawToDrive({
    rawId,
    sourceId: text(raw.source_id),
    sourceName: text(raw.source_name),
    month: text(batch.batch_month),
    imageFileName: text(raw.image_file_name),
    htmlFileName: text(raw.html_file_name),
    rows: {
      articlesRaw: pickFields(nextRaw, DATASET_SCHEMA.articlesRaw),
      imageManifest: pickFields(nextImage, DATASET_SCHEMA.imageManifest),
      crawlLog: pickFields(crawlLog as Record<string, unknown>, DATASET_SCHEMA.crawlLog)
    },
    imageUpload: { base64: normalizedImage.bytes.toString("base64"), mimeType: normalizedImage.mimeType },
    htmlContent: gzipSync(Buffer.from(page.html, "utf8"))
  }));

  const [{ error: rawUpdateError }, { error: imageUpdateError }] = await Promise.all([
    supabaseAdmin.from("raw_articles").update({ thumbnail_url: resolvedImageUrl, drive_upload_status: "SUCCESS", drive_error: null, drive_uploaded_at: now }).eq("raw_id", rawId),
    supabaseAdmin.from("image_manifest").update({
      image_url: resolvedImageUrl,
      image_extension: normalizedImage.extension,
      mime_type: normalizedImage.mimeType,
      image_width: normalizedImage.width,
      image_height: normalizedImage.height,
      file_size_bytes: normalizedImage.bytes.length,
      sha256: normalizedImage.sha256,
      download_status: "success",
      image_note: nextImage.image_note,
      updated_at: now
    }).eq("raw_id", rawId)
  ]);
  if (rawUpdateError || imageUpdateError) throw new Error(rawUpdateError?.message || imageUpdateError?.message || "Không cập nhật được trạng thái retry Drive.");
  return { rawId, imageUrl: resolvedImageUrl, basePath: drive.basePath, fileCount: drive.files.length, retryCount: page.retryCount };
}
