import { createSign } from "crypto";
import { readFileSync } from "fs";
import { withDriveFolderLock } from "@/lib/drive-folder-lock";
import { withDriveManifestLock } from "@/lib/drive-manifest-lock";
import { DATASET_SCHEMA } from "@/lib/viclickstance-schema";

type ServiceAccountKey = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

export type DriveFile = {
  id: string;
  name: string;
  mimeType?: string;
  webViewLink?: string;
  webContentLink?: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  fileExtension?: string;
};


type AssignmentDriveInput = {
  id: string;
  stage: "COLLECTION" | "PROCESSING" | "ANNOTATION";
  member_code: string;
  folder_path: string;
  file_manifest: unknown;
};

type CollectionRowsInput = {
  articlesRaw: Record<string, string | number | boolean | null | undefined>;
  imageManifest: Record<string, string | number | boolean | null | undefined>;
  crawlLog: Record<string, string | number | boolean | null | undefined>;
};

type CollectionDriveSnapshotInput = {
  rawId: string;
  sourceId: string;
  sourceName?: string;
  month: string;
  imageFileName: string;
  htmlFileName: string;
  rows: CollectionRowsInput;
  imageUpload?: {
    base64: string;
    mimeType: string;
  } | null;
  htmlContent?: Buffer | null;
};

type CollectionRawDriveSyncInput = CollectionDriveSnapshotInput & {
  previousImageFileName?: string | null;
  backup: Record<string, unknown>;
  changedBy: string;
  changeReason: string;
};

type DriveToken = {
  accessToken: string;
  expiresAt: number;
};

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

let cachedKey: ServiceAccountKey | null = null;
let cachedToken: DriveToken | null = null;
let cachedTokenKey: "oauth" | "service-account" | null = null;
const pendingFolderCreates = new Map<string, Promise<DriveFile>>();

export class DriveAuthRequiredError extends Error {
  readonly code = "DRIVE_AUTH_REQUIRED";

  constructor(message: string) {
    super(`DRIVE_AUTH_REQUIRED: ${message}`);
    this.name = "DriveAuthRequiredError";
  }
}

function invalidateCachedToken(accessToken: string) {
  if (cachedToken?.accessToken === accessToken) { cachedToken = null; cachedTokenKey = null; }
}


function base64Url(value: Buffer | string) {
  return Buffer.from(value).toString("base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function escapeDriveQuery(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function readServiceAccountKey() {
  if (cachedKey) return cachedKey;
  const inlineKey = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (inlineKey) {
    cachedKey = JSON.parse(inlineKey) as ServiceAccountKey;
  } else if (keyPath) {
    cachedKey = JSON.parse(readFileSync(keyPath, "utf8")) as ServiceAccountKey;
  } else {
    throw new Error("Google service account is not configured.");
  }
  if (!cachedKey.client_email || !cachedKey.private_key) throw new Error("Google service account key is invalid.");
  return cachedKey;
}

function hasOAuthSettings() {
  return Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID ||
    process.env.GOOGLE_OAUTH_CLIENT_SECRET ||
    process.env.GOOGLE_OAUTH_REFRESH_TOKEN
  );
}

function hasServiceAccountConfig() {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

async function getOAuthAccessToken() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new DriveAuthRequiredError("Thiếu cấu hình OAuth của Google Drive. PM cần kiểm tra cấu hình và kết nối lại Google Drive.");
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });
  const payload = await response.json() as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!response.ok || !payload.access_token) {
    if (payload.error === "invalid_grant") {
      throw new DriveAuthRequiredError("Quyền Google Drive đã hết hạn hoặc bị thu hồi. PM cần kết nối lại Google Drive; hệ thống không chuyển sang service account.");
    }
    if (payload.error === "invalid_client" || payload.error === "unauthorized_client") {
      throw new DriveAuthRequiredError("Cấu hình OAuth của Google Drive không hợp lệ. PM cần kiểm tra OAuth client trước khi kết nối lại.");
    }
    throw new Error(payload.error_description ?? payload.error ?? "Cannot authenticate Google Drive OAuth.");
  }

  cachedToken = {
    accessToken: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000
  };
  cachedTokenKey = "oauth";
  return cachedToken.accessToken;
}

