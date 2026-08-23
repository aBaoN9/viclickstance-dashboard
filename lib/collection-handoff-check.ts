import { auditDrivePaths, isGoogleDriveConfigured } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { officialSourceById, sourceCategoryAllowed, sourceMatchesGuide } from "@/lib/viclickstance-schema";

export type CollectionHandoffIssue = {
  severity: "BLOCKER" | "WARNING";
  code: string;
  message: string;
  rawId?: string;
  path?: string;
};

export type CollectionHandoffCheck = {
  batchId: string;
  target: number;
  rawCount: number;
  imageCount: number;
  crawlLogCount: number;
  htmlCount: number;
  driveSuccessCount: number;
  manualQcRequired: number;
  manualQcMarked: number;
  canHandoff: boolean;
  issues: CollectionHandoffIssue[];
  rawIds: string[];
  driveAudit?: { checked: boolean; total: number; missing: number; paths: Array<{ path: string; exists: boolean; error?: string }> };
};

const requiredRawFields = [
  "raw_id", "source_id", "source_name", "source_domain", "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "category_raw", "project_category", "publish_datetime_raw", "publish_datetime_iso", "timezone", "crawl_datetime_iso", "thumbnail_url", "image_file_name", "html_file_name", "page_status", "collector_id", "crawl_batch_id"
] as const;

function isPresent(value: unknown) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

function rawFieldPresent(row: Record<string, unknown>, field: string) {
  if (field === "publish_datetime_raw") return isPresent(row.publish_datetime_raw) || isPresent(row.publish_datetime_iso);
  if (field === "publish_datetime_iso") return isPresent(row.publish_datetime_iso) || isPresent(row.publish_datetime_raw);
  return isPresent(row[field]);
}

function hasManualQcNote(note: unknown) {
  return typeof note === "string" && /qc|kiểm|kiem|10%|manual/i.test(note);
}

function driveBaseFromHtmlPath(path: unknown) {
  const value = String(path ?? "").trim();
  const marker = "/html/";
  const index = value.indexOf(marker);
  return index >= 0 ? value.slice(0, index) : "";
}
function monthFromDriveBasePath(path: string) {
  return path.split("/").find((part) => /^\d{4}-\d{2}$/.test(part)) ?? "";
}

function rawMonth(row: Record<string, unknown>, basePath = "") {
  const driveMonth = monthFromDriveBasePath(basePath);
  if (driveMonth) return driveMonth;
  const rawIdMonth = String(row.raw_id ?? "").match(/^VCS_SRC\d{2}_(\d{6})_/)?.[1];
  if (rawIdMonth) return `${rawIdMonth.slice(0, 4)}-${rawIdMonth.slice(4, 6)}`;
  return String(row.publish_datetime_iso ?? row.publish_datetime_raw ?? "").slice(0, 7);
}


function fileNameFromPath(path: unknown) {
  return String(path ?? "").split("/").filter(Boolean).pop() ?? "";
}

