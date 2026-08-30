import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const apply = process.argv.includes("--apply");
const staleRuns = [
  "PROC_COL_SRC01_202508_BUSINESS_B02_R01",
  "PROC_COL_SRC01_202508_EDUCATION_B02_R01",
  "PROC_COL_SRC01_202508_ENTERTAINMENT_B02_R01",
  "PROC_COL_SRC01_202508_HEALTH_B02_R01",
  "PROC_COL_SRC01_202508_NEWS_SOCIETY_B01_R01",
  "PROC_COL_SRC02_202508_EDUCATION_B03_R01"
];
const duplicateOutputRun = "PROC_COL_SRC01_202508_SPORTS_B03_R01";
const rejectedSamples = ["VCS7331165", "VCS7102947", "VCS2963118", "VCS8728565", "VCS0325328"];
const duplicateSnapshots = ["raw_snapshot_v1.0_20260825_R08", "raw_snapshot_v1.0_20260824_R03", "raw_snapshot_v1.0_20260826_R07"];
const requiredSnapshotFiles = ["raw_snapshot_manifest.csv", "articles_raw_snapshot.csv", "image_manifest_snapshot.csv", "crawl_log_snapshot.csv", "README.md"];

function loadEnv(filePath) {
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value.replaceAll("\\n", "\n");
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error("Thiếu biến môi trường " + name + ".");
  return value;
}

function timestampKey() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function recordsToCsv(records, headers = records.length ? Object.keys(records[0]) : []) {
  return [headers.map(csvCell).join(","), ...records.map((row) => headers.map((header) => csvCell(row[header])).join(","))].join("\n") + "\n";
}

loadEnv(".env.local");
const supabase = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const supabaseAnon = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const rootFolderId = requiredEnv("GOOGLE_DRIVE_ROOT_FOLDER_ID");
const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://viclickstance.vercel.app";
let cachedAccessToken = "";
let accessTokenExpiresAt = 0;

async function getAccessToken() {
  if (cachedAccessToken && accessTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: requiredEnv("GOOGLE_OAUTH_CLIENT_ID"), client_secret: requiredEnv("GOOGLE_OAUTH_CLIENT_SECRET"), refresh_token: requiredEnv("GOOGLE_OAUTH_REFRESH_TOKEN"), grant_type: "refresh_token" })
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description || payload.error || "Không lấy được Google access token.");
  cachedAccessToken = payload.access_token;
  accessTokenExpiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
  return cachedAccessToken;
}

async function driveResponse(url, init = {}) {
  const token = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: "Bearer " + token, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error("Drive " + response.status + ": " + await response.text());
  return response;
}

async function driveJson(url, init = {}) {
  return (await driveResponse(url, init)).json();
}

function escapeDriveQuery(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

async function listChildren(parentId) {
  const files = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({ q: "'" + escapeDriveQuery(parentId) + "' in parents and trashed = false", fields: "nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,parents)", pageSize: "1000", supportsAllDrives: "true", includeItemsFromAllDrives: "true", orderBy: "folder,name" });
    if (pageToken) params.set("pageToken", pageToken);
    const payload = await driveJson(DRIVE_API_BASE + "/files?" + params.toString());
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function ensureFolderPath(drivePath) {
  let parentId = rootFolderId;
  let current = null;
  for (const part of drivePath.split("/").filter(Boolean)) {
    const children = await listChildren(parentId);
    current = children.find((file) => file.name === part && file.mimeType === FOLDER_MIME) ?? null;
    if (!current) current = await driveJson(DRIVE_API_BASE + "/files?fields=id,name,mimeType,parents&supportsAllDrives=true", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: part, mimeType: FOLDER_MIME, parents: [parentId] }) });
    parentId = current.id;
  }
  return current;
}

async function findFoldersAtPath(drivePath) {
  const parts = drivePath.split("/").filter(Boolean);
  let parents = [{ id: rootFolderId }];
  for (const part of parts) {
    const next = [];
    for (const parent of parents) next.push(...(await listChildren(parent.id)).filter((file) => file.name === part && file.mimeType === FOLDER_MIME));
    parents = next;
    if (!parents.length) break;
  }
  return parents;
}

