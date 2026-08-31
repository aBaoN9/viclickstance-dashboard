import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const maintenancePath = "_system/maintenance";
const repairLockPath = "_system_locks/raw_range_collision_repair_20260831";
const apply = process.argv.includes("--apply");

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
  if (!value) throw new Error(`Thiếu biến môi trường ${name}.`);
  return value;
}

function timestampKey() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function parseRawIdentity(rawId) {
  const match = String(rawId ?? "").match(/^VCS_(SRC\d{2})_(\d{4})(\d{2})_(\d{5})$/);
  if (!match) return null;
  return { sourceId: match[1], month: `${match[2]}-${match[3]}`, sequence: Number(match[4]) };
}

function sourceMonthKey(sourceId, month) {
  return `${sourceId}|${month}`;
}

function stableHash(rows) {
  const normalized = [...rows].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function parseMaintenance(summary) {
  try {
    return JSON.parse(summary || "{}");
  } catch {
    return {};
  }
}

function escapeDriveQuery(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

loadEnv(".env.local");

const supabase = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false }
});
const rootFolderId = requiredEnv("GOOGLE_DRIVE_ROOT_FOLDER_ID");
let cachedAccessToken = "";
let accessTokenExpiresAt = 0;

async function queryAll(table, select = "*") {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(select).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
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
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description || payload.error || "Không lấy được Google access token.");
  cachedAccessToken = payload.access_token;
  accessTokenExpiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
  return cachedAccessToken;
}

async function driveJson(url, init = {}) {
  const token = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error(`Drive ${response.status}: ${await response.text()}`);
  return response.json();
}

async function listChildren(parentId) {
  const files = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(parentId)}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,parents,createdTime,modifiedTime)",
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true"
    });
    if (pageToken) params.set("pageToken", pageToken);
    const payload = await driveJson(`${DRIVE_API_BASE}/files?${params}`);
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function findChildFolder(parentId, name) {
  return (await listChildren(parentId)).find((file) => file.mimeType === FOLDER_MIME && file.name === name) ?? null;
}

async function createFolder(parentId, name) {
  return driveJson(`${DRIVE_API_BASE}/files?supportsAllDrives=true&fields=id,name,mimeType,parents`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] })
  });
}

async function ensureFolderPath(folderPath) {
  let parentId = rootFolderId;
  for (const name of folderPath.split("/").map((part) => part.trim()).filter(Boolean)) {
    const existing = await findChildFolder(parentId, name);
    parentId = existing?.id ?? (await createFolder(parentId, name)).id;
  }
  return parentId;
}

async function createTextFile(parentId, name, content) {
  const boundary = `viclickstance_${crypto.randomUUID()}`;
  const metadata = JSON.stringify({ name, parents: [parentId], mimeType: "application/json" });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  return driveJson(`${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,parents`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body
  });
}

async function findDriveItemsByExactName(name) {
  const params = new URLSearchParams({
    q: `name = '${escapeDriveQuery(name)}' and trashed = false`,
    fields: "files(id,name,mimeType,parents,createdTime,modifiedTime)",
    pageSize: "1000",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true"
  });
  return (await driveJson(`${DRIVE_API_BASE}/files?${params}`)).files ?? [];
}

async function assertMaintenanceActive() {
  const { data, error } = await supabase.from("guideline_documents").select("status,summary").eq("storage_path", maintenancePath).maybeSingle();
  if (error) throw error;
  const summary = parseMaintenance(data?.summary);
  if (data?.status !== "active" || !summary.active || !summary.endsAt || Date.parse(summary.endsAt) <= Date.now()) {
    throw new Error("Maintenance không hoạt động; từ chối sửa dữ liệu.");
  }
  return summary;
}

async function acquireRepairLock() {
  const token = crypto.randomUUID();
  const { error } = await supabase.from("guideline_documents").insert({
    title: "System lock: raw range collision repair",
    document_type: "system_lock",
    version: token,
    storage_path: repairLockPath,
    summary: JSON.stringify({ acquiredAt: new Date().toISOString(), pid: process.pid }),
    status: "active"
  });
  if (error) throw new Error(error.code === "23505" ? "Đã có một tiến trình repair range đang chạy." : error.message);
  return async () => {
    await supabase.from("guideline_documents").delete().eq("storage_path", repairLockPath).eq("version", token);
  };
}