async function getServiceAccountAccessToken() {
  const key = readServiceAccountKey();
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: key.client_email,
    scope: DRIVE_SCOPE,
    aud: key.token_uri ?? "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  }));
  const unsignedJwt = `${header}.${claim}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  signer.end();
  const assertion = `${unsignedJwt}.${base64Url(signer.sign(key.private_key))}`;

  const response = await fetch(key.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const payload = await response.json() as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description ?? payload.error ?? "Cannot authenticate Google Drive service account.");
  }

  await validateDriveRoot(payload.access_token, true);
  cachedToken = {
    accessToken: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000
  };
  cachedTokenKey = "service-account";
  return cachedToken.accessToken;
}

async function getAccessToken() {
  const tokenKey = hasOAuthSettings() ? "oauth" : "service-account";
  if (cachedTokenKey === tokenKey && cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.accessToken;
  if (tokenKey === "service-account") return getServiceAccountAccessToken();
  return getOAuthAccessToken();
}

export async function getGoogleAccessToken() {
  return getAccessToken();
}

async function validateDriveRoot(accessToken: string, requireSharedDrive: boolean) {
  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  if (!rootFolderId) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  const response = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(rootFolderId)}?fields=id,mimeType,driveId,trashed,capabilities(canAddChildren)&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const payload = await response.json() as {
    mimeType?: string;
    driveId?: string;
    trashed?: boolean;
    capabilities?: { canAddChildren?: boolean };
    error?: { message?: string; errors?: Array<{ reason?: string }> };
  };
  if (!response.ok) {
    if (response.status === 401) invalidateCachedToken(accessToken);
    const rateLimited = payload.error?.errors?.some(error => ["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded"].includes(error.reason ?? ""))
      || /rate.?limit|quota exceeded/i.test(payload.error?.message ?? "");
    if (response.status === 401 || response.status === 404 || (response.status === 403 && !rateLimited)) {
      throw new DriveAuthRequiredError("Không truy cập được thư mục gốc Google Drive. PM cần kiểm tra quyền truy cập và kết nối lại Google Drive.");
    }
    throw new Error(payload.error?.message ?? `Google Drive root request failed with ${response.status}.`);
  }
  if (payload.mimeType !== FOLDER_MIME || payload.trashed) {
    throw new DriveAuthRequiredError("Thư mục gốc Google Drive không hợp lệ hoặc đã nằm trong thùng rác. PM cần kiểm tra GOOGLE_DRIVE_ROOT_FOLDER_ID.");
  }
  if (requireSharedDrive && !payload.driveId) {
    throw new DriveAuthRequiredError("Service account không có dung lượng để tạo file trong My Drive. PM cần dùng OAuth của tài khoản Google hoặc cấu hình thư mục thuộc Shared Drive.");
  }
  if (payload.capabilities?.canAddChildren !== true) {
    throw new DriveAuthRequiredError("Tài khoản Google Drive không có quyền thêm file vào thư mục gốc. PM cần cấp quyền ghi cho đúng tài khoản.");
  }
}

export async function checkGoogleDriveConnection() {
  const accessToken = await getAccessToken();
  await validateDriveRoot(accessToken, cachedTokenKey === "service-account");
}

async function driveFetch<T>(url: string, init: RequestInit = {}, retry = true): Promise<T> {
  const accessToken = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) } });
  const text = await response.text();
  const payload = text ? JSON.parse(text) as T & { error?: { message?: string } } : {} as T & { error?: { message?: string } };
  if (response.status === 401 && retry) { invalidateCachedToken(accessToken); return driveFetch<T>(url, init, false); }
  if (!response.ok) throw new Error(payload.error?.message ?? `Google Drive request failed with ${response.status}.`);
  return payload as T;
}

async function driveTextFetch(url: string, init: RequestInit = {}, retry = true) {
  const accessToken = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) } });
  const text = await response.text();
  if (response.status === 401 && retry) { invalidateCachedToken(accessToken); return driveTextFetch(url, init, false); }
  if (!response.ok) {
    try { const payload = text ? JSON.parse(text) as { error?: { message?: string } } : {}; throw new Error(payload.error?.message ?? `Google Drive request failed with ${response.status}.`); }
    catch (error) { if (error instanceof Error && error.message !== "Unexpected end of JSON input") throw error; throw new Error(`Google Drive request failed with ${response.status}.`); }
  }
  return text;
}

async function driveBufferFetch(url: string, init: RequestInit = {}, retry = true) {
  const accessToken = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) } });
  if (response.status === 401 && retry) { invalidateCachedToken(accessToken); return driveBufferFetch(url, init, false); }
  if (!response.ok) { const text = await response.text(); try { const payload = text ? JSON.parse(text) as { error?: { message?: string } } : {}; throw new Error(payload.error?.message ?? `Google Drive request failed with ${response.status}.`); } catch (error) { if (error instanceof Error && error.message !== "Unexpected end of JSON input") throw error; throw new Error(`Google Drive request failed with ${response.status}.`); } }
  return Buffer.from(await response.arrayBuffer());
}

async function findChild(parentId: string, name: string, mimeType?: string) {
  const filters = [`name = '${escapeDriveQuery(name)}'`, `'${parentId}' in parents`, "trashed = false"];
  if (mimeType) filters.push(`mimeType = '${mimeType}'`);
  const params = new URLSearchParams({
    q: filters.join(" and "),
    fields: "files(id,name,mimeType,webViewLink,webContentLink,size,modifiedTime,createdTime,fileExtension)",
    pageSize: "1",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true"
  });
  const result = await driveFetch<{ files: DriveFile[] }>(`${DRIVE_API_BASE}/files?${params.toString()}`);
  return result.files[0] ?? null;
}

async function createFolder(parentId: string, name: string) {
  return driveFetch<DriveFile>(`${DRIVE_API_BASE}/files?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      parents: [parentId]
    })
  });
}


export type DriveAuditItem = {
  path: string;
  exists: boolean;
  fileId?: string;
  fileName?: string;
  error?: string;
};

export async function findDriveFileByPath(path: string, rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ?? "") {
  if (!rootFolderId) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  const parts = path.split("/").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return driveFetch<DriveFile>(`${DRIVE_API_BASE}/files/${rootFolderId}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`);
  let parentId = rootFolderId;
  let current: DriveFile | null = null;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    const isLast = index === parts.length - 1;
    current = await findChild(parentId, part, isLast ? undefined : FOLDER_MIME);
    if (!current) return null;
    parentId = current.id;
  }
  return current;
}

export async function auditDrivePaths(paths: string[]): Promise<DriveAuditItem[]> {
  const uniquePaths = Array.from(new Set(paths.map((path) => path.trim()).filter(Boolean)));
  const results: DriveAuditItem[] = [];
  for (const path of uniquePaths) {
    try {
      const file = await findDriveFileByPath(path);
      results.push({ path, exists: Boolean(file), fileId: file?.id, fileName: file?.name });
    } catch (error) {
      results.push({ path, exists: false, error: error instanceof Error ? error.message : "Không kiểm tra được Drive." });
    }
  }
  return results;
}

const projectRootZones = new Set(["00_Management", "00_Project_Management", "01_Documents", "02_Raw_Data", "03_Processed_Data", "04_Annotation", "05_Quality_Control", "06_Final_Dataset", "07_Archive"]);

function normalizeProjectDrivePath(path: string) {
  const normalized = path.replaceAll("\\", "/").split("/").map((part) => part.trim()).filter(Boolean);
  if (normalized.some((part) => part === "." || part === "..")) throw new Error("Đường dẫn Drive không hợp lệ.");
  if (normalized.length && !projectRootZones.has(normalized[0])) throw new Error("Đường dẫn nằm ngoài vùng dự án cho phép.");
  return normalized.join("/");
}

export async function listProjectDriveFolder(path = "") {
  const safePath = normalizeProjectDrivePath(path);
  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ?? "";
  if (!rootFolderId) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  const folder = safePath ? await findDriveFileByPath(safePath, rootFolderId) : await driveFetch<DriveFile>(DRIVE_API_BASE + "/files/" + rootFolderId + "?fields=id,name,mimeType,webViewLink,webContentLink,size,modifiedTime,createdTime,fileExtension&supportsAllDrives=true");
  if (!folder) throw new Error("Không tìm thấy thư mục Drive.");
  if (folder.mimeType !== FOLDER_MIME) throw new Error("Đường dẫn không phải thư mục.");
  const items: DriveFile[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: "'" + folder.id + "' in parents and trashed = false",
      fields: "nextPageToken,files(id,name,mimeType,webViewLink,webContentLink,size,modifiedTime,createdTime,fileExtension)",
      pageSize: "1000",
      orderBy: "folder,name",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true"
    });
    if (pageToken) params.set("pageToken", pageToken);
    const result = await driveFetch<{ files: DriveFile[]; nextPageToken?: string }>(DRIVE_API_BASE + "/files?" + params.toString());
    items.push(...result.files);
    pageToken = result.nextPageToken ?? "";
  } while (pageToken);
  const visibleItems = safePath ? items : items.filter((item) => projectRootZones.has(item.name));
  return { path: safePath, folder, items: visibleItems.map((item) => ({ ...item, path: safePath ? safePath + "/" + item.name : item.name, isFolder: item.mimeType === FOLDER_MIME })) };
}