async function createTextFile(parentId, name, content, mimeType = "application/json") {
  const boundary = "viclickstance-" + crypto.randomUUID();
  const metadata = JSON.stringify({ name, parents: [parentId], mimeType });
  const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + metadata + "\r\n--" + boundary + "\r\nContent-Type: " + mimeType + "; charset=UTF-8\r\n\r\n" + content + "\r\n--" + boundary + "--";
  return driveJson(DRIVE_UPLOAD_BASE + "/files?uploadType=multipart&fields=id,name,size&supportsAllDrives=true", { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body });
}

async function updateTextFile(fileId, content, mimeType = "text/csv") {
  return driveJson(DRIVE_UPLOAD_BASE + "/files/" + fileId + "?uploadType=media&fields=id,name,size,modifiedTime&supportsAllDrives=true", { method: "PATCH", headers: { "Content-Type": mimeType + "; charset=UTF-8" }, body: content });
}

async function moveFile(file, destinationId, nextName) {
  const removeParents = (file.parents ?? []).join(",");
  const params = new URLSearchParams({ addParents: destinationId, removeParents, supportsAllDrives: "true", fields: "id,name,parents,modifiedTime" });
  return driveJson(DRIVE_API_BASE + "/files/" + file.id + "?" + params.toString(), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(nextName ? { name: nextName } : {}) });
}

async function copyFile(file, destinationId, nextName) {
  return driveJson(DRIVE_API_BASE + "/files/" + file.id + "/copy?fields=id,name,size&supportsAllDrives=true", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nextName || file.name, parents: [destinationId] }) });
}

async function walkFolder(folderId, currentPath = "") {
  const rows = [];
  for (const child of await listChildren(folderId)) {
    const childPath = currentPath ? currentPath + "/" + child.name : child.name;
    rows.push({ ...child, path: childPath });
    if (child.mimeType === FOLDER_MIME) rows.push(...await walkFolder(child.id, childPath));
  }
  return rows;
}

async function queryAll(table, columns = "*") {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(table + ": " + error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

async function mapConcurrent(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));
  return results;
}

async function api(pathname, token, body) {
  const response = await fetch(appUrl + pathname, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) throw new Error(pathname + ": " + (payload.message || response.status));
  return payload;
}

function expectedOutputPaths(runCode, processingVersion = "v0.1") {
  return new Set([
    "02_Schema_Validation/valid_records/" + runCode + "_valid_records.csv",
    "02_Schema_Validation/invalid_records/" + runCode + "_invalid_records.csv",
    "02_Schema_Validation/schema_reports/" + runCode + "_schema_validation_report.csv",
    "03_Text_Processing/normalized_text/" + runCode + "_master_processed_" + processingVersion + ".csv",
    "03_Text_Processing/text_quality_reports/" + runCode + "_text_quality_report.csv",
    "04_Deduplication/dedup_reports/" + runCode + "_deduplication_report.csv",
    "04_Deduplication/duplicate_clusters/" + runCode + "_duplicate_clusters.csv",
    "05_Image_Processing/image_reports/" + runCode + "_image_manifest_processed.csv",
    "06_Event_Clustering/" + runCode + "_event_clusters.csv",
    "07_Annotation_Ready/" + runCode + "_master_annotation_ready_v0.9.csv",
    "07_Annotation_Ready/main_batches/" + runCode + "_annotation_batch.csv",
    "07_Annotation_Ready/hidden_metadata/" + runCode + "_annotation_hidden_metadata.csv",
    "08_Processing_Reports/" + runCode + "_Processing_Summary.csv",
    "08_Processing_Reports/" + runCode + "_Processing_Issue_Log.csv",
    "08_Processing_Reports/" + runCode + "_Rejection_Report.csv",
    "08_Processing_Reports/" + runCode + "_Data_Statistics.csv",
    "09_Archive/rejected_records/" + runCode + "_rejected_records.csv"
  ]);
}