async function loadState() {
  const [batches, raws, sources] = await Promise.all([
    queryAll("collection_batches", "crawl_batch_id,project_batch_id,source_id,batch_month,project_category,target_count,next_sequence,assignee_code,status,batch_note,range_start,range_end,created_at,updated_at"),
    queryAll("raw_articles", "raw_id,source_id,crawl_batch_id,created_at,updated_at"),
    queryAll("official_sources", "source_id,source_name,source_domain,is_active")
  ]);
  return { batches, raws, sources };
}

function buildRepairPlan(state) {
  const activeSources = new Set(state.sources.filter((source) => source.is_active).map((source) => source.source_id));
  const rawsBySourceMonth = new Map();
  const rawCountByBatch = new Map();
  for (const raw of state.raws) {
    rawCountByBatch.set(raw.crawl_batch_id, (rawCountByBatch.get(raw.crawl_batch_id) ?? 0) + 1);
    const identity = parseRawIdentity(raw.raw_id);
    if (!identity) continue;
    const key = sourceMonthKey(identity.sourceId, identity.month);
    const entries = rawsBySourceMonth.get(key) ?? [];
    entries.push({ ...raw, sequence: identity.sequence });
    rawsBySourceMonth.set(key, entries);
  }

  const collisions = [];
  for (const batch of state.batches) {
    if (!Number.isInteger(batch.range_start) || !Number.isInteger(batch.range_end)) continue;
    const key = sourceMonthKey(batch.source_id, batch.batch_month);
    const foreignRaw = (rawsBySourceMonth.get(key) ?? []).filter((raw) => raw.sequence >= batch.range_start && raw.sequence <= batch.range_end && raw.crawl_batch_id !== batch.crawl_batch_id);
    if (!foreignRaw.length) continue;
    collisions.push({
      batch,
      activeSource: activeSources.has(batch.source_id),
      ownRawCount: rawCountByBatch.get(batch.crawl_batch_id) ?? 0,
      foreignRaw: foreignRaw.map((raw) => ({ raw_id: raw.raw_id, owner_batch_id: raw.crawl_batch_id }))
    });
  }

  const eligible = collisions.filter((item) => item.batch.status === "OPEN" && item.activeSource && item.ownRawCount === 0);
  const reservedMaxByKey = new Map();
  for (const batch of state.batches) {
    if (!Number.isInteger(batch.range_end)) continue;
    const key = sourceMonthKey(batch.source_id, batch.batch_month);
    reservedMaxByKey.set(key, Math.max(reservedMaxByKey.get(key) ?? 0, batch.range_end));
  }
  const occupiedMaxByKey = new Map();
  for (const [key, raws] of rawsBySourceMonth) occupiedMaxByKey.set(key, Math.max(0, ...raws.map((raw) => raw.sequence)));

  const cursorByKey = new Map();
  const repairs = [];
  for (const item of [...eligible].sort((left, right) => left.batch.crawl_batch_id.localeCompare(right.batch.crawl_batch_id))) {
    const key = sourceMonthKey(item.batch.source_id, item.batch.batch_month);
    const start = cursorByKey.get(key) ?? Math.max(reservedMaxByKey.get(key) ?? 0, occupiedMaxByKey.get(key) ?? 0) + 1;
    const end = start + item.batch.target_count - 1;
    cursorByKey.set(key, end + 1);
    repairs.push({
      crawl_batch_id: item.batch.crawl_batch_id,
      source_id: item.batch.source_id,
      batch_month: item.batch.batch_month,
      project_category: item.batch.project_category,
      assignee_code: item.batch.assignee_code,
      target_count: item.batch.target_count,
      old_range_start: item.batch.range_start,
      old_range_end: item.batch.range_end,
      old_next_sequence: item.batch.next_sequence,
      old_batch_note: item.batch.batch_note,
      old_updated_at: item.batch.updated_at,
      new_range_start: start,
      new_range_end: end,
      new_next_sequence: start,
      foreign_raw: item.foreignRaw
    });
  }
  return { collisions, eligible, repairs };
}

