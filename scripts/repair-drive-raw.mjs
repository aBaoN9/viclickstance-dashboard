import fs from "fs";
import { gzipSync } from "zlib";
import { createClient } from "@supabase/supabase-js";

const execute = process.argv.includes("--execute");
const auditOnly = process.argv.includes("--audit-only");
const rawIdsArgument = process.argv.find((argument) => argument.startsWith("--raw-ids="));
const requestedRawIds = new Set((rawIdsArgument?.slice("--raw-ids=".length) ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const pageSize = 1000;
const driveApiBase = "https://www.googleapis.com/drive/v3";
const driveUploadBase = "https://www.googleapis.com/upload/drive/v3";
const folderMime = "application/vnd.google-apps.folder";
const browserHeaders = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.7,en;q=0.6",
  "Cache-Control": "no-cache"
};

const headers = {
  articlesRaw: ["raw_id", "source_id", "source_name", "source_domain", "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "body_word_count", "category_raw", "subcategory_raw", "project_category", "publish_datetime_raw", "publish_datetime_iso", "updated_datetime_iso", "timezone", "crawl_datetime_iso", "author_raw", "article_type", "language", "thumbnail_url", "image_file_name", "image_alt", "image_caption", "image_credit", "html_file_name", "http_status", "page_status", "paywall_flag", "sponsored_flag", "collector_id", "crawl_batch_id", "collection_note"],
  imageManifest: ["raw_id", "image_url", "local_image_path", "image_extension", "mime_type", "image_width", "image_height", "file_size_bytes", "sha256", "download_status", "is_main_image", "is_placeholder", "image_note"],
  crawlLog: ["request_id", "raw_id", "requested_url", "final_url", "request_datetime", "http_status", "retry_count", "content_type", "elapsed_ms", "error_type", "error_message", "crawler_version"]
};

function loadEnv(path) {
  if (!fs.existsSync(path)) throw new Error(`Không tìm thấy ${path}.`);
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value.replace(/\\n/g, "\n");
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Thiếu biến môi trường ${name}.`);
  return value;
}

function csvEscape(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function recordsToCsv(rows, columns) {
  return [columns.join(","), ...rows.map((row) => columns.map((column) => csvEscape(row[column])).join(","))].join("\n") + "\n";
}

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\n") {
      row.push(cell.replace(/\r$/, ""));
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ""));
    if (row.some((value) => value !== "")) rows.push(row);
  }
  return rows;
}

function csvRawIds(content) {
  const rows = parseCsvRows(content);
  const rawIdIndex = (rows[0] ?? []).indexOf("raw_id");
  if (rawIdIndex < 0) return { ids: [], duplicates: [] };
  const ids = rows.slice(1).map((row) => row[rawIdIndex] ?? "").filter(Boolean);
  const seen = new Set();
  const duplicates = [];
  for (const id of ids) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  return { ids, duplicates: Array.from(new Set(duplicates)) };
}

function escapeDriveQuery(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function splitDrivePath(path) {
  return path.split("/").map((part) => part.trim()).filter(Boolean);
}

function fileNameFromPath(path) {
  return splitDrivePath(path).at(-1) ?? "";
}

function parentPath(path) {
  return splitDrivePath(path).slice(0, -1).join("/");
}

function difference(actual, expected) {
  const expectedSet = new Set(expected);
  return actual.filter((item) => !expectedSet.has(item));
}

function setEquals(actual, expected) {
  if (actual.length !== expected.length) return false;
  const expectedSet = new Set(expected);
  return actual.every((item) => expectedSet.has(item));
}

function maintenanceDate() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}`;
}

function timestampKey() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function normalizeRemoteUrl(value, baseUrl) {
  if (!value) return "";
  if (value.startsWith("//")) return `https:${value}`;
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return value;
  }
}

loadEnv(".env.local");
const supabase = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false }
});
const rootFolderId = requiredEnv("GOOGLE_DRIVE_ROOT_FOLDER_ID");
const manifestLockPath = "_system_locks/raw_drive_manifests";
let cachedAccessToken = "";
let accessTokenExpiresAt = 0;