async function buildBackup() {
  const tables = ["processed_samples", "processing_runs", "processing_run_raw_items", "raw_snapshots", "annotation_batches", "annotation_assignments", "annotation_drafts", "annotation_submissions", "qc_reviews", "conflict_cases", "adjudication_decisions", "final_dataset_records"];
  const all = Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await queryAll(table)])));
  const runIds = new Set(all.processing_runs.filter((row) => staleRuns.includes(row.run_code) || row.run_code === duplicateOutputRun).map((row) => row.id));
  const assignmentIds = new Set(all.annotation_assignments.filter((row) => rejectedSamples.includes(row.sample_id)).map((row) => row.id));
  const backup = {
    generated_at: new Date().toISOString(),
    rejected_samples: all.processed_samples.filter((row) => rejectedSamples.includes(row.sample_id)),
    processing_runs: all.processing_runs.filter((row) => runIds.has(row.id)),
    processing_run_raw_items: all.processing_run_raw_items.filter((row) => runIds.has(row.processing_run_id)),
    raw_snapshots: all.raw_snapshots.filter((row) => duplicateSnapshots.includes(row.snapshot_name) || backupRunSnapshotIds.has(row.id)),
    annotation_batches: all.annotation_batches.filter((row) => all.annotation_assignments.some((assignment) => assignmentIds.has(assignment.id) && assignment.annotation_batch_id === row.annotation_batch_id)),
    annotation_assignments: all.annotation_assignments.filter((row) => assignmentIds.has(row.id)),
    annotation_drafts: all.annotation_drafts.filter((row) => assignmentIds.has(row.assignment_id)),
    annotation_submissions: all.annotation_submissions.filter((row) => assignmentIds.has(row.assignment_id)),
    qc_reviews: all.qc_reviews.filter((row) => rejectedSamples.includes(row.sample_id)),
    conflict_cases: all.conflict_cases.filter((row) => rejectedSamples.includes(row.sample_id)),
    adjudication_decisions: all.adjudication_decisions.filter((row) => all.conflict_cases.some((conflict) => rejectedSamples.includes(conflict.sample_id) && conflict.id === row.conflict_case_id)),
    final_dataset_records: all.final_dataset_records.filter((row) => rejectedSamples.includes(row.sample_id))
  };
  return backup;
}

const allRunsForBackup = await queryAll("processing_runs", "id,run_code,raw_snapshot_id,processing_version");
const backupRunSnapshotIds = new Set(allRunsForBackup.filter((row) => staleRuns.includes(row.run_code) || row.run_code === duplicateOutputRun).map((row) => row.raw_snapshot_id).filter(Boolean));
const backup = await buildBackup();
const stamp = timestampKey();
const localDir = path.resolve("_tmp_maintenance_repair_" + stamp);
fs.mkdirSync(localDir, { recursive: true });
fs.writeFileSync(path.join(localDir, "supabase_before.json"), JSON.stringify(backup, null, 2));

const snapshotParent = (await findFoldersAtPath("03_Processed_Data/01_Input_Snapshots"))[0];
const processedParent = (await findFoldersAtPath("03_Processed_Data"))[0];
if (!snapshotParent || !processedParent) throw new Error("Không tìm thấy cây 03_Processed_Data trên Drive.");
const processedTree = await walkFolder(processedParent.id);
const affectedOutputFiles = processedTree.filter((file) => file.mimeType !== FOLDER_MIME && [...staleRuns, duplicateOutputRun].some((run) => file.name.startsWith(run + "_")));
const snapshotFolderDetails = [];
for (const snapshotName of duplicateSnapshots) {
  const folders = (await listChildren(snapshotParent.id)).filter((file) => file.mimeType === FOLDER_MIME && file.name === snapshotName);
  snapshotFolderDetails.push({ snapshotName, folders: await Promise.all(folders.map(async (folder) => ({ folder, files: await listChildren(folder.id) }))) });
}
fs.writeFileSync(path.join(localDir, "drive_before.json"), JSON.stringify({ affectedOutputFiles, snapshotFolderDetails }, null, 2));

const summary = { apply, localDir, backupPath: null, backedUpDriveFiles: 0, quarantinedAssignments: 0, resubmittedRuns: [], syncedAnnotationWorkspaces: [], archivedOutputFiles: [], archivedSnapshotItems: [], errors: [] };
if (!apply) {
  console.log(JSON.stringify({ ...summary, plan: { affectedOutputFiles: affectedOutputFiles.length, rejectedAssignments: backup.annotation_assignments.length, snapshotFolderGroups: snapshotFolderDetails.map((item) => ({ snapshotName: item.snapshotName, folders: item.folders.length, duplicateFiles: item.folders.reduce((count, folder) => count + requiredSnapshotFiles.filter((name) => folder.files.filter((file) => file.name === name).length > 1).length, 0) })) } }, null, 2));
  process.exit(0);
}