function assertRepairPlanSafe(state, plan) {
  const repairedIds = new Set(plan.repairs.map((repair) => repair.crawl_batch_id));
  const reserved = new Map();
  for (const batch of state.batches) {
    if (repairedIds.has(batch.crawl_batch_id) || !Number.isInteger(batch.range_start) || !Number.isInteger(batch.range_end)) continue;
    const key = sourceMonthKey(batch.source_id, batch.batch_month);
    const entries = reserved.get(key) ?? [];
    entries.push({ id: batch.crawl_batch_id, start: batch.range_start, end: batch.range_end });
    reserved.set(key, entries);
  }
  const occupied = new Set(state.raws.map((raw) => raw.raw_id));
  for (const repair of plan.repairs) {
    if (repair.new_range_end - repair.new_range_start + 1 !== repair.target_count) throw new Error(`Target lệch ở ${repair.crawl_batch_id}.`);
    const key = sourceMonthKey(repair.source_id, repair.batch_month);
    for (const other of reserved.get(key) ?? []) {
      if (repair.new_range_start <= other.end && repair.new_range_end >= other.start) throw new Error(`Range mới của ${repair.crawl_batch_id} đè lên ${other.id}.`);
    }
    for (let sequence = repair.new_range_start; sequence <= repair.new_range_end; sequence += 1) {
      const rawId = `VCS_${repair.source_id}_${repair.batch_month.replace("-", "")}_${String(sequence).padStart(5, "0")}`;
      if (occupied.has(rawId)) throw new Error(`Range mới đã có raw ${rawId}.`);
    }
    const entries = reserved.get(key) ?? [];
    entries.push({ id: repair.crawl_batch_id, start: repair.new_range_start, end: repair.new_range_end });
    reserved.set(key, entries);
  }
}

async function captureDependencyFingerprints() {
  const tables = ["raw_articles", "raw_snapshots", "processing_runs", "processing_run_raw_items", "processed_samples"];
  const result = {};
  for (const table of tables) {
    const rows = await queryAll(table);
    result[table] = { count: rows.length, sha256: stableHash(rows) };
  }
  return result;
}

async function updateRepair(repair) {
  const repairMarker = `range_repaired=20260831; old=${repair.old_range_start}-${repair.old_range_end}; new=${repair.new_range_start}-${repair.new_range_end}; reason=foreign_raw_id_collision`;
  const nextNote = repair.old_batch_note?.includes("range_repaired=20260831")
    ? repair.old_batch_note
    : `${repair.old_batch_note ? `${repair.old_batch_note}\n` : ""}${repairMarker}`;
  const query = supabase
    .from("collection_batches")
    .update({ range_start: repair.new_range_start, range_end: repair.new_range_end, next_sequence: repair.new_next_sequence, batch_note: nextNote })
    .eq("crawl_batch_id", repair.crawl_batch_id)
    .eq("status", "OPEN")
    .eq("range_start", repair.old_range_start)
    .eq("range_end", repair.old_range_end)
    .eq("next_sequence", repair.old_next_sequence)
    .select("crawl_batch_id,range_start,range_end,next_sequence,batch_note,status");
  const { data, error } = await query;
  if (error) throw error;
  if (data.length !== 1) throw new Error(`Optimistic update thất bại ở ${repair.crawl_batch_id}; dữ liệu đã thay đổi.`);
  return data[0];
}

async function rollbackRepair(repair) {
  const { error } = await supabase
    .from("collection_batches")
    .update({ range_start: repair.old_range_start, range_end: repair.old_range_end, next_sequence: repair.old_next_sequence, batch_note: repair.old_batch_note })
    .eq("crawl_batch_id", repair.crawl_batch_id)
    .eq("range_start", repair.new_range_start)
    .eq("range_end", repair.new_range_end);
  if (error) throw error;
}

const maintenance = await assertMaintenanceActive();
const releaseLock = await acquireRepairLock();
const stamp = timestampKey();
const localDirectory = path.resolve("_migration_audit", `raw_range_collision_20260831_${stamp}`);
fs.mkdirSync(localDirectory, { recursive: true });