export async function previewProjectDriveFile(path: string) {
  const safePath = normalizeProjectDrivePath(path);
  if (!safePath) throw new Error("Chọn một file để xem trước.");
  const file = await findDriveFileByPath(safePath);
  if (!file) throw new Error("Không tìm thấy file Drive.");
  if (file.mimeType === FOLDER_MIME) throw new Error("Đường dẫn đang trỏ tới thư mục.");
  const size = Number(file.size ?? 0);
  const extension = (file.fileExtension ?? file.name.split(".").pop() ?? "").toLowerCase();
  const textExtensions = new Set(["csv", "tsv", "json", "txt", "md", "html", "htm", "xml", "log"]);
  const isGoogleDocument = Boolean(file.mimeType?.startsWith("application/vnd.google-apps."));
  if (isGoogleDocument || size > 4_000_000) return { file, path: safePath, previewType: "metadata" as const, truncated: size > 4_000_000 };
  if (file.mimeType?.startsWith("image/")) {
    const buffer = await driveBufferFetch(DRIVE_API_BASE + "/files/" + file.id + "?alt=media&supportsAllDrives=true");
    return { file, path: safePath, previewType: "image" as const, dataUrl: "data:" + file.mimeType + ";base64," + buffer.toString("base64"), truncated: false };
  }
  if (textExtensions.has(extension) || file.mimeType?.startsWith("text/") || file.mimeType === "application/json") {
    const text = await driveTextFetch(DRIVE_API_BASE + "/files/" + file.id + "?alt=media&supportsAllDrives=true");
    const limit = 500_000;
    return { file, path: safePath, previewType: "text" as const, text: text.slice(0, limit), truncated: text.length > limit };
  }
  return { file, path: safePath, previewType: "metadata" as const, truncated: false };
}
export async function ensureDriveFolderPath(path: string, rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ?? "") {
  if (!rootFolderId) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  const parts = path.split("/").map((part) => part.trim()).filter(Boolean);
  let parentId = rootFolderId;
  let current: DriveFile | null = null;
  for (const part of parts) {
    const folderKey = `${parentId}:${part}`;
    let pending = pendingFolderCreates.get(folderKey);
    if (!pending) {
      pending = withDriveFolderLock(parentId, part, async () => await findChild(parentId, part, FOLDER_MIME) ?? await createFolder(parentId, part));
      pendingFolderCreates.set(folderKey, pending);
    }
    try {
      current = await pending;
    } finally {
      if (pendingFolderCreates.get(folderKey) === pending) pendingFolderCreates.delete(folderKey);
    }
    parentId = current.id;
  }
  return current ?? driveFetch<DriveFile>(`${DRIVE_API_BASE}/files/${rootFolderId}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`);
}

function csvTemplate(stage: AssignmentDriveInput["stage"], fileName: string, assignment: AssignmentDriveInput) {
  const metadata = `project_batch_member,${assignment.member_code}
stage,${stage}
folder_path,${assignment.folder_path}

`;
  const templates: Record<string, string> = {
    "articles_raw.csv": "raw_id,source_id,source_name,article_url,canonical_url,headline_raw,lead_raw,body_excerpt_raw,category_raw,subcategory_raw,publish_datetime_raw,crawl_datetime_iso,author_raw,image_url,image_file_name,image_alt,image_caption,image_credit,html_file_name,content_hash,collector_id,crawl_batch_id,collection_note\n",
    "image_manifest.csv": "raw_id,image_url,local_image_path,image_extension,image_width,image_height,file_size_bytes,is_main_image,image_note\n",
    "crawl_log.csv": "raw_id,request_url,http_status,fetch_status,crawl_datetime_iso,crawler_version,error_type,error_message\n",
    "raw_snapshot_manifest.csv": "snapshot_id,created_at,raw_manifest_file,hash_value,crawler_version,note\n",
    "schema_validation_report.csv": "raw_id,field_name,check_name,status,error_message,resolution_note\n",
    "metadata_normalized.csv": "raw_id,canonical_url_normalized,source_id,category_raw,category_mapped,publish_datetime_iso,metadata_status,note\n",
    "text_quality_report.csv": "raw_id,headline_quality_status,issue_code,issue_detail,resolution_note\n",
    "image_quality_report.csv": "raw_id,image_file_name,file_exists,can_open,width,height,status,note\n",
    "dedup_report.csv": "raw_id,duplicate_group_id,duplicate_level,keep_status,reason\n",
    "master_annotation_ready.csv": "sample_id,raw_id,headline_annotation,source_id,category,canonical_url,event_cluster_id,annotation_batch_id\n",
    "annotation_hidden_metadata.csv": "sample_id,raw_id,lead_raw,image_file_name,html_file_name,collector_id,processor_id\n",
    "processing_issue_log.csv": "logged_at,raw_id,issue_type,severity,description,resolution,status\n",
    "annotation_assignments.csv": "sample_id,headline_annotation,assigned_annotator_id,annotation_batch_id,status,note\n",
    "annotation_drafts.csv": "sample_id,annotator_id,stance_label,clickbait_label,evidence_span,confidence,annotation_note,updated_at\n",
    "annotation_submissions.csv": "sample_id,annotator_id,stance_label,clickbait_label,evidence_span,submitted_at,status,annotation_note\n",
    "annotation_decision_log.csv": "sample_id,annotator_id,decision_type,old_value,new_value,reason,decided_at\n"
  };
  return metadata + (templates[fileName] ?? "name,value\n");
}