export async function runCollectionHandoffCheck(batchId: string, options: { driveAudit?: boolean } = {}): Promise<CollectionHandoffCheck> {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");

  const { data: batch, error: batchError } = await supabaseAdmin
    .from("collection_batches")
    .select("crawl_batch_id, source_id, project_category, target_count, status")
    .eq("crawl_batch_id", batchId)
    .maybeSingle();
  if (batchError) throw new Error(batchError.message);
  if (!batch) throw new Error("Không tìm thấy batch thu thập.");

  const { data: rawRows, error: rawError } = await supabaseAdmin
    .from("raw_articles")
    .select("raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, project_category, publish_datetime_raw, publish_datetime_iso, timezone, crawl_datetime_iso, thumbnail_url, image_file_name, html_file_name, page_status, collection_note, drive_html_path, drive_metadata_path, drive_upload_status, drive_error, collector_id, crawl_batch_id")
    .eq("crawl_batch_id", batchId)
    .order("raw_id");
  if (rawError) throw new Error(rawError.message);

  const rows = rawRows ?? [];
  const rawIds = rows.map((row) => String(row.raw_id));
  const rawIdSet = new Set(rawIds);
  const issues: CollectionHandoffIssue[] = [];
  const target = Number(batch.target_count ?? 0);

  const { data: configuredSource, error: configuredSourceError } = await supabaseAdmin
    .from("official_sources")
    .select("source_id, source_name, source_domain, is_active")
    .eq("source_id", batch.source_id)
    .maybeSingle();
  if (configuredSourceError) throw new Error(configuredSourceError.message);
  const expectedSource = officialSourceById(batch.source_id);
  if (!configuredSource || configuredSource.is_active === false || !sourceMatchesGuide(batch.source_id, configuredSource.source_domain)) {
    issues.push({
      severity: "BLOCKER",
      code: "SOURCE_GUIDE_MISMATCH",
      message: expectedSource
        ? `Supabase đang ghi ${batch.source_id} là ${configuredSource?.source_name ?? "không xác định"}, guide yêu cầu ${expectedSource.name}. Tạm khóa bàn giao để migration nguồn.`
        : "source_id không thuộc danh mục guide."
    });
  }
  if (!sourceCategoryAllowed(batch.source_id, batch.project_category)) {
    issues.push({ severity: "BLOCKER", code: "SOURCE_CATEGORY_NOT_ALLOWED", message: "Cặp nguồn-category không nằm trong ma trận đã duyệt theo guide." });
  }

  if (!rows.length) issues.push({ severity: "BLOCKER", code: "NO_RAW", message: "Batch chưa có raw nào." });
  if (target > 0 && rows.length < target) issues.push({ severity: "BLOCKER", code: "TARGET_NOT_MET", message: `Chưa đủ số lượng: ${rows.length}/${target} raw.` });

  for (const row of rows) {
    const rawId = String(row.raw_id);
    const missing = requiredRawFields.filter((field) => !rawFieldPresent(row, field));
    if (missing.length) issues.push({ severity: "BLOCKER", code: "MISSING_REQUIRED_FIELDS", rawId, message: `Thiếu field bắt buộc: ${missing.join(", ")}.` });
    if (row.page_status !== "valid") issues.push({ severity: "BLOCKER", code: "PAGE_NOT_VALID", rawId, message: `page_status hiện là ${row.page_status || "trống"}.` });
    if (!String(row.html_file_name ?? "").startsWith(rawId)) issues.push({ severity: "BLOCKER", code: "HTML_NAME_MISMATCH", rawId, message: "Tên HTML chưa dùng raw_id." });
    if (!String(row.image_file_name ?? "").startsWith(rawId)) issues.push({ severity: "BLOCKER", code: "IMAGE_NAME_MISMATCH", rawId, message: "Tên ảnh chưa dùng raw_id." });
    if (!isPresent(row.drive_html_path)) issues.push({ severity: "BLOCKER", code: "MISSING_HTML_PATH", rawId, message: "Thiếu đường dẫn HTML trong Drive." });
    if (row.drive_upload_status !== "SUCCESS") issues.push({ severity: "BLOCKER", code: "DRIVE_NOT_READY", rawId, message: row.drive_error ? `Drive chưa sẵn sàng: ${row.drive_error}` : `Drive status: ${row.drive_upload_status || "PENDING"}.` });
  }

  const { data: imageRows, error: imageError } = rawIds.length
    ? await supabaseAdmin.from("image_manifest").select("raw_id, image_url, local_image_path, download_status, is_main_image, is_placeholder, image_width, image_height").in("raw_id", rawIds)
    : { data: [], error: null } as { data: any[]; error: null };
  if (imageError) throw new Error(imageError.message);
  const imagesByRaw = new Map((imageRows ?? []).map((row) => [String(row.raw_id), row]));

  const { data: logRows, error: logError } = rawIds.length
    ? await supabaseAdmin.from("crawl_logs").select("raw_id, request_id, requested_url, request_datetime, crawler_version").in("raw_id", rawIds)
    : { data: [], error: null } as { data: any[]; error: null };
  if (logError) throw new Error(logError.message);
  const logsByRaw = new Map((logRows ?? []).map((row) => [String(row.raw_id), row]));

  for (const rawId of rawIds) {
    const image = imagesByRaw.get(rawId);
    if (!image) {
      issues.push({ severity: "BLOCKER", code: "MISSING_IMAGE_MANIFEST", rawId, message: "Thiếu image_manifest." });
    } else {
      if (!isPresent(image.image_url) || !isPresent(image.local_image_path)) issues.push({ severity: "BLOCKER", code: "IMAGE_PATH_MISSING", rawId, message: "Thiếu URL ảnh hoặc đường dẫn ảnh Drive." });
      if (image.download_status !== "success") issues.push({ severity: "BLOCKER", code: "IMAGE_NOT_SUCCESS", rawId, message: `download_status ảnh là ${image.download_status || "trống"}.` });
      if (Number(image.is_placeholder ?? 0) === 1) issues.push({ severity: "BLOCKER", code: "IMAGE_PLACEHOLDER", rawId, message: "Ảnh đang bị đánh dấu placeholder." });
    }

    const log = logsByRaw.get(rawId);
    if (!log) {
      issues.push({ severity: "BLOCKER", code: "MISSING_CRAWL_LOG", rawId, message: "Thiếu crawl_log." });
    } else if (!isPresent(log.request_id) || !isPresent(log.requested_url) || !isPresent(log.request_datetime) || !isPresent(log.crawler_version)) {
      issues.push({ severity: "BLOCKER", code: "CRAWL_LOG_INCOMPLETE", rawId, message: "crawl_log thiếu request_id/requested_url/request_datetime/crawler_version." });
    }
  }

  const canonicalCounts = new Map<string, number>();
  for (const row of rows) {
    const canonical = String(row.canonical_url ?? "").trim().toLowerCase();
    if (canonical) canonicalCounts.set(canonical, (canonicalCounts.get(canonical) ?? 0) + 1);
  }
  for (const row of rows) {
    const canonical = String(row.canonical_url ?? "").trim().toLowerCase();
    if (canonical && (canonicalCounts.get(canonical) ?? 0) > 1) issues.push({ severity: "BLOCKER", code: "DUPLICATE_CANONICAL_IN_BATCH", rawId: String(row.raw_id), message: "Canonical URL bị trùng trong batch." });
  }

  let driveAudit: CollectionHandoffCheck["driveAudit"] = undefined;
  if (options.driveAudit) {
    if (!isGoogleDriveConfigured()) {
      issues.push({ severity: "BLOCKER", code: "DRIVE_AUDIT_NOT_CONFIGURED", message: "Chưa cấu hình Google Drive audit trên server." });
      driveAudit = { checked: false, total: 0, missing: 0, paths: [] };
    } else {
      const drivePaths = new Set<string>();
      const drivePathMeta = new Map<string, { rawId?: string; kind: string }>();
      const addDrivePath = (drivePath: string, meta: { rawId?: string; kind: string }) => {
        const normalizedPath = drivePath.trim();
        if (!normalizedPath) return;
        drivePaths.add(normalizedPath);
        if (!drivePathMeta.has(normalizedPath) || meta.rawId) drivePathMeta.set(normalizedPath, meta);
      };
      rows.forEach((row) => {
        const sourceId = String(row.source_id ?? "").trim();
        const rawId = String(row.raw_id ?? "").trim();
        const basePath = driveBaseFromHtmlPath(row.drive_html_path);
        const month = rawMonth(row, basePath);
        if (isPresent(row.drive_metadata_path)) addDrivePath(String(row.drive_metadata_path), { rawId, kind: "metadata" });
        if (isPresent(row.drive_html_path)) addDrivePath(String(row.drive_html_path), { rawId, kind: "html" });
        if (basePath) {
          if (isPresent(row.image_file_name)) addDrivePath(`${basePath}/images/${row.image_file_name}`, { rawId, kind: "image" });
          if (sourceId && month) addDrivePath(`${basePath}/logs/crawl_log_${sourceId}_${month}.csv`, { rawId, kind: "crawl_log" });
        }
        if (sourceId && month) {
          addDrivePath("02_Raw_Data/Master_Manifests/articles_raw_master.csv", { kind: "master_articles" });
          addDrivePath("02_Raw_Data/Master_Manifests/image_manifest_master.csv", { kind: "master_images" });
          addDrivePath("02_Raw_Data/Master_Manifests/crawl_log_master.csv", { kind: "master_logs" });
        }
      });
      (imageRows ?? []).forEach((image) => {
        const localPath = String(image.local_image_path ?? "").trim();
        const localFileName = fileNameFromPath(localPath);
        const matchingRaw = rows.find((row) => String(row.raw_id) === String(image.raw_id));
        const basePath = driveBaseFromHtmlPath(matchingRaw?.drive_html_path);
        const rawId = String(image.raw_id ?? "").trim();
        if (basePath && localFileName) addDrivePath(`${basePath}/images/${localFileName}`, { rawId, kind: "image_manifest" });
        else if (localPath) addDrivePath(localPath, { rawId, kind: "image_manifest" });
      });
      const auditItems = await auditDrivePaths(Array.from(drivePaths));
      const missingItems = auditItems.filter((item) => !item.exists);
      missingItems.slice(0, 12).forEach((item) => {
        const meta = drivePathMeta.get(item.path);
        issues.push({ severity: "BLOCKER", code: "DRIVE_FILE_MISSING", rawId: meta?.rawId, path: item.path, message: item.error ? `${item.path}: ${item.error}` : `Không tìm thấy trên Drive: ${item.path}` });
      });
      if (missingItems.length > 12) issues.push({ severity: "BLOCKER", code: "DRIVE_FILE_MISSING_MORE", message: `Drive còn thiếu ${missingItems.length - 12} file/path khác.` });
      driveAudit = {
        checked: true,
        total: auditItems.length,
        missing: missingItems.length,
        paths: auditItems.map((item) => ({ path: item.path, exists: item.exists, error: item.error }))
      };
    }
  }
  const manualQcRequired = Math.max(1, Math.ceil(rows.length * 0.1));
  const manualQcMarked = rows.filter((row) => hasManualQcNote(row.collection_note)).length;
  if (rows.length && manualQcMarked < manualQcRequired) issues.push({ severity: "WARNING", code: "MANUAL_QC_NOT_MARKED", message: `Chưa đánh dấu QC thủ công 10%: ${manualQcMarked}/${manualQcRequired} mẫu.` });

  return {
    batchId,
    target,
    rawCount: rows.length,
    imageCount: imagesByRaw.size,
    crawlLogCount: logsByRaw.size,
    htmlCount: rows.filter((row) => isPresent(row.drive_html_path) && isPresent(row.html_file_name)).length,
    driveSuccessCount: rows.filter((row) => row.drive_upload_status === "SUCCESS").length,
    manualQcRequired,
    manualQcMarked,
    canHandoff: !issues.some((issue) => issue.severity === "BLOCKER"),
    issues,
    rawIds: rawIds.filter((rawId) => rawIdSet.has(rawId)),
    driveAudit
  };
}