try {
  const stateBefore = await loadState();
  const plan = buildRepairPlan(stateBefore);
  assertRepairPlanSafe(stateBefore, plan);
  const affectedDriveItemsBefore = Object.fromEntries(await Promise.all(plan.repairs.map(async (repair) => [repair.crawl_batch_id, await findDriveItemsByExactName(repair.crawl_batch_id)])));
  const dependenciesBefore = await captureDependencyFingerprints();
  const backup = { generated_at: new Date().toISOString(), maintenance, apply, repairs: plan.repairs, collisions: plan.collisions, affected_batches_before: stateBefore.batches.filter((batch) => plan.repairs.some((repair) => repair.crawl_batch_id === batch.crawl_batch_id)), affected_drive_items_before: affectedDriveItemsBefore, dependency_fingerprints_before: dependenciesBefore };
  fs.writeFileSync(path.join(localDirectory, "backup_before.json"), JSON.stringify(backup, null, 2));

  if (!apply) {
    console.log(JSON.stringify({ mode: "dry-run", localDirectory, totalCollisions: plan.collisions.length, eligibleRepairs: plan.repairs, skipped: plan.collisions.filter((item) => !plan.repairs.some((repair) => repair.crawl_batch_id === item.batch.crawl_batch_id)).map((item) => ({ crawl_batch_id: item.batch.crawl_batch_id, status: item.batch.status, activeSource: item.activeSource, ownRawCount: item.ownRawCount })) }, null, 2));
    process.exitCode = 0;
  } else {
    const backupFolderPath = `00_Project_Management/Migration_Backups/raw_range_collision_20260831_${stamp}`;
    const backupFolderId = await ensureFolderPath(backupFolderPath);
    const backupDriveFile = await createTextFile(backupFolderId, "backup_before.json", JSON.stringify(backup, null, 2));
    const appliedRepairs = [];
    try {
      await assertMaintenanceActive();
      const immediateState = await loadState();
      const immediatePlan = buildRepairPlan(immediateState);
      assertRepairPlanSafe(immediateState, immediatePlan);
      if (JSON.stringify(immediatePlan.repairs.map((item) => [item.crawl_batch_id, item.old_range_start, item.old_range_end, item.new_range_start, item.new_range_end])) !== JSON.stringify(plan.repairs.map((item) => [item.crawl_batch_id, item.old_range_start, item.old_range_end, item.new_range_start, item.new_range_end]))) {
        throw new Error("Kế hoạch repair thay đổi sau backup; dừng để audit lại.");
      }
      for (const repair of plan.repairs) {
        await updateRepair(repair);
        appliedRepairs.push(repair);
      }
    } catch (error) {
      for (const repair of [...appliedRepairs].reverse()) await rollbackRepair(repair);
      throw error;
    }

    const stateAfter = await loadState();
    const afterPlan = buildRepairPlan(stateAfter);
    const activeOpenCollisionsAfter = afterPlan.collisions.filter((item) => item.batch.status === "OPEN" && item.activeSource && item.ownRawCount === 0);
    if (activeOpenCollisionsAfter.length) throw new Error(`Sau repair vẫn còn ${activeOpenCollisionsAfter.length} batch OPEN nguồn active bị va chạm.`);
    const repairedRowsAfter = stateAfter.batches.filter((batch) => plan.repairs.some((repair) => repair.crawl_batch_id === batch.crawl_batch_id));
    for (const repair of plan.repairs) {
      const row = repairedRowsAfter.find((batch) => batch.crawl_batch_id === repair.crawl_batch_id);
      if (!row || row.range_start !== repair.new_range_start || row.range_end !== repair.new_range_end || row.next_sequence !== repair.new_next_sequence) throw new Error(`Xác minh DB thất bại ở ${repair.crawl_batch_id}.`);
      if (row.target_count !== row.range_end - row.range_start + 1) throw new Error(`Target/range không khớp ở ${repair.crawl_batch_id}.`);
    }
    const dependenciesAfter = await captureDependencyFingerprints();
    if (JSON.stringify(dependenciesAfter) !== JSON.stringify(dependenciesBefore)) throw new Error("Có bảng phụ thuộc raw/processing thay đổi trong lúc repair.");
    const affectedDriveItemsAfter = Object.fromEntries(await Promise.all(plan.repairs.map(async (repair) => [repair.crawl_batch_id, await findDriveItemsByExactName(repair.crawl_batch_id)])));
    if (JSON.stringify(affectedDriveItemsAfter) !== JSON.stringify(affectedDriveItemsBefore)) throw new Error("Danh tính folder/file Drive của batch bị thay đổi ngoài dự kiến.");

    const result = { mode: "apply", completed_at: new Date().toISOString(), localDirectory, backupFolderPath, backupDriveFile, repaired: plan.repairs, skipped: plan.collisions.filter((item) => !plan.repairs.some((repair) => repair.crawl_batch_id === item.batch.crawl_batch_id)).map((item) => ({ crawl_batch_id: item.batch.crawl_batch_id, status: item.batch.status, activeSource: item.activeSource, ownRawCount: item.ownRawCount })), verification: { activeOpenCollisionsAfter: activeOpenCollisionsAfter.length, dependencyFingerprintsUnchanged: true, driveBatchItemsUnchanged: true } };
    fs.writeFileSync(path.join(localDirectory, "repair_result.json"), JSON.stringify(result, null, 2));
    await createTextFile(backupFolderId, "repair_result.json", JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  }
} finally {
  await releaseLock();
}