const backupPath = "00_Project_Management/Migration_Backups/maintenance_20260829_" + stamp;
const backupFolder = await ensureFolderPath(backupPath);
summary.backupPath = backupPath;
await createTextFile(backupFolder.id, "supabase_before.json", JSON.stringify(backup, null, 2));
await createTextFile(backupFolder.id, "drive_before.json", JSON.stringify({ affectedOutputFiles, snapshotFolderDetails }, null, 2));
const outputBackupFolder = await ensureFolderPath(backupPath + "/role2_outputs_before");
await mapConcurrent(affectedOutputFiles, 10, async (file) => {
  await copyFile(file, outputBackupFolder.id, file.path.replaceAll("/", "__"));
  summary.backedUpDriveFiles += 1;
});
const snapshotBackupFolder = await ensureFolderPath(backupPath + "/snapshot_duplicates_before");
const snapshotFilesToCopy = snapshotFolderDetails.flatMap((item) => item.folders.flatMap((detail, folderIndex) => detail.files.filter((entry) => entry.mimeType !== FOLDER_MIME).map((file) => ({ item, folderIndex, file }))));
await mapConcurrent(snapshotFilesToCopy, 10, async ({ item, folderIndex, file }) => {
      await copyFile(file, snapshotBackupFolder.id, item.snapshotName + "__folder" + (folderIndex + 1) + "__" + file.name + "__" + file.id);
      summary.backedUpDriveFiles += 1;
});

const quarantineMarker = "maintenance_quarantined=20260829; reason=processed_sample_rejected; preserved_for_audit=true";
for (const assignment of backup.annotation_assignments) {
  const note = String(assignment.assignment_note ?? "");
  const nextNote = note.includes("maintenance_quarantined=20260829") ? note : (note ? note + "\n" : "") + quarantineMarker;
  const { error } = await supabase.from("annotation_assignments").update({ status: "REVIEWED", assignment_note: nextNote }).eq("id", assignment.id);
  if (error) throw new Error("annotation_assignments " + assignment.id + ": " + error.message);
  summary.quarantinedAssignments += 1;
}

const pmPassword = requiredEnv("VCS_PM_PASSWORD");
const { data: pmData, error: pmError } = await supabaseAnon.auth.signInWithPassword({ email: "pm01@vcs.vn", password: pmPassword });
if (pmError || !pmData.session) throw pmError ?? new Error("Không đăng nhập được PM để gọi API đồng bộ.");
const pmToken = pmData.session.access_token;
const maintenanceResponse = await fetch(appUrl + "/api/system/maintenance", { headers: { Authorization: "Bearer " + pmToken } });
const maintenancePayload = await maintenanceResponse.json();
if (!maintenanceResponse.ok || !maintenancePayload.maintenance?.active) throw new Error("Maintenance không còn hoạt động; dừng repair.");

for (const assignment of backup.annotation_assignments) {
  try {
    const result = await api("/api/annotation/drive-sync", pmToken, { assignmentId: assignment.id });
    summary.syncedAnnotationWorkspaces.push({ assignmentId: assignment.id, message: result.message });
  } catch (error) {
    summary.errors.push({ step: "annotation-drive-sync", assignmentId: assignment.id, error: error instanceof Error ? error.message : String(error) });
  }
}

for (const runCode of [...staleRuns, duplicateOutputRun]) {
  try {
    const result = await api("/api/processing/submit-batch", pmToken, { batchId: runCode });
    summary.resubmittedRuns.push({ runCode, message: result.message });
  } catch (error) {
    summary.errors.push({ step: "processing-resubmit", runCode, error: error instanceof Error ? error.message : String(error) });
  }
}