async function acquireManifestLock() {
  const token = crypto.randomUUID();
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const acquiredAt = new Date().toISOString();
    const { error } = await supabase.from("guideline_documents").insert({
      title: "System lock: raw Drive manifests",
      document_type: "system_lock",
      version: token,
      storage_path: manifestLockPath,
      summary: acquiredAt,
      status: "active"
    });
    if (!error) {
      return async () => {
        await supabase.from("guideline_documents").delete().eq("storage_path", manifestLockPath).eq("version", token);
      };
    }
    if (error.code !== "23505") throw error;
    const { data: current, error: readError } = await supabase
      .from("guideline_documents")
      .select("version, summary, created_at")
      .eq("storage_path", manifestLockPath)
      .maybeSingle();
    if (readError) throw readError;
    const acquiredAtMs = Date.parse(current?.summary || current?.created_at || "");
    if (!Number.isFinite(acquiredAtMs) || Date.now() - acquiredAtMs > 5 * 60 * 1000) {
      await supabase.from("guideline_documents").delete().eq("storage_path", manifestLockPath).eq("version", current?.version ?? "");
      continue;
    }
    await new Promise((resolve) => setTimeout(resolve, 250 + Math.floor(Math.random() * 350)));
  }
  throw new Error("Không lấy được khóa Drive manifest trong 90 giây.");
}

async function getAccessToken() {
  if (cachedAccessToken && accessTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: requiredEnv("GOOGLE_OAUTH_CLIENT_ID"),
      client_secret: requiredEnv("GOOGLE_OAUTH_CLIENT_SECRET"),
      refresh_token: requiredEnv("GOOGLE_OAUTH_REFRESH_TOKEN"),
      grant_type: "refresh_token"
    })
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description ?? payload.error ?? "Không xác thực được Google Drive OAuth.");
  cachedAccessToken = payload.access_token;
  accessTokenExpiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
  return cachedAccessToken;
}

async function driveResponse(url, init = {}) {
  const accessToken = await getAccessToken();
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) }
  });
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try {
      message = JSON.parse(text).error?.message ?? text;
    } catch {}
    throw new Error(message || `Google Drive trả về ${response.status}.`);
  }
  return response;
}

async function driveJson(url, init = {}) {
  const response = await driveResponse(url, init);
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

async function listChildren(parentId) {
  const files = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(parentId)}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size,md5Checksum,webViewLink)",
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true"
    });
    if (pageToken) params.set("pageToken", pageToken);
    const payload = await driveJson(`${driveApiBase}/files?${params.toString()}`);
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function findChild(parentId, name, mimeType) {
  const files = await listChildren(parentId);
  return files.find((file) => file.name === name && (!mimeType || file.mimeType === mimeType)) ?? null;
}

async function findDrivePath(path) {
  let parentId = rootFolderId;
  let current = null;
  for (const part of splitDrivePath(path)) {
    current = await findChild(parentId, part);
    if (!current) return null;
    parentId = current.id;
  }
  return current;
}

async function createFolder(parentId, name) {
  return driveJson(`${driveApiBase}/files?supportsAllDrives=true&fields=id,name,mimeType,webViewLink`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: folderMime, parents: [parentId] })
  });
}

async function ensureFolderPath(path) {
  let parentId = rootFolderId;
  let current = null;
  for (const part of splitDrivePath(path)) {
    current = await findChild(parentId, part, folderMime);
    if (!current) {
      if (!execute) throw new Error(`Dry-run không tạo folder còn thiếu: ${path}`);
      current = await createFolder(parentId, part);
    }
    parentId = current.id;
  }
  return current;
}

