import { createHash } from "crypto";
import { gzipSync } from "zlib";
import { after } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { fetchArticlePage } from "@/lib/article-page-fetch";
import { isAppRole } from "@/lib/auth-roles";
import { isActiveUserSession, sessionReplacedResponse } from "@/lib/auth-session";
import { acquireCollectionBatchSaveLock, CollectionSaveBusyError } from "@/lib/collection-save-lock";
import { normalizeGuideUrl, publicationMonthInVietnam, rawIdIdentity } from "@/lib/collection-guide-validation";
import { maintenanceResponseForRole } from "@/lib/maintenance";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { withRawDriveManifestLock } from "@/lib/drive-manifest-lock";
import { isGoogleDriveConfigured, rawDriveBasePath, uploadCollectionRawToDrive } from "@/lib/google-drive";
import { elapsedMs, enqueueRetryJob, errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";
import { processRetryJobs } from "@/lib/retry-jobs";
import { officialSourceById, sourceCategoryAllowed, sourceMatchesGuide } from "@/lib/viclickstance-schema";


const collectionSaveRoles = new Set(["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
const lockedCollectionStatuses = new Set(["READY_FOR_PROCESSING", "PARTIAL_PROCESSING", "PROCESSING", "PROCESSED", "READY_FOR_ANNOTATION"]);

function normalizeCollectionStatus(status: unknown) {
  return String(status ?? "OPEN").trim().toUpperCase().replace(/\s+/g, "_");
}

function isCollectionLocked(status: unknown) {
  return lockedCollectionStatuses.has(normalizeCollectionStatus(status));
}

function getBearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? "";
}

async function requireCollectionSaveRole(request: Request) {
  if (!supabaseAdmin) {
    return { response: Response.json({ success: false, message: "Thiếu SUPABASE_SERVICE_ROLE_KEY trên server." }, { status: 500 }) };
  }

  const token = getBearerToken(request);
  if (!token) {
    return { response: Response.json({ success: false, message: "Bạn cần đăng nhập trước khi lưu raw sample." }, { status: 401 }) };
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    return { response: Response.json({ success: false, message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await supabaseAdmin!
    .from("profiles")
    .select("id, role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    return { response: Response.json({ success: false, message: profileError.message }, { status: 500 }) };
  }

  if (!profile || !profile.is_active || !isAppRole(profile.role) || !collectionSaveRoles.has(profile.role)) {
    return { response: Response.json({ success: false, message: "Tài khoản chưa có quyền lưu dữ liệu thu thập." }, { status: 403 }) };
  }

  if (!isActiveUserSession(token, userData.user, profile.role)) {
    return { response: sessionReplacedResponse() };
  }

  const maintenanceResponse = await maintenanceResponseForRole(request, profile.role);
  if (maintenanceResponse) return { response: maintenanceResponse };

  return {
    userId: userData.user.id,
    role: profile.role,
    memberCode: userData.user.email?.split("@")[0]?.trim().toUpperCase() ?? ""
  };
}

function missingColumnName(message: string) {
  return message.match(/Could not find the '([^']+)' column/)?.[1] ?? null;
}

async function insertRawArticle(payload: Record<string, unknown>) {
  const workingPayload = { ...payload };
  const removedColumns: string[] = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { data, error } = await supabaseAdmin!
      .from("raw_articles")
      .insert(workingPayload)
      .select("raw_id")
      .single();
    if (!error) return { rawId: data.raw_id as string, removedColumns };
    const column = missingColumnName(error.message);
    if (!column || !(column in workingPayload)) throw error;
    delete workingPayload[column];
    removedColumns.push(column);
  }
  throw new Error("raw_articles schema cache is missing too many columns.");
}

async function updateRawDriveStatus(rawId: string, status: "SUCCESS" | "FAILED" | "SKIPPED", errorMessage = "") {
  const payload: Record<string, unknown> = {
    drive_upload_status: status,
    drive_error: errorMessage || null,
    drive_uploaded_at: status === "SUCCESS" ? new Date().toISOString() : null
  };
  const { error } = await supabaseAdmin!
    .from("raw_articles")
    .update(payload)
    .eq("raw_id", rawId);
  if (!error) return "";
  const column = missingColumnName(error.message);
  return column && column in payload ? `Drive status ch\u01b0a c\u00f3 c\u1ed9t ${column} trong Supabase.` : error.message;
}

const recordSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()]));

const saveCollectionSchema = z.object({
  selectedBatch: z.object({
    id: z.string().min(1),
    sourceId: z.string().min(1),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    category: z.string().min(1),
    target: z.number().int().positive(),
    nextSequence: z.number().int().positive(),
    assignee: z.string().min(1)
  }),
  nextSequence: z.number().int().positive(),
  rows: z.object({
    articlesRaw: recordSchema,
    imageManifest: recordSchema,
    crawlLog: recordSchema
  }),
  imageUpload: z.object({
    base64: z.string().min(1),
    mimeType: z.string().min(1),
    originalName: z.string().optional()
  }).optional().nullable()
});

type UploadedImage = NonNullable<z.infer<typeof saveCollectionSchema>["imageUpload"]>;

async function prepareUploadedImage(imageUpload: UploadedImage, requestedExtension: string) {
  const inputBytes = Buffer.from(imageUpload.base64, "base64");
  if (!inputBytes.length) throw new Error("File ảnh upload bị rỗng.");

  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    metadata = await sharp(inputBytes).metadata();
  } catch {
    throw new Error("Không đọc được file ảnh upload. Hãy tải lại ảnh gốc hợp lệ.");
  }

  const originalExtension = stringValue(imageUpload.originalName).split(".").pop()?.toLowerCase() ?? "";
  const detectedFormat = String(metadata.format ?? "").toLowerCase();
  const isAvif = detectedFormat === "avif"
    || originalExtension === "avif"
    || imageUpload.mimeType.toLowerCase() === "image/avif"
    || requestedExtension === "avif";

  let outputBytes = inputBytes;
  let extension = detectedFormat === "jpeg" ? "jpg" : detectedFormat;
  let mimeType = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
  let width = metadata.width ?? null;
  let height = metadata.height ?? null;

  if (isAvif) {
    const converted = await sharp(inputBytes)
      .rotate()
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    outputBytes = converted.data;
    extension = "jpg";
    mimeType = "image/jpeg";
    width = converted.info.width;
    height = converted.info.height;
  }

  if (!["jpg", "png", "webp"].includes(extension)) {
    throw new Error("Ảnh phải là JPG, PNG, WebP hoặc AVIF. AVIF sẽ được hệ thống chuyển sang JPEG.");
  }

  const downloadStatus = width && height && width >= 300 && height >= 200 && outputBytes.length >= 10 * 1024 ? "success" : "review";

  return {
    base64: outputBytes.toString("base64"),
    mimeType,
    extension,
    width,
    height,
    fileSizeBytes: outputBytes.length,
    sha256: createHash("sha256").update(outputBytes).digest("hex"),
    convertedFromAvif: isAvif,
    downloadStatus
  };
}

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const startedAt = performance.now();
  const auth = await requireCollectionSaveRole(request);
  if ("response" in auth) return auth.response;

  const parsed = saveCollectionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Payload lưu raw không hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const { selectedBatch, nextSequence, rows, imageUpload } = parsed.data;
  const article = rows.articlesRaw;
  const image = rows.imageManifest;
  const log = rows.crawlLog;
  const rawId = stringValue(article.raw_id);

  if (!rawId) {
    return Response.json({ success: false, message: "Thiếu raw_id." }, { status: 400 });
  }

  let releaseBatchSaveLock: (() => Promise<void>) | null = null;
  try {
    releaseBatchSaveLock = await acquireCollectionBatchSaveLock(selectedBatch.id);
  } catch (error) {
    if (error instanceof CollectionSaveBusyError) {
      return Response.json({ success: false, code: "COLLECTION_SAVE_BUSY", message: error.message }, { status: 409 });
    }
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không khóa được batch trước khi lưu." }, { status: 500 });
  }

  let insertedRawId: string | null = null;
  let slotCommitted = false;

  try {
    const { data: existingBatch, error: existingBatchError } = await supabaseAdmin!
      .from("collection_batches")
      .select("crawl_batch_id, source_id, batch_month, project_category, target_count, next_sequence, assignee_code, status, range_start, range_end")
      .eq("crawl_batch_id", selectedBatch.id)
      .maybeSingle();
    if (existingBatchError) throw existingBatchError;
    if (!existingBatch) {
      return Response.json({ success: false, code: "BATCH_NOT_FOUND", message: "Batch không còn tồn tại. Hãy tải lại danh sách batch." }, { status: 404 });
    }
    const normalizedBatchStatus = normalizeCollectionStatus(existingBatch.status);
    if (isCollectionLocked(normalizedBatchStatus)) {
      return Response.json({ success: false, message: "Batch này đã gửi sang Xử lý, không thể lưu thêm raw." }, { status: 409 });
    }
    if (normalizedBatchStatus !== "OPEN" && normalizedBatchStatus !== "IN_PROGRESS" && normalizedBatchStatus !== "NEED_MORE") {
      return Response.json({ success: false, code: "BATCH_NOT_WRITABLE", message: `Batch đang ở trạng thái ${existingBatch.status}, không thể lưu thêm raw.` }, { status: 409 });
    }
    if (!Number.isInteger(existingBatch.range_start) || !Number.isInteger(existingBatch.range_end)) {
      return Response.json({ success: false, code: "BATCH_RANGE_MISSING", message: "Batch chưa có dải raw_id hợp lệ. Hãy báo PM kiểm tra cấu hình batch." }, { status: 409 });
    }
    if (existingBatch.range_end - existingBatch.range_start + 1 !== existingBatch.target_count) {
      return Response.json({ success: false, code: "BATCH_RANGE_INVALID", message: "Số slot và target của batch không khớp. Hệ thống đã chặn lưu để tránh sai raw_id." }, { status: 409 });
    }
    if (existingBatch.source_id !== selectedBatch.sourceId || existingBatch.batch_month !== selectedBatch.month || existingBatch.project_category !== selectedBatch.category || existingBatch.target_count !== selectedBatch.target || existingBatch.assignee_code !== selectedBatch.assignee) {
      return Response.json({ success: false, code: "BATCH_CONFIG_MISMATCH", message: "Thông tin source/tháng/category/target/người làm không khớp batch đã giao. Hãy tải lại batch trước khi lưu." }, { status: 409 });
    }
    if (auth.role === "COLLECTION_MEMBER" && auth.memberCode !== existingBatch.assignee_code.toUpperCase()) {
      return Response.json({ success: false, code: "BATCH_ASSIGNEE_MISMATCH", message: `Batch này được giao cho ${existingBatch.assignee_code}, tài khoản hiện tại không được lưu vào batch này.` }, { status: 403 });
    }

    const serverSequence = existingBatch.next_sequence;
    if (!Number.isInteger(serverSequence) || serverSequence < existingBatch.range_start) {
      return Response.json({ success: false, code: "BATCH_SEQUENCE_INVALID", message: "next_sequence của batch không hợp lệ. Hệ thống đã chặn lưu để bảo vệ raw_id." }, { status: 409 });
    }
    if (serverSequence > existingBatch.range_end) {
      return Response.json({ success: false, code: "BATCH_FULL", message: "Batch đã đủ slot, không thể lưu thêm raw." }, { status: 409 });
    }
    if (nextSequence !== serverSequence) {
      return Response.json({ success: false, code: "COLLECTION_SLOT_STALE", nextSequence: serverSequence, message: `Slot đang mở đã cũ. Slot hợp lệ hiện tại là ${serverSequence}; hãy tải lại batch rồi mở đúng slot.` }, { status: 409 });
    }

    const { count: savedRawCount, error: savedRawCountError } = await supabaseAdmin!
      .from("raw_articles")
      .select("raw_id", { count: "exact", head: true })
      .eq("crawl_batch_id", existingBatch.crawl_batch_id);
    if (savedRawCountError) throw savedRawCountError;
    if ((savedRawCount ?? 0) >= existingBatch.target_count) {
      return Response.json({ success: false, code: "BATCH_FULL", message: "Batch đã đủ số raw theo target, không thể lưu thêm." }, { status: 409 });
    }

    const expectedRawId = `VCS_${existingBatch.source_id}_${existingBatch.batch_month.replace("-", "")}_${String(serverSequence).padStart(5, "0")}`;
    if (rawId !== expectedRawId) {
      return Response.json({ success: false, code: "RAW_ID_SLOT_MISMATCH", expectedRawId, nextSequence: serverSequence, message: `raw_id phải là ${expectedRawId} theo slot hiện tại của batch.` }, { status: 409 });
    }

    const { data: configuredSource, error: configuredSourceError } = await supabaseAdmin!
      .from("official_sources")
      .select("source_id, source_name, source_domain, is_active")
      .eq("source_id", selectedBatch.sourceId)
      .maybeSingle();
    if (configuredSourceError) throw configuredSourceError;
    const expectedSource = officialSourceById(selectedBatch.sourceId);
    if (!configuredSource) {
      return Response.json({ success: false, code: "SOURCE_NOT_CONFIGURED", message: "Nguồn chưa được cấu hình trong danh mục chính thức." }, { status: 409 });
    }
    if (configuredSource.is_active === false) {
      return Response.json({ success: false, code: "SOURCE_SUSPENDED", message: "Nguồn đang tạm dừng theo quyết định PM. Dữ liệu cũ vẫn được giữ nguyên." }, { status: 409 });
    }
    if (!sourceMatchesGuide(selectedBatch.sourceId, configuredSource.source_domain)) {
      return Response.json({
        success: false,
        code: "SOURCE_GUIDE_MISMATCH",
        message: expectedSource
          ? `Batch tạm khóa vì ${selectedBatch.sourceId} trên Supabase đang là ${configuredSource?.source_name ?? "không xác định"}, trong guide phải là ${expectedSource.name}. Chờ quản lý hoàn tất migration nguồn.`
          : "Batch tạm khóa vì source_id không thuộc danh mục guide."
      }, { status: 409 });
    }
    if (!sourceCategoryAllowed(selectedBatch.sourceId, selectedBatch.category)) {
      return Response.json({ success: false, code: "SOURCE_CATEGORY_NOT_ALLOWED", message: "Category này không nằm trong ma trận nguồn-category đã duyệt theo guide." }, { status: 409 });
    }

    const sourceId = stringValue(article.source_id);
    const sourceName = configuredSource.source_name;
    const sourceDomain = configuredSource.source_domain;
    const projectCategory = stringValue(article.project_category);
    const crawlBatchId = stringValue(article.crawl_batch_id);
    const publishDatetime = stringValue(article.publish_datetime_iso) || stringValue(article.publish_datetime_raw);
    const publishMonth = publicationMonthInVietnam(publishDatetime);
    const rawIdentity = rawIdIdentity(rawId);
    const canonicalUrl = normalizeGuideUrl(article.canonical_url || article.article_url);

    if (!rawIdentity) {
      return Response.json({ success: false, code: "RAW_ID_FORMAT_INVALID", message: "raw_id không đúng dạng VCS_SRCxx_YYYYMM_00000." }, { status: 409 });
    }
    if (sourceId !== selectedBatch.sourceId || rawIdentity.sourceId !== selectedBatch.sourceId) {
      return Response.json({ success: false, code: "RAW_ID_SOURCE_MISMATCH", message: `Source của raw_id và dữ liệu phải là ${selectedBatch.sourceId}.` }, { status: 409 });
    }
    if (!sourceMatchesGuide(sourceId, stringValue(article.source_domain))) {
      return Response.json({ success: false, code: "ARTICLE_SOURCE_DOMAIN_MISMATCH", message: `Domain bài báo không khớp ${selectedBatch.sourceId} theo guide.` }, { status: 409 });
    }
    if (projectCategory !== selectedBatch.category) {
      return Response.json({ success: false, code: "PROJECT_CATEGORY_MISMATCH", message: `project_category phải là ${selectedBatch.category} theo batch được giao.` }, { status: 409 });
    }
    if (crawlBatchId !== selectedBatch.id) {
      return Response.json({ success: false, code: "CRAWL_BATCH_MISMATCH", message: "crawl_batch_id không khớp batch đang làm." }, { status: 409 });
    }
    if (rawIdentity.month !== selectedBatch.month) {
      return Response.json({ success: false, code: "RAW_ID_MONTH_MISMATCH", message: `raw_id đang mang tháng ${rawIdentity.month}, batch yêu cầu ${selectedBatch.month}.` }, { status: 409 });
    }
    if (Number(rawIdentity.sequence) !== serverSequence) {
      return Response.json({ success: false, code: "RAW_ID_SEQUENCE_MISMATCH", expectedRawId, nextSequence: serverSequence, message: `Số thứ tự raw_id phải là ${serverSequence} theo slot hiện tại.` }, { status: 409 });
    }
    if (stringValue(article.collector_id).toUpperCase() !== existingBatch.assignee_code.toUpperCase()) {
      return Response.json({ success: false, code: "COLLECTOR_ID_MISMATCH", message: `collector_id phải giữ nguyên là ${existingBatch.assignee_code} theo batch được giao.` }, { status: 409 });
    }
    if (!publishMonth) {
      return Response.json({ success: false, code: "PUBLISH_DATETIME_INVALID", message: "Ngày xuất bản không hợp lệ, chưa thể xác định tháng bài báo." }, { status: 409 });
    }
    if (publishMonth !== selectedBatch.month) {
      return Response.json({ success: false, code: "PUBLISH_MONTH_MISMATCH", message: `Bài được xuất bản tháng ${publishMonth}, nhưng batch đang làm là ${selectedBatch.month}. Hãy chọn bài đúng tháng hoặc kiểm tra lại ngày xuất bản.` }, { status: 409 });
    }
    if (!canonicalUrl) {
      return Response.json({ success: false, code: "CANONICAL_URL_MISSING", message: "Thiếu canonical URL của bài báo." }, { status: 409 });
    }

    const { data: sourceRawRows, error: sourceRawError } = await supabaseAdmin!
      .from("raw_articles")
      .select("raw_id, canonical_url, article_url")
      .eq("source_id", sourceId);
    if (sourceRawError) throw sourceRawError;
    const canonicalKey = canonicalUrl.toLowerCase();
    const duplicateRaw = (sourceRawRows ?? []).find((row) => normalizeGuideUrl(row.canonical_url || row.article_url).toLowerCase() === canonicalKey);
    if (duplicateRaw) {
      return Response.json({ success: false, code: "DUPLICATE_CANONICAL_URL", message: `URL này đã được lưu ở ${duplicateRaw.raw_id}. Không tạo raw trùng.` }, { status: 409 });
    }
    const month = selectedBatch.month;
    const requestedImageExtension = stringValue(image.image_extension || stringValue(article.image_file_name).split(".").pop() || imageUpload?.mimeType?.split("/").pop()).replace(/^\./, "").toLowerCase();
    const preparedImageUpload = imageUpload ? await prepareUploadedImage(imageUpload, requestedImageExtension) : null;
    const canonicalImageExtension = preparedImageUpload?.extension ?? normalizeImageExtension(requestedImageExtension);
    const canonicalImageFileName = `${rawId}.${canonicalImageExtension}`;
    const canonicalHtmlFileName = `${rawId}.html.gz`;
    const driveBasePath = rawDriveBasePath(sourceId, month, sourceName);
    const conversionNote = preparedImageUpload?.convertedFromAvif ? "AVIF đã được hệ thống chuyển sang JPEG; metadata và SHA-256 được tính lại từ file sau chuyển đổi." : "";
    const outputQualityNote = preparedImageUpload?.downloadStatus === "review" ? "Ảnh sau chuẩn hóa chưa đạt ngưỡng 300x200 px hoặc 10 KB; giữ trạng thái review để Role 2 kiểm tra." : "";
    const imageNote = [nullableString(image.image_note), conversionNote, outputQualityNote].filter(Boolean).join(" ");
    const rawArticlePayload = {
      raw_id: rawId,
      source_id: sourceId,
      source_name: sourceName,
      source_domain: sourceDomain,
      article_url: stringValue(article.article_url),
      canonical_url: canonicalUrl,
      headline_raw: stringValue(article.headline_raw),
      lead_raw: stringValue(article.lead_raw),
      body_excerpt_raw: stringValue(article.body_excerpt_raw),
      body_word_count: intValue(article.body_word_count),
      category_raw: stringValue(article.category_raw),
      subcategory_raw: nullableString(article.subcategory_raw),
      project_category: projectCategory,
      publish_datetime_raw: stringValue(article.publish_datetime_raw) || publishDatetime,
      publish_datetime_iso: publishDatetime,
      updated_datetime_iso: nullableString(article.updated_datetime_iso),
      timezone: stringValue(article.timezone) || "Asia/Ho_Chi_Minh",
      crawl_datetime_iso: stringValue(article.crawl_datetime_iso),
      author_raw: nullableString(article.author_raw),
      article_type: normalizeArticleType(article.article_type),
      language: stringValue(article.language) || "vi",
      thumbnail_url: stringValue(article.thumbnail_url),
      image_file_name: canonicalImageFileName,
      image_alt: nullableString(article.image_alt),
      image_caption: nullableString(article.image_caption),
      image_credit: nullableString(article.image_credit),
      html_file_name: canonicalHtmlFileName,
      http_status: intValue(article.http_status),
      page_status: normalizePageStatus(article.page_status),
      paywall_flag: intFlagValue(article.paywall_flag),
      sponsored_flag: intFlagValue(article.sponsored_flag),
      collector_id: stringValue(article.collector_id),
      crawl_batch_id: crawlBatchId,
      collection_note: nullableString(article.collection_note),
      drive_html_path: `${driveBasePath}/html/${canonicalHtmlFileName}`,
      drive_metadata_path: `${driveBasePath}/metadata/articles_raw_${sourceId}_${month}.csv`,
      created_by: auth.userId
    };

    const rawInsert = await insertRawArticle(rawArticlePayload);
    insertedRawId = rawInsert.rawId;

    const imagePayload = {
      raw_id: rawId,
      image_url: stringValue(image.image_url),
      local_image_path: `${driveBasePath}/images/${canonicalImageFileName}`,
      image_extension: canonicalImageExtension,
      mime_type: preparedImageUpload?.mimeType ?? nullableString(image.mime_type),
      image_width: preparedImageUpload?.width ?? intValue(image.image_width),
      image_height: preparedImageUpload?.height ?? intValue(image.image_height),
      file_size_bytes: preparedImageUpload?.fileSizeBytes ?? intValue(image.file_size_bytes),
      sha256: preparedImageUpload?.sha256 ?? nullableString(image.sha256),
      download_status: preparedImageUpload?.downloadStatus ?? stringValue(image.download_status),
      is_main_image: intFlagValue(image.is_main_image, 1),
      is_placeholder: intFlagValue(image.is_placeholder, 0),
      image_note: imageNote || null
    };

    const { error: imageError } = await supabaseAdmin!.from("image_manifest").insert(imagePayload);
    if (imageError) throw imageError;

    const logPayload = {
      request_id: stringValue(log.request_id),
      raw_id: rawId,
      requested_url: stringValue(log.requested_url),
      final_url: nullableString(log.final_url),
      request_datetime: stringValue(log.request_datetime),
      http_status: intValue(log.http_status),
      retry_count: intValue(log.retry_count) ?? 0,
      content_type: nullableString(log.content_type),
      elapsed_ms: intValue(log.elapsed_ms),
      error_type: nullableString(log.error_type),
      error_message: nullableString(log.error_message),
      crawler_version: stringValue(log.crawler_version)
    };

    const { error: logError } = await supabaseAdmin!.from("crawl_logs").insert(logPayload);
    if (logError) throw logError;

    const nextBatchSequence = serverSequence + 1;
    const { data: updatedBatch, error: updateBatchError } = await supabaseAdmin!
      .from("collection_batches")
      .update({ next_sequence: nextBatchSequence })
      .eq("crawl_batch_id", selectedBatch.id)
      .eq("next_sequence", serverSequence)
      .select("crawl_batch_id, next_sequence")
      .maybeSingle();
    if (updateBatchError) throw updateBatchError;
    if (!updatedBatch || updatedBatch.next_sequence !== nextBatchSequence) {
      throw new Error("Không chốt được slot raw_id vì batch vừa thay đổi. Dữ liệu chưa được lưu; hãy tải lại và thử lại.");
    }
    slotCommitted = true;
    await releaseBatchSaveLock();
    releaseBatchSaveLock = null;

    let driveResult: Awaited<ReturnType<typeof uploadCollectionRawToDrive>> | null = null;
    let driveWarning = "";
    let driveStatus: "SUCCESS" | "FAILED" | "SKIPPED" = "SKIPPED";
    if (isGoogleDriveConfigured()) {
      try {
        const htmlContent = await fetchArticleHtmlGzip(stringValue(article.article_url));
        if (!htmlContent?.length) {
          throw new Error("Không tải được HTML gốc để lưu lên Drive.");
        }
        const normalizedRows = {
          articlesRaw: { ...rows.articlesRaw, image_file_name: canonicalImageFileName, html_file_name: canonicalHtmlFileName },
          imageManifest: {
            ...rows.imageManifest,
            local_image_path: `${driveBasePath}/images/${canonicalImageFileName}`,
            image_extension: canonicalImageExtension,
            mime_type: preparedImageUpload?.mimeType ?? rows.imageManifest.mime_type,
            image_width: preparedImageUpload?.width ?? rows.imageManifest.image_width,
            image_height: preparedImageUpload?.height ?? rows.imageManifest.image_height,
            file_size_bytes: preparedImageUpload?.fileSizeBytes ?? rows.imageManifest.file_size_bytes,
            sha256: preparedImageUpload?.sha256 ?? rows.imageManifest.sha256,
            download_status: preparedImageUpload?.downloadStatus ?? rows.imageManifest.download_status,
            image_note: imageNote || rows.imageManifest.image_note
          },
          crawlLog: rows.crawlLog
        };
        driveResult = await withRawDriveManifestLock(() => uploadCollectionRawToDrive({
          rawId,
          sourceId,
          sourceName,
          month,
          imageFileName: canonicalImageFileName,
          htmlFileName: canonicalHtmlFileName,
          rows: normalizedRows,
          imageUpload: preparedImageUpload ? { base64: preparedImageUpload.base64, mimeType: preparedImageUpload.mimeType } : null,
          htmlContent
        }));
        driveStatus = "SUCCESS";
      } catch (error) {
        driveStatus = "FAILED";
        driveWarning = error instanceof Error ? error.message : "Kh\u00f4ng upload \u0111\u01b0\u1ee3c raw l\u00ean Google Drive.";
      }
    } else {
      driveStatus = "SKIPPED";
      driveWarning = "Google Drive ch\u01b0a \u0111\u01b0\u1ee3c c\u1ea5u h\u00ecnh tr\u00ean server.";
    }

    const driveStatusWarning = await updateRawDriveStatus(rawId, driveStatus, driveWarning);
    if (driveStatusWarning) driveWarning = driveWarning ? `${driveWarning} ${driveStatusWarning}` : driveStatusWarning;

    if (driveStatus !== "SUCCESS") {
      const retryJob = await enqueueRetryJob({ jobType: "COLLECTION_RAW_DRIVE", entityId: rawId, payload: { rawId, batchId: selectedBatch.id }, error: driveWarning });
      if (!retryJob) {
        driveWarning = `${driveWarning} Hàng retry chưa tạo được; hãy báo PM kèm mã lỗi.`.trim();
        await logOperationalEvent({ requestId: `${requestId}:queue`, severity: "ERROR", area: "DRIVE", action: "COLLECTION_SYNC_QUEUE", status: "FAILED", message: "Không tạo được hàng chờ đồng bộ Drive cho raw.", rawId, batchId: selectedBatch.id });
      } else {
        after(async () => {
          try {
            await processRetryJobs(2);
          } catch (retryError) {
            await logOperationalEvent({ requestId: `${requestId}:drive`, severity: "WARNING", area: "DRIVE", action: "COLLECTION_SYNC_DISPATCH", status: "RETRY_QUEUED", message: errorMessage(retryError, "Chưa chạy được worker đồng bộ Drive."), rawId, batchId: selectedBatch.id });
          }
        });
      }
    }
    await logOperationalEvent({
      requestId,
      severity: driveStatus === "SUCCESS" ? "INFO" : "WARNING",
      area: "COLLECTION",
      action: "SAVE_RAW",
      status: driveStatus === "SUCCESS" ? "SUCCESS" : "DRIVE_PENDING",
      message: driveStatus === "SUCCESS" ? `Đã lưu ${rawId} vào Supabase và Drive.` : `Đã lưu ${rawId} vào Supabase; Drive chờ retry: ${driveWarning}`,
      profile: { id: auth.userId, role: auth.role, full_name: auth.memberCode },
      memberCode: auth.memberCode,
      batchId: selectedBatch.id,
      rawId,
      durationMs: elapsedMs(startedAt),
      details: { driveStatus, imageConversion: preparedImageUpload?.convertedFromAvif ? "AVIF_TO_JPEG" : null }
    });

    return responseWithRequestId({
      success: true,
      rawId,
      nextSequence: nextBatchSequence,
      imageFileName: canonicalImageFileName,
      imageConversion: preparedImageUpload?.convertedFromAvif ? "AVIF_TO_JPEG" : null,
      imageDownloadStatus: preparedImageUpload?.downloadStatus ?? stringValue(image.download_status),
      drive: driveResult ? {
        basePath: driveResult.basePath,
        metadataFolderUrl: driveResult.metadataFolder.webViewLink,
        htmlFolderUrl: driveResult.htmlFolder.webViewLink,
        imagesFolderUrl: driveResult.imagesFolder.webViewLink,
        fileCount: driveResult.files.length,
        files: driveResult.files.map((file) => ({ name: file.name, url: file.webViewLink }))
      } : null,
      driveWarning,
      driveStatus,
      message: driveWarning
        ? `Đã ghi ${rawId} vào Supabase.${conversionNote ? ` ${conversionNote}` : ""} Drive: ${driveWarning}`
        : `Đã ghi ${rawId} vào Supabase và Google Drive.${conversionNote ? ` ${conversionNote}` : ""}`
    }, requestId);
  } catch (error) {
    if (insertedRawId && !slotCommitted) {
      await supabaseAdmin!.from("crawl_logs").delete().eq("raw_id", insertedRawId);
      await supabaseAdmin!.from("image_manifest").delete().eq("raw_id", insertedRawId);
      await supabaseAdmin!.from("raw_articles").delete().eq("raw_id", insertedRawId);
    }

    const message = errorMessage(error, "Không lưu được raw sample vào Supabase.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "COLLECTION", action: "SAVE_RAW", status: "FAILED", message, profile: { id: auth.userId, role: auth.role, full_name: auth.memberCode }, memberCode: auth.memberCode, batchId: selectedBatch.id, rawId: rawId || null, durationMs: elapsedMs(startedAt), details: { slotCommitted } });
    return responseWithRequestId({
      success: false,
      code: "COLLECTION_SAVE_FAILED",
      message
    }, requestId, { status: 500 });
  } finally {
    await releaseBatchSaveLock?.();
  }
}