async function createDriveFile(parentId: string, name: string, content: string | Buffer, mimeType = "text/csv") {
  const existing = await findChild(parentId, name);
  if (existing) return existing;

  const boundary = `batch_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const metadata = JSON.stringify({ name, parents: [parentId], mimeType });
  const payload = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`, "utf8"),
    Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`, "utf8"),
    payload,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")
  ]);

  return driveFetch<DriveFile>(`${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,webViewLink&supportsAllDrives=true`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body
  });
}

async function createTextFile(parentId: string, name: string, content: string) {
  return createDriveFile(parentId, name, content, "text/csv");
}

async function createOrUpdateTextFile(parentId: string, name: string, content: string, mimeType = "text/csv") {
  const existing = await findChild(parentId, name);
  if (!existing) return createDriveFile(parentId, name, content, mimeType);
  return updateDriveFileContent(existing.id, content, mimeType);
}

async function downloadDriveText(fileId: string) {
  return driveTextFetch(`${DRIVE_API_BASE}/files/${fileId}?alt=media&supportsAllDrives=true`);
}

async function updateDriveFileContent(fileId: string, content: string, mimeType = "text/csv") {
  return driveFetch<DriveFile>(`${DRIVE_UPLOAD_BASE}/files/${fileId}?uploadType=media&fields=id,name,mimeType,webViewLink&supportsAllDrives=true`, {
    method: "PATCH",
    headers: { "Content-Type": mimeType },
    body: content
  });
}

async function updateDriveFileBuffer(fileId: string, content: Buffer, mimeType: string) {
  const body = content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
  return driveFetch<DriveFile>(`${DRIVE_UPLOAD_BASE}/files/${fileId}?uploadType=media&fields=id,name,mimeType,webViewLink&supportsAllDrives=true`, {
    method: "PATCH",
    headers: { "Content-Type": mimeType },
    body
  });
}

async function copyDriveFile(fileId: string, parentId: string, name: string) {
  return driveFetch<DriveFile>(`${DRIVE_API_BASE}/files/${fileId}/copy?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, parents: [parentId] })
  });
}