async function createFile(parentId, name, content, mimeType) {
  const boundary = `repair_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const metadata = JSON.stringify({ name, parents: [parentId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    Buffer.isBuffer(content) ? content : Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--`)
  ]);
  return driveJson(`${driveUploadBase}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body
  });
}

async function updateFile(fileId, content, mimeType) {
  return driveJson(`${driveUploadBase}/files/${fileId}?uploadType=media&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink`, {
    method: "PATCH",
    headers: { "Content-Type": mimeType },
    body: Buffer.isBuffer(content) ? content : Buffer.from(content)
  });
}

async function writeDrivePath(path, content, mimeType) {
  const existing = await findDrivePath(path);
  if (existing) return updateFile(existing.id, content, mimeType);
  const folder = await ensureFolderPath(parentPath(path));
  return createFile(folder.id, fileNameFromPath(path), content, mimeType);
}

async function downloadFile(fileId) {
  const response = await driveResponse(`${driveApiBase}/files/${fileId}?alt=media&supportsAllDrives=true`);
  return Buffer.from(await response.arrayBuffer());
}

async function fetchAll(table, select = "*") {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table).select(select).range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function loadState() {
  const [raw, images, logs, batches] = await Promise.all([
    fetchAll("raw_articles"),
    fetchAll("image_manifest"),
    fetchAll("crawl_logs"),
    fetchAll("collection_batches", "crawl_batch_id,batch_month,status")
  ]);
  raw.sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  images.sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  logs.sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  return { raw, images, logs, batches };
}

function affectedRawRows(state) {
  if (!requestedRawIds.size) return state.raw.filter((row) => row.drive_upload_status !== "SUCCESS");
  const knownRawIds = new Set(state.raw.map((row) => row.raw_id));
  const unknownRawIds = [...requestedRawIds].filter((rawId) => !knownRawIds.has(rawId));
  if (unknownRawIds.length) throw new Error(`Không tìm thấy raw_id: ${unknownRawIds.join(", ")}.`);
  return state.raw.filter((row) => requestedRawIds.has(row.raw_id) && row.drive_upload_status !== "SUCCESS");
}

function buildManifestTargets(state) {
  const imageByRawId = new Map(state.images.map((row) => [row.raw_id, row]));
  const logByRawId = new Map(state.logs.map((row) => [row.raw_id, row]));
  const batchById = new Map(state.batches.map((row) => [row.crawl_batch_id, row]));
  const groups = new Map();

  for (const raw of state.raw) {
    const articlePath = raw.drive_metadata_path;
    const batchMonth = batchById.get(raw.crawl_batch_id)?.batch_month;
    if (!articlePath || !batchMonth) throw new Error(`Không suy ra được đường dẫn manifest cho ${raw.raw_id}.`);
    const basePath = articlePath.split("/metadata/")[0];
    const key = articlePath;
    if (!groups.has(key)) {
      groups.set(key, {
        sourceId: raw.source_id,
        month: batchMonth,
        basePath,
        articlePath,
        imagePath: `${basePath}/metadata/image_manifest_${raw.source_id}_${batchMonth}.csv`,
        logPath: `${basePath}/logs/crawl_log_${raw.source_id}_${batchMonth}.csv`,
        rawIds: [],
        articles: [],
        images: [],
        logs: []
      });
    }
    const group = groups.get(key);
    const image = imageByRawId.get(raw.raw_id);
    const log = logByRawId.get(raw.raw_id);
    if (!image) throw new Error(`Thiếu image_manifest cho ${raw.raw_id}.`);
    if (!log) throw new Error(`Thiếu crawl_logs cho ${raw.raw_id}.`);
    group.rawIds.push(raw.raw_id);
    group.articles.push(raw);
    group.images.push(image);
    group.logs.push(log);
  }

  const targets = new Map([
    ["02_Raw_Data/Master_Manifests/articles_raw_master.csv", { rows: state.raw, columns: headers.articlesRaw }],
    ["02_Raw_Data/Master_Manifests/image_manifest_master.csv", { rows: state.images, columns: headers.imageManifest }],
    ["02_Raw_Data/Master_Manifests/crawl_log_master.csv", { rows: state.logs, columns: headers.crawlLog }]
  ]);
  for (const group of groups.values()) {
    targets.set(group.articlePath, { rows: group.articles, columns: headers.articlesRaw });
    targets.set(group.imagePath, { rows: group.images, columns: headers.imageManifest });
    targets.set(group.logPath, { rows: group.logs, columns: headers.crawlLog });
  }
  return { groups: Array.from(groups.values()), targets };
}

async function fetchWithRetries(url, init, label) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch(url, { ...init, redirect: "follow", signal: controller.signal });
      if (!response.ok) throw new Error(`${label} trả về HTTP ${response.status}.`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error(`${label} trả về file rỗng.`);
      return { bytes, contentType: response.headers.get("content-type")?.split(";")[0] ?? "" };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError ?? new Error(`Không tải được ${label}.`);
}

async function backupManifests(targets, backupRoot) {
  const backedUp = [];
  for (const originalPath of targets.keys()) {
    const existing = await findDrivePath(originalPath);
    if (!existing) continue;
    const content = await downloadFile(existing.id);
    const backupPath = `${backupRoot}/${originalPath}`;
    await writeDrivePath(backupPath, content, "text/csv");
    backedUp.push({ originalPath, backupPath, bytes: content.length });
  }
  await writeDrivePath(`${backupRoot}/backup_index.json`, JSON.stringify({ createdAt: new Date().toISOString(), backedUp }, null, 2), "application/json");
  return backedUp;
}

async function repairAffected(state) {
  const imageByRawId = new Map(state.images.map((row) => [row.raw_id, row]));
  const affected = affectedRawRows(state);
  const results = [];
  for (const raw of affected) {
    const image = imageByRawId.get(raw.raw_id);
    const htmlPath = raw.drive_html_path;
    const imagePath = image?.local_image_path;
    const result = { rawId: raw.raw_id, previousStatus: raw.drive_upload_status, html: "UNKNOWN", image: "UNKNOWN", status: "FAILED", error: "" };
    try {
      if (!htmlPath || !imagePath || !image) throw new Error("Thiếu đường dẫn HTML hoặc ảnh trong Supabase.");
      let htmlFile = await findDrivePath(htmlPath);
      if (htmlFile && Number(htmlFile.size ?? 0) > 0) {
        result.html = "EXISTS";
      } else {
        const html = await fetchWithRetries(raw.article_url, { headers: browserHeaders }, `HTML ${raw.raw_id}`);
        const zipped = gzipSync(html.bytes);
        await writeDrivePath(htmlPath, zipped, "application/gzip");
        htmlFile = await findDrivePath(htmlPath);
        if (!htmlFile || Number(htmlFile.size ?? 0) <= 0) throw new Error("Đã upload nhưng không xác nhận được HTML trên Drive.");
        result.html = "UPLOADED";
      }

      let imageFile = await findDrivePath(imagePath);
      if (imageFile && Number(imageFile.size ?? 0) > 0) {
        result.image = "EXISTS";
      } else {
        const imageUrl = normalizeRemoteUrl(image.image_url, raw.article_url);
        if (!imageUrl) throw new Error("Thiếu image_url để phục hồi ảnh.");
        const downloaded = await fetchWithRetries(imageUrl, {
          headers: {
            "User-Agent": browserHeaders["User-Agent"],
            Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
            "Accept-Language": browserHeaders["Accept-Language"],
            Referer: raw.article_url
          }
        }, `ảnh ${raw.raw_id}`);
        const mimeType = downloaded.contentType.startsWith("image/") ? downloaded.contentType : image.mime_type || "application/octet-stream";
        await writeDrivePath(imagePath, downloaded.bytes, mimeType);
        imageFile = await findDrivePath(imagePath);
        if (!imageFile || Number(imageFile.size ?? 0) <= 0) throw new Error("Đã upload nhưng không xác nhận được ảnh trên Drive.");
        result.image = "UPLOADED";
      }

      const { error } = await supabase.from("raw_articles").update({
        drive_upload_status: "SUCCESS",
        drive_error: null,
        drive_uploaded_at: new Date().toISOString()
      }).eq("raw_id", raw.raw_id);
      if (error) throw new Error(error.message);
      result.status = "SUCCESS";
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
      const { error: updateError } = await supabase.from("raw_articles").update({
        drive_upload_status: "FAILED",
        drive_error: result.error
      }).eq("raw_id", raw.raw_id);
      if (updateError) result.error += ` | Không cập nhật được Supabase: ${updateError.message}`;
    }
    results.push(result);
    console.log(`[repair] ${result.rawId}: ${result.status} | HTML ${result.html} | ảnh ${result.image}${result.error ? ` | ${result.error}` : ""}`);
  }
  return results;
}

async function rebuildManifests(targets) {
  const results = [];
  for (const [path, target] of targets) {
    const content = recordsToCsv(target.rows, target.columns);
    await writeDrivePath(path, content, "text/csv");
    results.push({ path, rows: target.rows.length, bytes: Buffer.byteLength(content) });
    console.log(`[manifest] ${path}: ${target.rows.length} dòng`);
  }
  return results;
}

async function auditState(state) {
  const { groups, targets } = buildManifestTargets(state);
  const rawIds = state.raw.map((row) => row.raw_id);
  const imageIds = state.images.map((row) => row.raw_id);
  const logIds = state.logs.map((row) => row.raw_id);
  const statusCounts = state.raw.reduce((counts, row) => {
    const status = row.drive_upload_status ?? "NULL";
    counts[status] = (counts[status] ?? 0) + 1;
    return counts;
  }, {});
  const binary = { expected: rawIds.length, htmlFound: 0, imageFound: 0, missingHtml: [], missingImages: [], zeroByteHtml: [], zeroByteImages: [], extraHtml: [], extraImages: [] };

  for (const group of groups) {
    const htmlFolder = await findDrivePath(`${group.basePath}/html`);
    const imageFolder = await findDrivePath(`${group.basePath}/images`);
    const htmlFiles = htmlFolder ? await listChildren(htmlFolder.id) : [];
    const imageFiles = imageFolder ? await listChildren(imageFolder.id) : [];
    const htmlByName = new Map(htmlFiles.map((file) => [file.name, file]));
    const imageByName = new Map(imageFiles.map((file) => [file.name, file]));
    const expectedHtml = group.articles.map((row) => fileNameFromPath(row.drive_html_path));
    const expectedImages = group.images.map((row) => fileNameFromPath(row.local_image_path));

    for (const name of expectedHtml) {
      const file = htmlByName.get(name);
      if (!file) binary.missingHtml.push(`${group.basePath}/html/${name}`);
      else if (Number(file.size ?? 0) <= 0) binary.zeroByteHtml.push(`${group.basePath}/html/${name}`);
      else binary.htmlFound += 1;
    }
    for (const name of expectedImages) {
      const file = imageByName.get(name);
      if (!file) binary.missingImages.push(`${group.basePath}/images/${name}`);
      else if (Number(file.size ?? 0) <= 0) binary.zeroByteImages.push(`${group.basePath}/images/${name}`);
      else binary.imageFound += 1;
    }
    binary.extraHtml.push(...difference(htmlFiles.map((file) => file.name), expectedHtml).map((name) => `${group.basePath}/html/${name}`));
    binary.extraImages.push(...difference(imageFiles.map((file) => file.name), expectedImages).map((name) => `${group.basePath}/images/${name}`));
  }

  const manifestAudit = [];
  for (const [path, target] of targets) {
    const file = await findDrivePath(path);
    if (!file) {
      manifestAudit.push({ path, exists: false, expected: target.rows.length, actual: 0, duplicates: [], missing: target.rows.map((row) => row.raw_id), extra: [] });
      continue;
    }
    const content = (await downloadFile(file.id)).toString("utf8");
    const parsed = csvRawIds(content);
    const expectedIds = target.rows.map((row) => row.raw_id);
    manifestAudit.push({
      path,
      exists: true,
      expected: expectedIds.length,
      actual: parsed.ids.length,
      duplicates: parsed.duplicates,
      missing: difference(expectedIds, parsed.ids),
      extra: difference(parsed.ids, expectedIds),
      exact: setEquals(parsed.ids, expectedIds) && parsed.duplicates.length === 0
    });
  }

  const report = {
    generatedAt: new Date().toISOString(),
    database: {
      raw: state.raw.length,
      images: state.images.length,
      logs: state.logs.length,
      uniqueRaw: new Set(rawIds).size,
      uniqueImages: new Set(imageIds).size,
      uniqueLogs: new Set(logIds).size,
      missingImageRows: difference(rawIds, imageIds),
      missingLogRows: difference(rawIds, logIds),
      statusCounts
    },
    binary,
    manifests: manifestAudit
  };
  report.pass = report.database.raw === report.database.images
    && report.database.raw === report.database.logs
    && report.database.uniqueRaw === report.database.raw
    && report.database.uniqueImages === report.database.raw
    && report.database.uniqueLogs === report.database.raw
    && (report.database.statusCounts.SUCCESS ?? 0) === report.database.raw
    && binary.htmlFound === report.database.raw
    && binary.imageFound === report.database.raw
    && binary.missingHtml.length === 0
    && binary.missingImages.length === 0
    && binary.zeroByteHtml.length === 0
    && binary.zeroByteImages.length === 0
    && manifestAudit.every((item) => item.exact === true);
  return report;
}

async function main() {
  console.log(`Chế độ: ${auditOnly ? "AUDIT" : execute ? "EXECUTE" : "DRY-RUN"}`);
  const initialState = await loadState();
  const initialLayout = buildManifestTargets(initialState);
  const affected = affectedRawRows(initialState);
  console.log(`Supabase: ${initialState.raw.length} raw, ${initialState.images.length} ảnh, ${initialState.logs.length} log.`);
  if (requestedRawIds.size) console.log(`Phạm vi raw_id: ${[...requestedRawIds].join(", ")}.`);
  console.log(`Cần repair: ${affected.length} raw. Manifest sẽ rebuild: ${initialLayout.targets.size} file.`);

  if (!execute || auditOnly) {
    const report = await auditState(initialState);
    const reportPath = `_tmp_drive_repair_report_${timestampKey()}.json`;
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`Audit pass: ${report.pass}. Báo cáo: ${reportPath}`);
    if (!auditOnly && affected.length) console.log("Dry-run hoàn tất. Chạy lại với --execute để backup, repair và rebuild.");
    if (auditOnly && !report.pass) process.exitCode = 1;
    return;
  }

  const releaseManifestLock = await acquireManifestLock();
  try {
    const backupRoot = `00_Project_Management/Migration_Backups/drive_manifest_repair_${maintenanceDate()}/preflight_${timestampKey()}`;
    console.log(`Backup manifest vào ${backupRoot}`);
    const backedUp = await backupManifests(initialLayout.targets, backupRoot);
    console.log(`Đã backup ${backedUp.length}/${initialLayout.targets.size} manifest hiện có.`);

    const repairResults = await repairAffected(initialState);
    const repairedState = await loadState();
    const repairedLayout = buildManifestTargets(repairedState);
    const rebuilt = await rebuildManifests(repairedLayout.targets);
    const finalState = await loadState();
    const audit = await auditState(finalState);
    const report = { backupRoot, backedUp, repairResults, rebuilt, audit };
    const reportPath = `_tmp_drive_repair_report_${timestampKey()}.json`;
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    await writeDrivePath(`${backupRoot}/repair_report.json`, JSON.stringify(report, null, 2), "application/json");
    console.log(`Audit pass: ${audit.pass}. Báo cáo: ${reportPath}`);
    if (!audit.pass) process.exitCode = 1;
  } finally {
    await releaseManifestLock();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