function normalizeImageExtension(value: unknown) {
  const extension = stringValue(value).replace(/^\./, "").toLowerCase();
  if (extension === "jpeg") return "jpg";
  return ["jpg", "png", "webp"].includes(extension) ? extension : "jpg";
}
function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

function nullableString(value: unknown) {
  const text = stringValue(value);
  return text ? text : null;
}

function intValue(value: unknown) {
  const text = stringValue(value);
  if (!text) return null;
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function intFlagValue(value: unknown, fallback = 0) {
  const text = stringValue(value).toLowerCase();
  if (["true", "1", "yes", "có"].includes(text)) return 1;
  if (["false", "0", "no", "không"].includes(text)) return 0;
  return fallback;
}

function normalizeArticleType(value: unknown) {
  const text = stringValue(value).toLowerCase();
  if (["analysis", "interview", "opinion", "other"].includes(text)) return text;
  return "News";
}

function normalizePageStatus(value: unknown) {
  const text = stringValue(value).toLowerCase();
  if (["valid", "rejected", "error", "review"].includes(text)) return text;
  if (["active", "ok", "success"].includes(text)) return "valid";
  return "review";
}

async function fetchArticleHtmlGzip(url: string) {
  if (!url) return null;
  try {
    const page = await fetchArticlePage(url, {
      timeoutMs: 20000,
      maxAttempts: 3,
      maxHtmlChars: 2_000_000,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36"
    });
    if (page.httpStatus < 200 || page.httpStatus >= 400) return null;
    return page.html ? gzipSync(Buffer.from(page.html, "utf8")) : null;
  } catch {
    return null;
  }
}