const refreshedTree = await walkFolder(processedParent.id);
const outputArchivePath = "07_Archive/maintenance_20260829_" + stamp + "/role2_duplicate_or_legacy_outputs";
for (const run of backup.processing_runs) {
  const runCode = run.run_code;
  const expected = expectedOutputPaths(runCode, run.processing_version || "v0.1");
  const candidates = refreshedTree.filter((file) => file.mimeType !== FOLDER_MIME && file.name.startsWith(runCode + "_"));
  const groups = new Map();
  for (const file of candidates) {
    const relativePath = file.path.replace(/^03_Processed_Data\//, "");
    const group = groups.get(relativePath) ?? [];
    group.push(file);
    groups.set(relativePath, group);
  }
  for (const [relativePath, files] of groups) {
    const ordered = [...files].sort((left, right) => Date.parse(right.modifiedTime ?? 0) - Date.parse(left.modifiedTime ?? 0));
    const archiveFiles = expected.has(relativePath) ? ordered.slice(1) : ordered;
    for (const file of archiveFiles) {
      const archiveFolder = await ensureFolderPath(outputArchivePath + "/" + runCode);
      const nextName = file.name + "__archived__" + file.id;
      await moveFile(file, archiveFolder.id, nextName);
      summary.archivedOutputFiles.push({ runCode, originalPath: file.path, nextName });
    }
  }
}

const snapshots = await queryAll("raw_snapshots");
const runItems = await queryAll("processing_run_raw_items");
const rawArticles = await queryAll("raw_articles");
const imageManifest = await queryAll("image_manifest");
const crawlLogs = await queryAll("crawl_logs");
for (const item of snapshotFolderDetails) {
  const snapshot = snapshots.find((row) => row.snapshot_name === item.snapshotName);
  if (!snapshot) throw new Error("Không tìm thấy snapshot DB " + item.snapshotName);
  const run = allRunsForBackup.find((row) => row.raw_snapshot_id === snapshot.id);
  const rawIds = runItems.filter((row) => row.processing_run_id === run?.id).sort((left, right) => Number(left.ordinal ?? 0) - Number(right.ordinal ?? 0)).map((row) => row.raw_id);
  const rawRows = rawArticles.filter((row) => rawIds.includes(row.raw_id)).sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  const imageRows = imageManifest.filter((row) => rawIds.includes(row.raw_id)).sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  const logRows = crawlLogs.filter((row) => rawIds.includes(row.raw_id)).sort((left, right) => left.raw_id.localeCompare(right.raw_id));
  const contents = {
    "raw_snapshot_manifest.csv": recordsToCsv([snapshot]),
    "articles_raw_snapshot.csv": recordsToCsv(rawRows),
    "image_manifest_snapshot.csv": recordsToCsv(imageRows),
    "crawl_log_snapshot.csv": recordsToCsv(logRows),
    "README.md": "# " + item.snapshotName + "\n\nProcessing run: " + (run?.run_code ?? run?.id ?? "UNKNOWN") + "\nRepaired at: " + new Date().toISOString() + "\nRepair basis: processing_run_raw_items + Supabase raw manifests.\n\nThis folder freezes raw manifests before processing. Raw data must not be edited in place after this snapshot.\n"
  };
  const folders = (await listChildren(snapshotParent.id)).filter((file) => file.mimeType === FOLDER_MIME && file.name === item.snapshotName).sort((left, right) => Date.parse(left.createdTime ?? 0) - Date.parse(right.createdTime ?? 0));
  if (!folders.length) throw new Error("Không tìm thấy folder snapshot " + item.snapshotName);
  const canonicalFolder = folders[0];
  const archiveFolder = await ensureFolderPath("07_Archive/maintenance_20260829_" + stamp + "/snapshot_duplicates/" + item.snapshotName);
  for (const duplicateFolder of folders.slice(1)) {
    await moveFile(duplicateFolder, archiveFolder.id, duplicateFolder.name + "__archived_folder__" + duplicateFolder.id);
    summary.archivedSnapshotItems.push({ snapshotName: item.snapshotName, type: "folder", id: duplicateFolder.id });
  }
  const canonicalFiles = await listChildren(canonicalFolder.id);
  for (const fileName of requiredSnapshotFiles) {
    const matches = canonicalFiles.filter((file) => file.name === fileName).sort((left, right) => Date.parse(left.createdTime ?? 0) - Date.parse(right.createdTime ?? 0));
    const canonicalFile = matches[0];
    if (canonicalFile) await updateTextFile(canonicalFile.id, contents[fileName], fileName.endsWith(".md") ? "text/markdown" : "text/csv");
    else await createTextFile(canonicalFolder.id, fileName, contents[fileName], fileName.endsWith(".md") ? "text/markdown" : "text/csv");
    for (const duplicateFile of matches.slice(1)) {
      await moveFile(duplicateFile, archiveFolder.id, duplicateFile.name + "__archived_file__" + duplicateFile.id);
      summary.archivedSnapshotItems.push({ snapshotName: item.snapshotName, type: "file", id: duplicateFile.id, name: duplicateFile.name });
    }
  }
}

fs.writeFileSync(path.join(localDir, "repair_summary.json"), JSON.stringify(summary, null, 2));
await createTextFile(backupFolder.id, "repair_summary.json", JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