async function moveDriveFile(fileId: string, fromParentId: string, toParentId: string, name: string) {
  const params = new URLSearchParams({
    addParents: toParentId,
    removeParents: fromParentId,
    fields: "id,name,mimeType,webViewLink",
    supportsAllDrives: "true"
  });
  return driveFetch<DriveFile>(`${DRIVE_API_BASE}/files/${fileId}?${params.toString()}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name })
  });
}

function parseCsvRows(content: string) {
  const rows: string[][] = [];
  let row: string[] = [];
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

function upsertCsvRecord(currentCsv: string, nextRow: Record<string, unknown>) {
  const parsedRows = parseCsvRows(currentCsv);
  const currentHeaders = parsedRows[0] ?? [];
  const headers = [...currentHeaders, ...Object.keys(nextRow).filter((key) => !currentHeaders.includes(key))];
  const normalizedNextRow = Object.fromEntries(Object.entries(nextRow).map(([key, value]) => [key, String(value ?? "")]));
  const normalizedRows: Array<Record<string, string>> = parsedRows.slice(1).map((values) => Object.fromEntries(currentHeaders.map((header, index) => [header, values[index] ?? ""])));
  const rawId = String(nextRow.raw_id ?? "").trim();
  const existingIndex = rawId ? normalizedRows.findIndex((row) => String(row.raw_id ?? "").trim() === rawId) : -1;
  if (existingIndex >= 0) normalizedRows[existingIndex] = { ...normalizedRows[existingIndex], ...normalizedNextRow };
  else normalizedRows.push(normalizedNextRow);
  return recordsToCsv(normalizedRows, headers.length ? headers : Object.keys(nextRow));
}

async function appendCsvFile(parentId: string, name: string, row: Record<string, unknown>) {
  const nextCsv = recordToCsv(row);
  const existing = await findChild(parentId, name);
  if (!existing) return createTextFile(parentId, name, nextCsv);
  const currentCsv = await downloadDriveText(existing.id).catch(() => "");
  const content = currentCsv.trim() ? upsertCsvRecord(currentCsv, row) : nextCsv;
  return updateDriveFileContent(existing.id, content, "text/csv");
}

function manifestFiles(fileManifest: unknown) {
  if (!fileManifest || typeof fileManifest !== "object" || !("files" in fileManifest)) return [];
  const files = (fileManifest as { files?: unknown }).files;
  return Array.isArray(files) ? files.filter((file): file is string => typeof file === "string") : [];
}

export async function ensureAssignmentDriveManifest(assignment: AssignmentDriveInput) {
  const assignmentFolder = await ensureDriveFolderPath(assignment.folder_path);
  const createdFiles: DriveFile[] = [];
  const createdFolders: DriveFile[] = [];
  const files = manifestFiles(assignment.file_manifest);

  for (const filePath of files) {
    const relativePath = filePath.replace(new RegExp(`^${assignment.folder_path}/?`), "");
    const parts = relativePath.split("/").filter(Boolean);
    if (!parts.length) continue;
    const isFolder = filePath.endsWith("/");
    const parentParts = isFolder ? parts : parts.slice(0, -1);
    const parent = parentParts.length ? await ensureDriveFolderPath(`${assignment.folder_path}/${parentParts.join("/")}`) : assignmentFolder;
    if (isFolder) {
      createdFolders.push(parent);
      continue;
    }
    const fileName = parts.at(-1)!;
    createdFiles.push(await createTextFile(parent.id, fileName, csvTemplate(assignment.stage, fileName, assignment)));
  }

  return {
    folderId: assignmentFolder.id,
    folderUrl: assignmentFolder.webViewLink,
    files: createdFiles,
    folders: createdFolders
  };
}

function csvEscape(value: unknown) {
  const valueText = value == null ? "" : String(value);
  return /[",\r\n]/.test(valueText) ? '"' + valueText.replace(/"/g, '""') + '"' : valueText;
}

export function recordsToCsv(rows: Record<string, unknown>[], preferredHeaders?: string[]) {
  const headers = preferredHeaders?.length
    ? preferredHeaders
    : Array.from(rows.reduce((set, row) => {
      Object.keys(row).forEach((key) => set.add(key));
      return set;
    }, new Set<string>()));
  return [headers.join(","), ...rows.map((row) => headers.map((key) => csvEscape(row[key])).join(","))].join("\n") + "\n";
}

function recordToCsv(row: Record<string, unknown>) {
  return recordsToCsv([row]);
}

function safeDriveSegment(value: string) {
  return value
    .trim()
    .replace(/[\/:*?"<>|#%{}~&]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function rawSourceDriveFolder(sourceId: string, sourceName?: string | null) {
  const cleanSourceId = safeDriveSegment(sourceId || "SRC_UNKNOWN");
  const cleanSourceName = safeDriveSegment(sourceName || "");
  return cleanSourceName ? `${cleanSourceId}_${cleanSourceName}` : cleanSourceId;
}

export function rawDriveBasePath(sourceId: string, month: string, sourceName?: string | null) {
  return `02_Raw_Data/${rawSourceDriveFolder(sourceId, sourceName)}/${month}`;
}

export async function ensureCollectionRawDriveStructure(input: { sourceId: string; month: string; sourceName?: string | null }) {
  const basePath = rawDriveBasePath(input.sourceId, input.month, input.sourceName);
  const metadataFolder = await ensureDriveFolderPath(`${basePath}/metadata`);
  const htmlFolder = await ensureDriveFolderPath(`${basePath}/html`);
  const imagesFolder = await ensureDriveFolderPath(`${basePath}/images`);
  const logsFolder = await ensureDriveFolderPath(`${basePath}/logs`);
  const masterFolder = await ensureDriveFolderPath("02_Raw_Data/Master_Manifests");

  await withDriveManifestLock(`source:${input.sourceId}:${input.month}`, async () => {
    await createDriveFile(metadataFolder.id, `articles_raw_${input.sourceId}_${input.month}.csv`, recordsToCsv([], [...DATASET_SCHEMA.articlesRaw]));
    await createDriveFile(metadataFolder.id, `image_manifest_${input.sourceId}_${input.month}.csv`, recordsToCsv([], [...DATASET_SCHEMA.imageManifest]));
    await createDriveFile(logsFolder.id, `crawl_log_${input.sourceId}_${input.month}.csv`, recordsToCsv([], [...DATASET_SCHEMA.crawlLog]));
  });
  await withDriveManifestLock("master", async () => {
    await createDriveFile(masterFolder.id, "articles_raw_master.csv", recordsToCsv([], [...DATASET_SCHEMA.articlesRaw]));
    await createDriveFile(masterFolder.id, "image_manifest_master.csv", recordsToCsv([], [...DATASET_SCHEMA.imageManifest]));
    await createDriveFile(masterFolder.id, "crawl_log_master.csv", recordsToCsv([], [...DATASET_SCHEMA.crawlLog]));
  });

  return { basePath, metadataFolder, htmlFolder, imagesFolder, logsFolder, masterFolder };
}

export async function uploadCollectionRawToDrive(input: CollectionDriveSnapshotInput) {
  const { basePath, metadataFolder, htmlFolder, imagesFolder, logsFolder, masterFolder } = await ensureCollectionRawDriveStructure(input);
  const files: DriveFile[] = [];

  if (!input.htmlContent?.length) throw new Error("Thiếu HTML gốc để lưu lên Drive.");
  if (!input.imageUpload?.base64) throw new Error("Thiếu file ảnh gốc để lưu lên Drive.");

  files.push(await createDriveFile(htmlFolder.id, input.htmlFileName, input.htmlContent, "application/gzip"));
  files.push(await createDriveFile(imagesFolder.id, input.imageFileName, Buffer.from(input.imageUpload.base64, "base64"), input.imageUpload.mimeType || "application/octet-stream"));
  await withDriveManifestLock(`source:${input.sourceId}:${input.month}`, async () => {
    files.push(await appendCsvFile(metadataFolder.id, `articles_raw_${input.sourceId}_${input.month}.csv`, input.rows.articlesRaw));
    files.push(await appendCsvFile(metadataFolder.id, `image_manifest_${input.sourceId}_${input.month}.csv`, input.rows.imageManifest));
    files.push(await appendCsvFile(logsFolder.id, `crawl_log_${input.sourceId}_${input.month}.csv`, input.rows.crawlLog));
  });
  await withDriveManifestLock("master", async () => {
    files.push(await appendCsvFile(masterFolder.id, "articles_raw_master.csv", input.rows.articlesRaw));
    files.push(await appendCsvFile(masterFolder.id, "image_manifest_master.csv", input.rows.imageManifest));
    files.push(await appendCsvFile(masterFolder.id, "crawl_log_master.csv", input.rows.crawlLog));
  });

  return { basePath, metadataFolder, htmlFolder, imagesFolder, logsFolder, masterFolder, files };
}

export async function syncCollectionRawToDrive(input: CollectionRawDriveSyncInput) {
  const { basePath, metadataFolder, htmlFolder, imagesFolder, logsFolder, masterFolder } = await ensureCollectionRawDriveStructure(input);
  const timestamp = new Date().toISOString().replaceAll("-", "").replaceAll(":", "").replaceAll(".", "").replaceAll("T", "").replaceAll("Z", "").slice(0, 17);
  const dateKey = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const backupPath = `00_Project_Management/Migration_Backups/raw_replacements/${dateKey}/${input.rawId}/${timestamp}`;
  const backupFolder = await ensureDriveFolderPath(backupPath);
  const previousImageFileName = input.previousImageFileName || input.imageFileName;
  const previousHtml = await findChild(htmlFolder.id, input.htmlFileName);
  const previousImage = await findChild(imagesFolder.id, previousImageFileName);

  await createDriveFile(backupFolder.id, "backup_before.json", JSON.stringify({
    raw_id: input.rawId,
    backed_up_at: new Date().toISOString(),
    changed_by: input.changedBy,
    change_reason: input.changeReason,
    source_path: basePath,
    previous_html_file_id: previousHtml?.id ?? null,
    previous_image_file_id: previousImage?.id ?? null,
    data: input.backup
  }, null, 2), "application/json");
  if (previousHtml) await copyDriveFile(previousHtml.id, backupFolder.id, input.htmlFileName);
  if (previousImage) await copyDriveFile(previousImage.id, backupFolder.id, previousImageFileName);

  const csvTargets = [
    { parentId: metadataFolder.id, name: `articles_raw_${input.sourceId}_${input.month}.csv`, row: input.rows.articlesRaw },
    { parentId: metadataFolder.id, name: `image_manifest_${input.sourceId}_${input.month}.csv`, row: input.rows.imageManifest },
    { parentId: logsFolder.id, name: `crawl_log_${input.sourceId}_${input.month}.csv`, row: input.rows.crawlLog },
    { parentId: masterFolder.id, name: "articles_raw_master.csv", row: input.rows.articlesRaw },
    { parentId: masterFolder.id, name: "image_manifest_master.csv", row: input.rows.imageManifest },
    { parentId: masterFolder.id, name: "crawl_log_master.csv", row: input.rows.crawlLog }
  ];
  const snapshots: Array<{ file: DriveFile | null; parentId: string; name: string; mimeType: string; content: Buffer }> = [];
  const touched: Array<{ fileId: string; parentId: string; name: string; existed: boolean }> = [];
  let previousImageMoved = false;

  try {
    for (const target of csvTargets) {
      const file = await findChild(target.parentId, target.name);
      const currentCsv = file ? await downloadDriveText(file.id) : "";
      snapshots.push({ file, parentId: target.parentId, name: target.name, mimeType: "text/csv", content: Buffer.from(currentCsv, "utf8") });
      const nextCsv = currentCsv.trim() ? upsertCsvRecord(currentCsv, target.row) : recordToCsv(target.row);
      const updated = file
        ? await updateDriveFileContent(file.id, nextCsv, "text/csv")
        : await createDriveFile(target.parentId, target.name, nextCsv, "text/csv");
      touched.push({ fileId: updated.id, parentId: target.parentId, name: target.name, existed: Boolean(file) });
    }

    if (input.htmlContent?.length) {
      const file = await findChild(htmlFolder.id, input.htmlFileName);
      const content = file ? await driveBufferFetch(`${DRIVE_API_BASE}/files/${file.id}?alt=media&supportsAllDrives=true`) : Buffer.alloc(0);
      snapshots.push({ file, parentId: htmlFolder.id, name: input.htmlFileName, mimeType: "application/gzip", content });
      const updated = file
        ? await updateDriveFileBuffer(file.id, input.htmlContent, "application/gzip")
        : await createDriveFile(htmlFolder.id, input.htmlFileName, input.htmlContent, "application/gzip");
      touched.push({ fileId: updated.id, parentId: htmlFolder.id, name: input.htmlFileName, existed: Boolean(file) });
    }

    if (input.imageUpload?.base64) {
      const file = await findChild(imagesFolder.id, input.imageFileName);
      const content = file ? await driveBufferFetch(`${DRIVE_API_BASE}/files/${file.id}?alt=media&supportsAllDrives=true`) : Buffer.alloc(0);
      snapshots.push({ file, parentId: imagesFolder.id, name: input.imageFileName, mimeType: input.imageUpload.mimeType || "application/octet-stream", content });
      const imageBuffer = Buffer.from(input.imageUpload.base64, "base64");
      const updated = file
        ? await updateDriveFileBuffer(file.id, imageBuffer, input.imageUpload.mimeType || "application/octet-stream")
        : await createDriveFile(imagesFolder.id, input.imageFileName, imageBuffer, input.imageUpload.mimeType || "application/octet-stream");
      touched.push({ fileId: updated.id, parentId: imagesFolder.id, name: input.imageFileName, existed: Boolean(file) });
      if (previousImage && previousImageFileName !== input.imageFileName) {
        await moveDriveFile(previousImage.id, imagesFolder.id, backupFolder.id, `archived_${previousImageFileName}`);
        previousImageMoved = true;
      }
    }
  } catch (error) {
    for (const snapshot of snapshots.reverse()) {
      try {
        const touchedFile = touched.find((item) => item.parentId === snapshot.parentId && item.name === snapshot.name);
        if (snapshot.file) await updateDriveFileBuffer(snapshot.file.id, snapshot.content, snapshot.mimeType);
        else if (touchedFile && !touchedFile.existed) await moveDriveFile(touchedFile.fileId, snapshot.parentId, backupFolder.id, `rollback_${snapshot.name}`);
      } catch {}
    }
    if (previousImageMoved && previousImage) await moveDriveFile(previousImage.id, backupFolder.id, imagesFolder.id, previousImageFileName).catch(() => undefined);
    throw error;
  }

  return { basePath, backupPath, backupFolder };
}

export function isGoogleDriveConfigured() {
  return Boolean((hasOAuthSettings() || hasServiceAccountConfig()) && process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID);
}


type ProcessedDriveSnapshotInput = {
  runCode: string;
  sampleId: string;
  rawId: string;
  overallStatus: "VALID" | "REVIEW" | "REJECTED";
  processedRow: Record<string, unknown>;
  annotationReadyRow?: Record<string, unknown> | null;
  issueRow?: Record<string, unknown> | null;
};

export async function uploadProcessedSampleToDrive(input: ProcessedDriveSnapshotInput) {
  const basePath = "03_Processed_Data";
  const recordsFolder = await ensureDriveFolderPath("03_Processed_Data/03_Text_Processing/normalized_text");
  const annotationReadyFolder = await ensureDriveFolderPath("03_Processed_Data/07_Annotation_Ready/main_batches");
  const reportsFolder = await ensureDriveFolderPath("03_Processed_Data/08_Processing_Reports");
  const files: DriveFile[] = [];

  files.push(await createOrUpdateTextFile(recordsFolder.id, `${input.runCode}_${input.sampleId}_master_processed_v0.1.csv`, recordToCsv(input.processedRow)));

  if (input.overallStatus === "VALID" && input.annotationReadyRow) {
    files.push(await createOrUpdateTextFile(annotationReadyFolder.id, `${input.runCode}_${input.sampleId}_master_annotation_ready.csv`, recordToCsv(input.annotationReadyRow)));
  }

  if (input.overallStatus !== "VALID" && input.issueRow) {
    const reportName = input.overallStatus === "REJECTED" ? `${input.runCode}_${input.rawId}_Rejection_Report.csv` : `${input.runCode}_${input.rawId}_processing_issue_log.csv`;
    files.push(await createOrUpdateTextFile(reportsFolder.id, reportName, recordToCsv(input.issueRow)));
  }

  return { basePath, recordsFolder, annotationReadyFolder, reportsFolder, files };
}


type ProcessingInputSnapshotDriveInput = {
  runCode: string;
  snapshotName: string;
  snapshotRow: Record<string, unknown>;
  articlesRawRows: Record<string, unknown>[];
  imageManifestRows: Record<string, unknown>[];
  crawlLogRows: Record<string, unknown>[];
};

export async function uploadProcessingInputSnapshotToDrive(input: ProcessingInputSnapshotDriveInput) {
  const basePath = `03_Processed_Data/01_Input_Snapshots/${input.snapshotName}`;
  const folder = await ensureDriveFolderPath(basePath);
  const files: DriveFile[] = [];
  files.push(await createOrUpdateTextFile(folder.id, "raw_snapshot_manifest.csv", recordsToCsv([input.snapshotRow])));
  files.push(await createOrUpdateTextFile(folder.id, "articles_raw_snapshot.csv", recordsToCsv(input.articlesRawRows)));
  files.push(await createOrUpdateTextFile(folder.id, "image_manifest_snapshot.csv", recordsToCsv(input.imageManifestRows)));
  files.push(await createOrUpdateTextFile(folder.id, "crawl_log_snapshot.csv", recordsToCsv(input.crawlLogRows)));
  files.push(await createOrUpdateTextFile(folder.id, "README.md", `# ${input.snapshotName}\n\nProcessing run: ${input.runCode}\nCreated at: ${new Date().toISOString()}\n\nThis folder freezes raw manifests before processing. Raw data must not be edited in place after this snapshot.\n`, "text/markdown"));
  return { basePath, folder, files };
}

type ProcessingBatchDriveInput = {
  runCode: string;
  processingVersion: string;
  processedRows: Record<string, unknown>[];
  annotationReadyRows: Record<string, unknown>[];
  hiddenMetadataRows: Record<string, unknown>[];
  rejectedRows: Record<string, unknown>[];
  reviewRows: Record<string, unknown>[];
  imageManifestRows: Record<string, unknown>[];
  duplicateRows: Record<string, unknown>[];
  eventRows: Record<string, unknown>[];
  summaryRows: Record<string, unknown>[];
};

export async function uploadProcessingBatchOutputsToDrive(input: ProcessingBatchDriveInput) {
  const schemaValidFolder = await ensureDriveFolderPath("03_Processed_Data/02_Schema_Validation/valid_records");
  const schemaInvalidFolder = await ensureDriveFolderPath("03_Processed_Data/02_Schema_Validation/invalid_records");
  const schemaReportsFolder = await ensureDriveFolderPath("03_Processed_Data/02_Schema_Validation/schema_reports");
  const textFolder = await ensureDriveFolderPath("03_Processed_Data/03_Text_Processing/normalized_text");
  const textReportsFolder = await ensureDriveFolderPath("03_Processed_Data/03_Text_Processing/text_quality_reports");
  const dedupReportsFolder = await ensureDriveFolderPath("03_Processed_Data/04_Deduplication/dedup_reports");
  const duplicateClustersFolder = await ensureDriveFolderPath("03_Processed_Data/04_Deduplication/duplicate_clusters");
  const imageReportsFolder = await ensureDriveFolderPath("03_Processed_Data/05_Image_Processing/image_reports");
  const eventFolder = await ensureDriveFolderPath("03_Processed_Data/06_Event_Clustering");
  const annotationReadyFolder = await ensureDriveFolderPath("03_Processed_Data/07_Annotation_Ready");
  const mainBatchFolder = await ensureDriveFolderPath("03_Processed_Data/07_Annotation_Ready/main_batches");
  const hiddenMetadataFolder = await ensureDriveFolderPath("03_Processed_Data/07_Annotation_Ready/hidden_metadata");
  const reportsFolder = await ensureDriveFolderPath("03_Processed_Data/08_Processing_Reports");
  const archiveFolder = await ensureDriveFolderPath("03_Processed_Data/09_Archive/rejected_records");
  const files: DriveFile[] = [];
  const annotationReadyVersion = input.processingVersion === "v0.1" ? "v0.9" : input.processingVersion;
  const validRows = input.processedRows.filter((row) => row.overall_status === "VALID");
  const invalidRows = input.processedRows.filter((row) => row.overall_status !== "VALID");

  files.push(await createOrUpdateTextFile(schemaValidFolder.id, `${input.runCode}_valid_records.csv`, recordsToCsv(validRows)));
  files.push(await createOrUpdateTextFile(schemaInvalidFolder.id, `${input.runCode}_invalid_records.csv`, recordsToCsv(invalidRows)));
  files.push(await createOrUpdateTextFile(schemaReportsFolder.id, `${input.runCode}_schema_validation_report.csv`, recordsToCsv(input.summaryRows)));
  files.push(await createOrUpdateTextFile(textFolder.id, `${input.runCode}_master_processed_${input.processingVersion}.csv`, recordsToCsv(input.processedRows)));
  files.push(await createOrUpdateTextFile(textReportsFolder.id, `${input.runCode}_text_quality_report.csv`, recordsToCsv(input.reviewRows)));
  files.push(await createOrUpdateTextFile(dedupReportsFolder.id, `${input.runCode}_deduplication_report.csv`, recordsToCsv(input.duplicateRows)));
  files.push(await createOrUpdateTextFile(duplicateClustersFolder.id, `${input.runCode}_duplicate_clusters.csv`, recordsToCsv(input.duplicateRows)));
  files.push(await createOrUpdateTextFile(imageReportsFolder.id, `${input.runCode}_image_manifest_processed.csv`, recordsToCsv(input.imageManifestRows)));
  files.push(await createOrUpdateTextFile(eventFolder.id, `${input.runCode}_event_clusters.csv`, recordsToCsv(input.eventRows)));
  files.push(await createOrUpdateTextFile(annotationReadyFolder.id, `${input.runCode}_master_annotation_ready_${annotationReadyVersion}.csv`, recordsToCsv(input.annotationReadyRows, ["sample_id", "headline_annotation", "batch_id", "annotation_status"])));
  files.push(await createOrUpdateTextFile(mainBatchFolder.id, `${input.runCode}_annotation_batch.csv`, recordsToCsv(input.annotationReadyRows, ["sample_id", "headline_annotation", "batch_id", "annotation_status"])));
  files.push(await createOrUpdateTextFile(hiddenMetadataFolder.id, `${input.runCode}_annotation_hidden_metadata.csv`, recordsToCsv(input.hiddenMetadataRows)));
  files.push(await createOrUpdateTextFile(reportsFolder.id, `${input.runCode}_Processing_Summary.csv`, recordsToCsv(input.summaryRows)));
  files.push(await createOrUpdateTextFile(reportsFolder.id, `${input.runCode}_Processing_Issue_Log.csv`, recordsToCsv(input.reviewRows)));
  files.push(await createOrUpdateTextFile(reportsFolder.id, `${input.runCode}_Rejection_Report.csv`, recordsToCsv(input.rejectedRows)));
  files.push(await createOrUpdateTextFile(reportsFolder.id, `${input.runCode}_Data_Statistics.csv`, recordsToCsv(input.summaryRows)));
  files.push(await createOrUpdateTextFile(archiveFolder.id, `${input.runCode}_rejected_records.csv`, recordsToCsv(input.rejectedRows)));

  return { basePath: "03_Processed_Data", files };
}

type AnnotationWorkspaceDriveInput = {
  annotationBatchId: string;
  annotatorCode: string;
  assignmentRows: Record<string, unknown>[];
  draftRows: Record<string, unknown>[];
  submissionRows: Record<string, unknown>[];
  decisionRows: Record<string, unknown>[];
};

export async function uploadAnnotationWorkspaceToDrive(input: AnnotationWorkspaceDriveInput) {
  const batchSegment = safeDriveSegment(input.annotationBatchId) || "UNASSIGNED_BATCH";
  const annotatorSegment = safeDriveSegment(input.annotatorCode) || "UNKNOWN_ANNOTATOR";
  const basePath = `04_Annotation/${batchSegment}/${annotatorSegment}`;
  const folder = await ensureDriveFolderPath(basePath);
  const files = await Promise.all([
    createOrUpdateTextFile(folder.id, "annotation_assignments.csv", recordsToCsv(input.assignmentRows, [
      "assignment_id", "sample_id", "headline_annotation", "assigned_annotator_id", "annotation_batch_id", "status", "assigned_at", "due_at", "submitted_at", "note"
    ])),
    createOrUpdateTextFile(folder.id, "annotation_drafts.csv", recordsToCsv(input.draftRows, [
      "assignment_id", "sample_id", "annotator_id", "clickbait_label", "HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI", "clickbait_evidence", "strategy_evidence", "confidence", "needs_review", "annotation_note", "updated_at"
    ])),
    createOrUpdateTextFile(folder.id, "annotation_submissions.csv", recordsToCsv(input.submissionRows, [
      "assignment_id", "sample_id", "annotator_id", "clickbait_label", "HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI", "clickbait_evidence", "strategy_evidence", "confidence", "needs_review", "submitted_at", "status", "annotation_note"
    ])),
    createOrUpdateTextFile(folder.id, "annotation_decision_log.csv", recordsToCsv(input.decisionRows, [
      "decision_id", "headline_example", "disputed_labels", "final_decision", "reason", "guideline_section", "decision_date", "approved_by", "created_at"
    ]))
  ]);
  return { basePath, folder, files };
}

type FinalDatasetDriveInput = {
  version: string;
  records: Record<string, unknown>[];
  generatedBy: string;
};

type QualityControlDriveInput = {
  sampleRows: Record<string, unknown>[];
  annotatorRows: Record<string, unknown>[];
  distributionRows: Record<string, unknown>[];
  issueRows: Record<string, unknown>[];
  checklistRows: Record<string, unknown>[];
};

export async function uploadQualityControlReportsToDrive(input: QualityControlDriveInput) {
  const agreementFolder = await ensureDriveFolderPath("05_Quality_Control/Agreement_Reports");
  const annotatorFolder = await ensureDriveFolderPath("05_Quality_Control/Annotator_Reports");
  const distributionFolder = await ensureDriveFolderPath("05_Quality_Control/Label_Distribution");
  const auditFolder = await ensureDriveFolderPath("05_Quality_Control/Data_Audit");
  const rootFolder = await ensureDriveFolderPath("05_Quality_Control");
  const files = await Promise.all([
    createOrUpdateTextFile(agreementFolder.id, "qc_sample_status.csv", recordsToCsv(input.sampleRows)),
    createOrUpdateTextFile(annotatorFolder.id, "annotator_report.csv", recordsToCsv(input.annotatorRows)),
    createOrUpdateTextFile(distributionFolder.id, "label_distribution.csv", recordsToCsv(input.distributionRows)),
    createOrUpdateTextFile(auditFolder.id, "qc_validation_issues.csv", recordsToCsv(input.issueRows)),
    createOrUpdateTextFile(rootFolder.id, "Final_QC_Checklist.csv", recordsToCsv(input.checklistRows))
  ]);
  return { basePath: "05_Quality_Control", files };
}

export async function uploadFinalDatasetToDrive(input: FinalDatasetDriveInput) {
  const finalFolder = await ensureDriveFolderPath("06_Final_Dataset");
  const imageFolder = await ensureDriveFolderPath("06_Final_Dataset/Images");
  const reportsFolder = await ensureDriveFolderPath("06_Final_Dataset/Reports");
  const files: DriveFile[] = [];
  const datasetName = `ViClickStance_${input.version}.csv`;
  const datasetHeaders = ["version", "sample_id", "source", "category", "url", "publish_datetime", "headline_raw", "headline_clean", "lead", "thumbnail_url", "image_path", "crawl_datetime", "image_status", "duplicate_status", "clickbait_label", "HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI", "evidence_spans", "annotator_id", "annotation_note"];
  files.push(await createTextFile(finalFolder.id, datasetName, recordsToCsv(input.records, datasetHeaders)));

  const categories = input.records.reduce((counts, row) => {
    const key = String(row.category ?? "UNKNOWN");
    counts[key] = Number(counts[key] ?? 0) + 1;
    return counts;
  }, {} as Record<string, number>);
  const statsRows = [
    { metric: "total_records", value: input.records.length },
    ...Object.entries(categories).map(([category, count]) => ({ metric: `category_${category}`, value: count }))
  ];
  files.push(await createTextFile(finalFolder.id, "Dataset_Statistics.csv", recordsToCsv(statsRows)));
  files.push(await createTextFile(finalFolder.id, "Data_Dictionary.csv", recordsToCsv(datasetHeaders.map((field) => ({ field, description: "" })))));
  files.push(await createDriveFile(reportsFolder.id, "Changelog.md", `# ViClickStance ${input.version}\n\n- Generated at: ${new Date().toISOString()}\n- Generated by: ${input.generatedBy}\n- Records: ${input.records.length}\n`, "text/markdown"));

  return { basePath: "06_Final_Dataset", finalFolder, imageFolder, reportsFolder, files };
}
export async function trashDriveFile(fileId: string) {
  if (!fileId) return null;
  return driveFetch<DriveFile>(`${DRIVE_API_BASE}/files/${fileId}?fields=id,name,trashed&supportsAllDrives=true`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true })
  });
}
export async function uploadDeletedBatchBackupToDrive(input: {
  batchCode: string;
  deletedBy: string;
  retentionDays: number;
  backup: Record<string, unknown>;
}) {
  const deletedAt = new Date();
  const dateKey = deletedAt.toISOString().slice(0, 19).replaceAll(":", "").replace("T", "_");
  const folder = await ensureDriveFolderPath(`07_Archive/Deleted_Batches/${input.batchCode}_${dateKey}`);
  const expiresAt = new Date(deletedAt.getTime() + input.retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const manifest = {
    batch_code: input.batchCode,
    deleted_by: input.deletedBy,
    deleted_at: deletedAt.toISOString(),
    retention_days: input.retentionDays,
    expires_at: expiresAt,
    note: "Force-delete backup. Keep until expires_at, then review before permanent removal."
  };
  const files = [
    await createDriveFile(folder.id, "backup_manifest.json", JSON.stringify(manifest, null, 2), "application/json"),
    await createDriveFile(folder.id, "batch_backup.json", JSON.stringify(input.backup, null, 2), "application/json")
  ];
  return { folder, files, manifest };
}


