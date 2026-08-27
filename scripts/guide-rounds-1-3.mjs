import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const mode = process.argv.includes("--apply-month-exclusions")
  ? "apply-month-exclusions"
  : process.argv.includes("--audit-month-mismatch")
    ? "audit-month-mismatch"
  : process.argv.includes("--recover-snapshot-drive")
    ? "recover-snapshot-drive"
  : process.argv.includes("--audit-snapshot-lifecycle")
    ? "audit-snapshot-lifecycle"
    : process.argv.includes("--repair-snapshots")
      ? "repair-snapshots"
      : process.argv.includes("--audit-only")
        ? "audit-only"
        : "backup-and-audit";

function loadEnv(filePath) {
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[key] = value.replaceAll("\\n", "\n");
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

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function recordsToCsv(records, headers = records.length ? Object.keys(records[0]) : []) {
  return `${[headers.map(csvCell).join(","), ...records.map((row) => headers.map((header) => csvCell(row[header])).join(","))].join("\n")}\n`;
}

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (quoted) {
      if (char === '"' && content[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  const nonEmptyRows = rows.filter((values) => values.some((value) => value !== ""));
  if (!nonEmptyRows.length) return { headers: [], records: [] };
  const headers = nonEmptyRows[0].map((value) => value.replace(/^\uFEFF/, ""));
  return { headers, records: nonEmptyRows.slice(1).map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))) };
}

function publicationMonth(value) {
  const date = new Date(String(value ?? ""));
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}`;
}

function rawIdMonth(rawId) {
  const compact = String(rawId ?? "").match(/^VCS_SRC\d{2}_(\d{6})_\d{5}$/)?.[1] ?? "";
  return compact ? `${compact.slice(0, 4)}-${compact.slice(4, 6)}` : "";
}

function normalizeUrl(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString().toLowerCase();
  } catch {
    return text.toLowerCase().replace(/\/+$/, "");
  }
}

loadEnv(".env.local");
const supabase = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const rootFolderId = requiredEnv("GOOGLE_DRIVE_ROOT_FOLDER_ID");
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
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description ?? payload.error ?? "Không xác thực được Google Drive.");
  cachedAccessToken = payload.access_token;
  accessTokenExpiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
  return cachedAccessToken;
}

async function driveResponse(url, init = {}) {
  const accessToken = await getAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) } });
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try { message = JSON.parse(text).error?.message ?? text; } catch {}
    throw new Error(message || `Google Drive trả về ${response.status}.`);
  }
  return response;
}

async function driveJson(url, init = {}) {
  const response = await driveResponse(url, init);
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

function escapeDriveQuery(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

async function listChildren(parentId) {
  const files = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({ q: `'${escapeDriveQuery(parentId)}' in parents and trashed = false`, fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime)", pageSize: "1000", supportsAllDrives: "true", includeItemsFromAllDrives: "true", orderBy: "folder,name" });
    if (pageToken) params.set("pageToken", pageToken);
    const payload = await driveJson(`${DRIVE_API_BASE}/files?${params.toString()}`);
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function findChild(parentId, name, mimeType) {
  const files = await listChildren(parentId);
  return files.find((file) => file.name === name && (!mimeType || file.mimeType === mimeType)) ?? null;
}

async function findDrivePath(drivePath) {
  let parentId = rootFolderId;
  let current = null;
  for (const part of drivePath.split("/").filter(Boolean)) {
    current = await findChild(parentId, part);
    if (!current) return null;
    parentId = current.id;
  }
  return current;
}

async function ensureFolderPath(drivePath) {
  let parentId = rootFolderId;
  let current = null;
  for (const part of drivePath.split("/").filter(Boolean)) {
    current = await findChild(parentId, part, FOLDER_MIME);
    if (!current) {
      current = await driveJson(`${DRIVE_API_BASE}/files?fields=id,name,mimeType&supportsAllDrives=true`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: part, mimeType: FOLDER_MIME, parents: [parentId] }) });
    }
    parentId = current.id;
  }
  return current;
}

async function downloadDriveText(fileId) {
  const response = await driveResponse(`${DRIVE_API_BASE}/files/${fileId}?alt=media&supportsAllDrives=true`);
  return response.text();
}

async function createTextFile(parentId, name, content, mimeType = "application/json") {
  const boundary = `viclickstance-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({ name, parents: [parentId], mimeType });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  return driveJson(`${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size&supportsAllDrives=true`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body });
}

async function updateTextFile(fileId, content, mimeType = "text/csv") {
  return driveJson(`${DRIVE_UPLOAD_BASE}/files/${fileId}?uploadType=media&fields=id,name,size&supportsAllDrives=true`, { method: "PATCH", headers: { "Content-Type": `${mimeType}; charset=UTF-8` }, body: content });
}
async function createOrUpdateTextFile(parentId, name, content, mimeType = "text/csv") {
  const existing = await findChild(parentId, name);
  return existing
    ? updateTextFile(existing.id, content, mimeType)
    : createTextFile(parentId, name, content, mimeType);
}

async function queryAll(table, columns = "*") {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

async function queryByValues(table, column, values, columns = "*") {
  const uniqueValues = [...new Set(values.filter(Boolean))];
  const rows = [];
  for (let index = 0; index < uniqueValues.length; index += 100) {
    const chunk = uniqueValues.slice(index, index + 100);
    const { data, error } = await supabase.from(table).select(columns).in(column, chunk);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function buildAudit() {
  const [rawArticles, imageManifest, crawlLogs, collectionBatches, rawSnapshots] = await Promise.all([queryAll("raw_articles"), queryAll("image_manifest"), queryAll("crawl_logs"), queryAll("collection_batches"), queryAll("raw_snapshots")]);
  const monthMismatchRows = rawArticles.filter((row) => publicationMonth(row.publish_datetime_iso ?? row.publish_datetime_raw) !== rawIdMonth(row.raw_id));
  const excludedMonthMismatchRows = monthMismatchRows.filter((row) => row.page_status === "rejected" && String(row.collection_note ?? "").includes("DQ_EXCLUDED:OUT_OF_SCOPE_MONTH"));
  const canonicalGroups = new Map();
  for (const row of rawArticles) {
    const canonical = normalizeUrl(row.canonical_url || row.article_url);
    if (!canonical) continue;
    const key = `${row.source_id}|${canonical}`;
    const group = canonicalGroups.get(key) ?? [];
    group.push(row);
    canonicalGroups.set(key, group);
  }
  const duplicateGroups = [...canonicalGroups.entries()].filter(([, rows]) => rows.length > 1).map(([key, rows]) => ({ key, raw_ids: rows.map((row) => row.raw_id), count: rows.length }));
  const duplicateRawIds = duplicateGroups.flatMap((group) => group.raw_ids.slice(1));
  const affectedRawIds = [...new Set([...monthMismatchRows.map((row) => row.raw_id), ...duplicateGroups.flatMap((group) => group.raw_ids)])];
  const processedSamples = await queryByValues("processed_samples", "raw_id", affectedRawIds);
  const sampleIds = processedSamples.map((row) => row.sample_id);
  const [processingRunRawItems, annotationAssignments, annotationDrafts, annotationSubmissions, qcReviews, conflictCases, finalDatasetRecords] = await Promise.all([
    queryByValues("processing_run_raw_items", "raw_id", affectedRawIds), queryByValues("annotation_assignments", "sample_id", sampleIds), queryByValues("annotation_drafts", "sample_id", sampleIds), queryByValues("annotation_submissions", "sample_id", sampleIds), queryByValues("qc_reviews", "sample_id", sampleIds), queryByValues("conflict_cases", "sample_id", sampleIds), queryByValues("final_dataset_records", "sample_id", sampleIds)
  ]);
  const adjudicationDecisions = await queryByValues("adjudication_decisions", "conflict_case_id", conflictCases.map((row) => row.id));
  const processedByRaw = new Map(processedSamples.map((row) => [row.raw_id, row.sample_id]));
  const sampleDependencyCounts = new Map();
  for (const [name, rows] of Object.entries({ annotation_assignments: annotationAssignments, annotation_drafts: annotationDrafts, annotation_submissions: annotationSubmissions, qc_reviews: qcReviews, conflict_cases: conflictCases, final_dataset_records: finalDatasetRecords })) {
    for (const row of rows) {
      const current = sampleDependencyCounts.get(row.sample_id) ?? {};
      sampleDependencyCounts.set(row.sample_id, { ...current, [name]: (current[name] ?? 0) + 1 });
    }
  }
  const dependencyRows = affectedRawIds.map((rawId) => {
    const raw = rawArticles.find((row) => row.raw_id === rawId);
    const sampleId = processedByRaw.get(rawId) ?? "";
    const dependency = sampleDependencyCounts.get(sampleId) ?? {};
    return {
      raw_id: rawId, source_id: raw?.source_id ?? "", raw_id_month: rawIdMonth(rawId), publication_month: publicationMonth(raw?.publish_datetime_iso ?? raw?.publish_datetime_raw), month_mismatch: monthMismatchRows.some((row) => row.raw_id === rawId), duplicate_canonical: duplicateGroups.some((group) => group.raw_ids.includes(rawId)), processing_run_items: processingRunRawItems.filter((row) => row.raw_id === rawId).length, sample_id: sampleId, processed: Boolean(sampleId), annotation_assignments: dependency.annotation_assignments ?? 0, annotation_drafts: dependency.annotation_drafts ?? 0, annotation_submissions: dependency.annotation_submissions ?? 0, qc_reviews: dependency.qc_reviews ?? 0, conflict_cases: dependency.conflict_cases ?? 0, final_dataset_records: dependency.final_dataset_records ?? 0
    };
  });
  const dependencySummary = dependencyRows.reduce((summary, row) => {
    const key = row.final_dataset_records ? "final" : row.qc_reviews || row.conflict_cases ? "qc_or_conflict" : row.annotation_assignments || row.annotation_drafts || row.annotation_submissions ? "annotation" : row.processed ? "processed_only" : "raw_only";
    summary[key] = (summary[key] ?? 0) + 1;
    return summary;
  }, {});
  return {
    generated_at: new Date().toISOString(),
    summary: { raw_articles: rawArticles.length, image_manifest: imageManifest.length, crawl_logs: crawlLogs.length, collection_batches: collectionBatches.length, raw_snapshots: rawSnapshots.length, month_mismatch: monthMismatchRows.length, month_mismatch_excluded: excludedMonthMismatchRows.length, month_mismatch_actionable: monthMismatchRows.length - excludedMonthMismatchRows.length, duplicate_groups: duplicateGroups.length, duplicate_records_after_first: duplicateRawIds.length, affected_raw_ids: affectedRawIds.length, affected_processed_samples: processedSamples.length, affected_annotation_submissions: annotationSubmissions.length, affected_qc_reviews: qcReviews.length, affected_final_records: finalDatasetRecords.length, dependency_summary: dependencySummary },
    duplicate_groups: duplicateGroups,
    dependency_rows: dependencyRows,
    backup: { raw_articles: rawArticles, image_manifest: imageManifest, crawl_logs: crawlLogs, collection_batches: collectionBatches, raw_snapshots: rawSnapshots, processed_samples: processedSamples, processing_run_raw_items: processingRunRawItems, annotation_assignments: annotationAssignments, annotation_drafts: annotationDrafts, annotation_submissions: annotationSubmissions, qc_reviews: qcReviews, conflict_cases: conflictCases, adjudication_decisions: adjudicationDecisions, final_dataset_records: finalDatasetRecords }
  };
}


function driveMonthFromPath(value) {
  const normalized = String(value ?? "").replaceAll("\\", "/");
  const sourceMonth = normalized.match(/(?:^|\/)02_Raw_Data\/[^/]+\/(\d{4}-\d{2})(?:\/|$)/)?.[1] ?? "";
  if (sourceMonth) return sourceMonth;
  const splitMonth = normalized.match(/(?:^|\/)02_Raw_Data\/(\d{4})\/(\d{2})(?:\/|$)/);
  return splitMonth ? splitMonth[1] + "-" + splitMonth[2] : "";
}

function countBy(rows, getKey) {
  const counts = new Map();
  for (const row of rows) {
    const key = getKey(row) || "(empty)";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries([...counts.entries()].sort((left, right) => right[1] - left[1] || String(left[0]).localeCompare(String(right[0]))));
}

async function buildMonthMismatchAudit() {
  const [rawArticles, imageManifest, collectionBatches] = await Promise.all([
    queryAll("raw_articles"),
    queryAll("image_manifest"),
    queryAll("collection_batches")
  ]);
  const mismatchRows = rawArticles.filter((row) => publicationMonth(row.publish_datetime_iso ?? row.publish_datetime_raw) !== rawIdMonth(row.raw_id));
  const canonicalGroups = new Map();
  for (const row of rawArticles) {
    const canonical = normalizeUrl(row.canonical_url || row.article_url);
    if (!canonical) continue;
    const key = `${row.source_id}|${canonical}`;
    const group = canonicalGroups.get(key) ?? [];
    group.push(row.raw_id);
    canonicalGroups.set(key, group);
  }
  const rawIds = mismatchRows.map((row) => row.raw_id);
  const [processingRunItems, processedSamples] = await Promise.all([
    queryByValues("processing_run_raw_items", "raw_id", rawIds),
    queryByValues("processed_samples", "raw_id", rawIds)
  ]);
  const processingRunIds = [...new Set(processingRunItems.map((row) => row.processing_run_id).filter(Boolean))];
  const sampleIds = processedSamples.map((row) => row.sample_id).filter(Boolean);
  const [processingRuns, annotationAssignments, annotationDrafts, annotationSubmissions, qcReviews, conflictCases, finalDatasetRecords] = await Promise.all([
    queryByValues("processing_runs", "id", processingRunIds, "id,run_code,raw_snapshot_id,collection_batch_id,status,assigned_processor_code,started_at,completed_at"),
    queryByValues("annotation_assignments", "sample_id", sampleIds),
    queryByValues("annotation_drafts", "sample_id", sampleIds),
    queryByValues("annotation_submissions", "sample_id", sampleIds),
    queryByValues("qc_reviews", "sample_id", sampleIds),
    queryByValues("conflict_cases", "sample_id", sampleIds),
    queryByValues("final_dataset_records", "sample_id", sampleIds)
  ]);
  const rawSnapshotIds = [...new Set([
    ...processingRuns.map((row) => row.raw_snapshot_id),
    ...processedSamples.map((row) => row.raw_snapshot_id)
  ].filter(Boolean))];
  const rawSnapshots = await queryByValues("raw_snapshots", "id", rawSnapshotIds, "id,snapshot_name,article_count,created_at");

  const batchById = new Map(collectionBatches.map((row) => [row.crawl_batch_id, row]));
  const rawIdSet = new Set(rawIds);
  const imagesByRaw = groupRows(imageManifest.filter((row) => rawIdSet.has(row.raw_id)), "raw_id");
  const runItemsByRaw = groupRows(processingRunItems, "raw_id");
  const runById = new Map(processingRuns.map((row) => [row.id, row]));
  const snapshotById = new Map(rawSnapshots.map((row) => [row.id, row]));
  const processedByRaw = groupRows(processedSamples, "raw_id");
  const assignmentsBySample = groupRows(annotationAssignments, "sample_id");
  const draftsBySample = groupRows(annotationDrafts, "sample_id");
  const submissionsBySample = groupRows(annotationSubmissions, "sample_id");
  const qcBySample = groupRows(qcReviews, "sample_id");
  const conflictsBySample = groupRows(conflictCases, "sample_id");
  const finalsBySample = groupRows(finalDatasetRecords, "sample_id");

  const childPromises = new Map();
  const cachedChildren = (parentId) => {
    if (!childPromises.has(parentId)) childPromises.set(parentId, listChildren(parentId));
    return childPromises.get(parentId);
  };
  const findDrivePathCached = async (drivePath) => {
    let parentId = rootFolderId;
    let current = null;
    for (const part of String(drivePath ?? "").split("/").filter(Boolean)) {
      const children = await cachedChildren(parentId);
      current = children.find((file) => file.name === part) ?? null;
      if (!current) return null;
      parentId = current.id;
    }
    return current;
  };

  const drivePaths = [...new Set(mismatchRows.flatMap((row) => [
    row.drive_html_path,
    row.drive_metadata_path,
    ...(imagesByRaw.get(row.raw_id) ?? []).map((image) => image.local_image_path)
  ]).filter(Boolean))];
  const driveExistsEntries = await Promise.all(drivePaths.map(async (drivePath) => [drivePath, Boolean(await findDrivePathCached(drivePath))]));
  const driveExists = new Map(driveExistsEntries);

  const rows = mismatchRows.map((raw) => {
    const batch = batchById.get(raw.crawl_batch_id);
    const canonicalKey = `${raw.source_id}|${normalizeUrl(raw.canonical_url || raw.article_url)}`;
    const duplicateGroupRawIds = canonicalGroups.get(canonicalKey) ?? [];
    const images = imagesByRaw.get(raw.raw_id) ?? [];
    const runItems = runItemsByRaw.get(raw.raw_id) ?? [];
    const runs = runItems.map((item) => runById.get(item.processing_run_id)).filter(Boolean);
    const samples = processedByRaw.get(raw.raw_id) ?? [];
    const sampleIdsForRaw = samples.map((sample) => sample.sample_id).filter(Boolean);
    const annotationAssignmentCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (assignmentsBySample.get(sampleId)?.length ?? 0), 0);
    const annotationDraftCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (draftsBySample.get(sampleId)?.length ?? 0), 0);
    const annotationSubmissionCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (submissionsBySample.get(sampleId)?.length ?? 0), 0);
    const qcReviewCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (qcBySample.get(sampleId)?.length ?? 0), 0);
    const conflictCaseCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (conflictsBySample.get(sampleId)?.length ?? 0), 0);
    const finalRecordCount = sampleIdsForRaw.reduce((sum, sampleId) => sum + (finalsBySample.get(sampleId)?.length ?? 0), 0);
    const rawMonth = rawIdMonth(raw.raw_id);
    const publication = publicationMonth(raw.publish_datetime_iso ?? raw.publish_datetime_raw);
    const batchMonth = batch?.batch_month ?? "";
    const htmlDriveMonth = driveMonthFromPath(raw.drive_html_path);
    const metadataDriveMonth = driveMonthFromPath(raw.drive_metadata_path);
    const imageDriveMonths = [...new Set(images.map((image) => driveMonthFromPath(image.local_image_path)).filter(Boolean))];
    const storageMonths = [...new Set([htmlDriveMonth, metadataDriveMonth, ...imageDriveMonths].filter(Boolean))];
    const driveHtmlExists = Boolean(raw.drive_html_path) && driveExists.get(raw.drive_html_path) === true;
    const driveMetadataExists = Boolean(raw.drive_metadata_path) && driveExists.get(raw.drive_metadata_path) === true;
    const driveImagesExist = images.length > 0 && images.every((image) => Boolean(image.local_image_path) && driveExists.get(image.local_image_path) === true);
    const allDriveFilesExist = driveHtmlExists && driveMetadataExists && driveImagesExist;
    const isExcluded = raw.page_status === "rejected" && String(raw.collection_note ?? "").includes("DQ_EXCLUDED:OUT_OF_SCOPE_MONTH");

    let lifecycle = "RAW_ONLY";
    if (finalRecordCount) lifecycle = "FINAL";
    else if (qcReviewCount || conflictCaseCount) lifecycle = "QC_OR_CONFLICT";
    else if (annotationAssignmentCount || annotationDraftCount || annotationSubmissionCount) lifecycle = "ANNOTATION";
    else if (samples.length) lifecycle = "PROCESSED_ONLY";
    else if (runItems.length) lifecycle = "PROCESSING_REFERENCED";

    let structuralClassification = "STORAGE_ALIGNED_WRONG_ARTICLE_MONTH";
    if (!rawMonth || !publication) structuralClassification = "INVALID_MONTH_EVIDENCE";
    else if (batchMonth !== rawMonth) structuralClassification = "BATCH_MONTH_DISAGREEMENT";
    else if (storageMonths.length !== 1 || storageMonths[0] !== rawMonth) structuralClassification = "DRIVE_MONTH_DISAGREEMENT";

    const riskLevel = lifecycle === "RAW_ONLY" ? "LOW" : lifecycle === "PROCESSING_REFERENCED" || lifecycle === "PROCESSED_ONLY" ? "MEDIUM" : lifecycle === "ANNOTATION" ? "HIGH" : "CRITICAL";
    const recommendedAction = isExcluded
      ? "PRESERVE_EXCLUDED_NO_REPLACEMENT_YET"
      : lifecycle === "RAW_ONLY"
        ? "MARK_INVALID_AND_RECOLLECT_WITH_NEW_RAW_ID"
      : lifecycle === "PROCESSING_REFERENCED"
        ? "RETURN_RUN_ITEM_AND_RECOLLECT_WITH_NEW_RAW_ID"
        : lifecycle === "PROCESSED_ONLY"
          ? "QUARANTINE_PROCESSED_AND_RECOLLECT_WITH_NEW_RAW_ID"
          : lifecycle === "ANNOTATION"
            ? "FREEZE_ANNOTATION_AND_RECOLLECT_WITH_NEW_RAW_ID"
            : "MANUAL_ADJUDICATION_REQUIRED";
    const snapshotNames = [...new Set(runs.map((run) => snapshotById.get(run.raw_snapshot_id)?.snapshot_name).filter(Boolean))];

    return {
      raw_id: raw.raw_id,
      source_id: raw.source_id,
      collector_id: raw.collector_id,
      crawl_batch_id: raw.crawl_batch_id,
      batch_status: batch?.status ?? "",
      project_category: raw.project_category,
      raw_id_month: rawMonth,
      publication_month: publication,
      batch_month: batchMonth,
      html_drive_month: htmlDriveMonth,
      metadata_drive_month: metadataDriveMonth,
      image_drive_months: imageDriveMonths.join("|"),
      structural_classification: structuralClassification,
      overlaps_duplicate_issue: duplicateGroupRawIds.length > 1,
      duplicate_group_raw_ids: duplicateGroupRawIds.length > 1 ? duplicateGroupRawIds.join("|") : "",
      lifecycle,
      risk_level: riskLevel,
      recommended_action: recommendedAction,
      safe_to_auto_fix: false,
      is_excluded: isExcluded,
      drive_upload_status: raw.drive_upload_status ?? "",
      drive_html_exists: driveHtmlExists,
      drive_metadata_exists: driveMetadataExists,
      drive_images_exist: driveImagesExist,
      all_drive_files_exist: allDriveFilesExist,
      image_manifest_count: images.length,
      processing_run_count: runs.length,
      processing_run_codes: [...new Set(runs.map((run) => run.run_code).filter(Boolean))].join("|"),
      snapshot_names: snapshotNames.join("|"),
      processed_sample_count: samples.length,
      sample_ids: sampleIdsForRaw.join("|"),
      annotation_assignment_count: annotationAssignmentCount,
      annotation_draft_count: annotationDraftCount,
      annotation_submission_count: annotationSubmissionCount,
      qc_review_count: qcReviewCount,
      conflict_case_count: conflictCaseCount,
      final_record_count: finalRecordCount,
      publish_datetime_iso: raw.publish_datetime_iso ?? "",
      canonical_url: raw.canonical_url ?? raw.article_url ?? "",
      headline_raw: raw.headline_raw ?? ""
    };
  });

  return {
    generated_at: new Date().toISOString(),
    summary: {
      total_month_mismatch: rows.length,
      excluded_month_mismatch: rows.filter((row) => row.is_excluded).length,
      actionable_month_mismatch: rows.filter((row) => !row.is_excluded).length,
      safe_to_auto_fix: rows.filter((row) => row.safe_to_auto_fix).length,
      all_drive_files_present: rows.filter((row) => row.all_drive_files_exist).length,
      missing_any_drive_file: rows.filter((row) => !row.all_drive_files_exist).length,
      distinct_batches: new Set(rows.map((row) => row.crawl_batch_id).filter(Boolean)).size,
      distinct_snapshots: new Set(rows.flatMap((row) => row.snapshot_names.split("|").filter(Boolean))).size,
      overlaps_duplicate_issue: rows.filter((row) => row.overlaps_duplicate_issue).length,
      processed_sample_count: rows.reduce((sum, row) => sum + row.processed_sample_count, 0),
      annotation_submission_count: rows.reduce((sum, row) => sum + row.annotation_submission_count, 0),
      by_structural_classification: countBy(rows, (row) => row.structural_classification),
      by_lifecycle: countBy(rows, (row) => row.lifecycle),
      by_risk_level: countBy(rows, (row) => row.risk_level),
      by_source: countBy(rows, (row) => row.source_id),
      by_collector: countBy(rows, (row) => row.collector_id),
      by_batch_status: countBy(rows, (row) => row.batch_status),
      by_category: countBy(rows, (row) => row.project_category),
      by_publication_month: countBy(rows, (row) => row.publication_month),
      by_recommended_action: countBy(rows, (row) => row.recommended_action)
    },
    rows
  };
}

function writeMonthMismatchAuditReport(audit) {
  const reportPath = path.join(os.tmpdir(), "viclickstance-round-6a-" + timestampKey());
  fs.mkdirSync(reportPath, { recursive: true });
  fs.writeFileSync(path.join(reportPath, "summary.json"), JSON.stringify({ generated_at: audit.generated_at, summary: audit.summary }, null, 2));
  fs.writeFileSync(path.join(reportPath, "month_mismatch_rows.csv"), recordsToCsv(audit.rows), "utf8");
  fs.writeFileSync(path.join(reportPath, "month_mismatch_rows.json"), JSON.stringify(audit.rows, null, 2), "utf8");
  return reportPath;
}


const MONTH_EXCLUSION_MARKER = "DQ_EXCLUDED:OUT_OF_SCOPE_MONTH:20260824";

function appendExclusionNote(currentValue, detail) {
  const current = String(currentValue ?? "").trim();
  if (current.includes(MONTH_EXCLUSION_MARKER)) return current;
  return [current, detail].filter(Boolean).join("\n");
}

async function loadMonthExclusionDependencies(rawIds) {
  const [rawArticles, imageManifest, crawlLogs, processingRunItems, processedSamples] = await Promise.all([
    queryByValues("raw_articles", "raw_id", rawIds),
    queryByValues("image_manifest", "raw_id", rawIds),
    queryByValues("crawl_logs", "raw_id", rawIds),
    queryByValues("processing_run_raw_items", "raw_id", rawIds),
    queryByValues("processed_samples", "raw_id", rawIds)
  ]);
  const processingRunIds = [...new Set(processingRunItems.map((row) => row.processing_run_id).filter(Boolean))];
  const sampleIds = processedSamples.map((row) => row.sample_id).filter(Boolean);
  const [processingRuns, annotationAssignments, annotationDrafts, annotationSubmissions, qcReviews, conflictCases, finalDatasetRecords] = await Promise.all([
    queryByValues("processing_runs", "id", processingRunIds),
    queryByValues("annotation_assignments", "sample_id", sampleIds),
    queryByValues("annotation_drafts", "sample_id", sampleIds),
    queryByValues("annotation_submissions", "sample_id", sampleIds),
    queryByValues("qc_reviews", "sample_id", sampleIds),
    queryByValues("conflict_cases", "sample_id", sampleIds),
    queryByValues("final_dataset_records", "sample_id", sampleIds)
  ]);
  const rawSnapshotIds = [...new Set([
    ...processingRuns.map((row) => row.raw_snapshot_id),
    ...processedSamples.map((row) => row.raw_snapshot_id)
  ].filter(Boolean))];
  const [rawSnapshots, adjudicationDecisions] = await Promise.all([
    queryByValues("raw_snapshots", "id", rawSnapshotIds),
    queryByValues("adjudication_decisions", "conflict_case_id", conflictCases.map((row) => row.id))
  ]);
  return {
    raw_articles: rawArticles,
    image_manifest: imageManifest,
    crawl_logs: crawlLogs,
    processing_run_raw_items: processingRunItems,
    processing_runs: processingRuns,
    raw_snapshots: rawSnapshots,
    processed_samples: processedSamples,
    annotation_assignments: annotationAssignments,
    annotation_drafts: annotationDrafts,
    annotation_submissions: annotationSubmissions,
    qc_reviews: qcReviews,
    conflict_cases: conflictCases,
    adjudication_decisions: adjudicationDecisions,
    final_dataset_records: finalDatasetRecords
  };
}

async function applyMonthExclusions() {
  const audit = await buildMonthMismatchAudit();
  if (audit.rows.length !== 167) throw new Error("Safety stop: vòng 6B dự kiến đúng 167 raw, hiện audit ra " + audit.rows.length + ".");
  if (audit.rows.some((row) => row.structural_classification !== "STORAGE_ALIGNED_WRONG_ARTICLE_MONTH")) throw new Error("Safety stop: có raw không thuộc nhóm sai tháng nội dung đã duyệt.");
  if (audit.rows.some((row) => !row.all_drive_files_exist)) throw new Error("Safety stop: có raw thiếu file Drive, không áp dụng exclusion.");
  if (audit.rows.some((row) => row.lifecycle === "QC_OR_CONFLICT" || row.lifecycle === "FINAL")) throw new Error("Safety stop: có raw đã tới QC/final.");

  const rawIds = audit.rows.map((row) => row.raw_id);
  const before = await loadMonthExclusionDependencies(rawIds);
  const backupPath = "00_Project_Management/Migration_Backups/guide_round_6b_20260824/month_exclusions_" + timestampKey();
  const backupFolder = await ensureFolderPath(backupPath);
  await createTextFile(backupFolder.id, "audit_summary_before.json", JSON.stringify({ generated_at: audit.generated_at, summary: audit.summary }, null, 2));
  await createTextFile(backupFolder.id, "month_mismatch_rows_before.csv", recordsToCsv(audit.rows), "text/csv");
  await createTextFile(backupFolder.id, "supabase_before.json", JSON.stringify(before, null, 2));
  await createTextFile(backupFolder.id, "raw_ids.txt", rawIds.join("\n") + "\n", "text/plain");

  const rawById = new Map(before.raw_articles.map((row) => [row.raw_id, row]));
  const auditByRawId = new Map(audit.rows.map((row) => [row.raw_id, row]));
  const failures = [];
  let rawUpdated = 0;
  let processedUpdated = 0;
  let runItemsUpdated = 0;
  let assignmentsMarked = 0;
  const updatedAt = new Date().toISOString();

  for (const row of audit.rows) {
    const current = rawById.get(row.raw_id);
    const detail = MONTH_EXCLUSION_MARKER + "; expected_month=" + row.raw_id_month + "; publication_month=" + row.publication_month + "; action=EXCLUDE_NO_REPLACEMENT_YET";
    const { error } = await supabase.from("raw_articles").update({
      page_status: "rejected",
      collection_note: appendExclusionNote(current?.collection_note, detail),
      updated_at: updatedAt
    }).eq("raw_id", row.raw_id);
    if (error) failures.push({ table: "raw_articles", key: row.raw_id, error: error.message });
    else rawUpdated += 1;
  }

  for (const sample of before.processed_samples) {
    const auditRow = auditByRawId.get(sample.raw_id);
    const detail = MONTH_EXCLUSION_MARKER + "; expected_month=" + (auditRow?.raw_id_month ?? "") + "; publication_month=" + (auditRow?.publication_month ?? "") + "; preserved_for_audit=true";
    const { error } = await supabase.from("processed_samples").update({
      metadata_quality_status: "REJECT",
      overall_status: "REJECTED",
      rejection_reason: "R04_OUTSIDE_DATE_RANGE",
      processing_note: appendExclusionNote(sample.processing_note, detail),
      updated_at: updatedAt
    }).eq("sample_id", sample.sample_id);
    if (error) failures.push({ table: "processed_samples", key: sample.sample_id, error: error.message });
    else processedUpdated += 1;
  }

  for (const item of before.processing_run_raw_items) {
    const { error } = await supabase.from("processing_run_raw_items").update({ item_status: "REJECTED" })
      .eq("processing_run_id", item.processing_run_id)
      .eq("raw_id", item.raw_id);
    if (error) failures.push({ table: "processing_run_raw_items", key: item.processing_run_id + ":" + item.raw_id, error: error.message });
    else runItemsUpdated += 1;
  }

  for (const assignment of before.annotation_assignments) {
    const auditRow = auditByRawId.get(before.processed_samples.find((sample) => sample.sample_id === assignment.sample_id)?.raw_id);
    const detail = MONTH_EXCLUSION_MARKER + "; expected_month=" + (auditRow?.raw_id_month ?? "") + "; publication_month=" + (auditRow?.publication_month ?? "") + "; assignment_frozen=true";
    const { error } = await supabase.from("annotation_assignments").update({
      assignment_note: appendExclusionNote(assignment.assignment_note, detail)
    }).eq("id", assignment.id);
    if (error) failures.push({ table: "annotation_assignments", key: assignment.id, error: error.message });
    else assignmentsMarked += 1;
  }

  const after = await loadMonthExclusionDependencies(rawIds);
  const verification = {
    expected_raw: rawIds.length,
    excluded_raw: after.raw_articles.filter((row) => row.page_status === "rejected" && String(row.collection_note ?? "").includes(MONTH_EXCLUSION_MARKER)).length,
    expected_processed: before.processed_samples.length,
    rejected_processed: after.processed_samples.filter((row) => row.overall_status === "REJECTED" && row.rejection_reason === "R04_OUTSIDE_DATE_RANGE" && String(row.processing_note ?? "").includes(MONTH_EXCLUSION_MARKER)).length,
    expected_run_items: before.processing_run_raw_items.length,
    rejected_run_items: after.processing_run_raw_items.filter((row) => row.item_status === "REJECTED").length,
    annotation_assignments_preserved: after.annotation_assignments.length,
    annotation_submissions_preserved: after.annotation_submissions.length,
    qc_reviews: after.qc_reviews.length,
    final_records: after.final_dataset_records.length,
    raw_files_changed: 0,
    snapshots_changed: 0,
    failures
  };
  await createTextFile(backupFolder.id, "supabase_after.json", JSON.stringify(after, null, 2));
  await createTextFile(backupFolder.id, "verification.json", JSON.stringify(verification, null, 2));
  await createTextFile(backupFolder.id, "failures.json", JSON.stringify(failures, null, 2));

  const complete = failures.length === 0
    && verification.excluded_raw === verification.expected_raw
    && verification.rejected_processed === verification.expected_processed
    && verification.rejected_run_items === verification.expected_run_items
    && verification.qc_reviews === 0
    && verification.final_records === 0;
  if (!complete) throw new Error("Vòng 6B chưa đạt hậu kiểm. Xem backup: " + backupPath);
  return { backupPath, rawUpdated, processedUpdated, runItemsUpdated, assignmentsMarked, verification };
}

async function backupAudit(audit) {
  const backupPath = `00_Project_Management/Migration_Backups/guide_rounds_1_3_20260824/preflight_${timestampKey()}`;
  const backupFolder = await ensureFolderPath(backupPath);
  const snapshotBackupFolder = await ensureFolderPath(`${backupPath}/snapshot_manifests`);
  await createTextFile(backupFolder.id, "audit_summary.json", JSON.stringify({ generated_at: audit.generated_at, summary: audit.summary, duplicate_groups: audit.duplicate_groups }, null, 2));
  await createTextFile(backupFolder.id, "affected_dependency_report.csv", recordsToCsv(audit.dependency_rows), "text/csv");
  await createTextFile(backupFolder.id, "supabase_backup.json", JSON.stringify(audit.backup, null, 2));
  const masterFolder = await findDrivePath("02_Raw_Data/Master_Manifests");
  if (!masterFolder) throw new Error("Không tìm thấy 02_Raw_Data/Master_Manifests.");
  for (const file of await listChildren(masterFolder.id)) {
    if (!["articles_raw_master.csv", "image_manifest_master.csv", "crawl_log_master.csv"].includes(file.name)) continue;
    await createTextFile(backupFolder.id, file.name, await downloadDriveText(file.id), "text/csv");
  }
  const snapshotsFolder = await findDrivePath("03_Processed_Data/01_Input_Snapshots");
  if (!snapshotsFolder) throw new Error("Không tìm thấy 03_Processed_Data/01_Input_Snapshots.");
  for (const snapshotFolder of (await listChildren(snapshotsFolder.id)).filter((file) => file.mimeType === FOLDER_MIME)) {
    const manifest = await findChild(snapshotFolder.id, "raw_snapshot_manifest.csv");
    if (manifest) await createTextFile(snapshotBackupFolder.id, `${snapshotFolder.name}__raw_snapshot_manifest.csv`, await downloadDriveText(manifest.id), "text/csv");
  }
  return backupPath;
}

async function auditSnapshotPaths() {
  const snapshots = await queryAll("raw_snapshots");
  const snapshotsFolder = await findDrivePath("03_Processed_Data/01_Input_Snapshots");
  if (!snapshotsFolder) throw new Error("Không tìm thấy 03_Processed_Data/01_Input_Snapshots.");
  const driveFolders = new Map((await listChildren(snapshotsFolder.id)).filter((file) => file.mimeType === FOLDER_MIME).map((file) => [file.name, file]));
  const results = [];
  for (const snapshot of snapshots) {
    const folder = driveFolders.get(snapshot.snapshot_name);
    const expected = { raw_manifest_path: `03_Processed_Data/01_Input_Snapshots/${snapshot.snapshot_name}/articles_raw_snapshot.csv`, image_manifest_path: `03_Processed_Data/01_Input_Snapshots/${snapshot.snapshot_name}/image_manifest_snapshot.csv`, crawl_log_path: `03_Processed_Data/01_Input_Snapshots/${snapshot.snapshot_name}/crawl_log_snapshot.csv` };
    const children = folder ? await listChildren(folder.id) : [];
    const filesByName = new Map(children.map((file) => [file.name, file]));
    const manifest = filesByName.get("raw_snapshot_manifest.csv") ?? null;
    const articlesFile = filesByName.get("articles_raw_snapshot.csv") ?? null;
    const imagesFile = filesByName.get("image_manifest_snapshot.csv") ?? null;
    const logsFile = filesByName.get("crawl_log_snapshot.csv") ?? null;
    const readmeFile = filesByName.get("README.md") ?? null;
    let driveRecord = null;
    let contentCountsMatch = false;
    let contentHashMatch = false;
    let contentRawIdsMatch = false;
    if (manifest) driveRecord = parseCsvRows(await downloadDriveText(manifest.id)).records[0] ?? null;
    if (articlesFile && imagesFile && logsFile) {
      const [articlesContent, imagesContent, logsContent] = await Promise.all([
        downloadDriveText(articlesFile.id),
        downloadDriveText(imagesFile.id),
        downloadDriveText(logsFile.id)
      ]);
      const articleRecords = parseCsvRows(articlesContent).records;
      const imageRecords = parseCsvRows(imagesContent).records;
      const logRecords = parseCsvRows(logsContent).records;
      const articleRawIds = articleRecords.map((row) => row.raw_id).filter(Boolean);
      const imageRawIds = imageRecords.map((row) => row.raw_id).filter(Boolean).sort();
      const logRawIds = logRecords.map((row) => row.raw_id).filter(Boolean).sort();
      contentCountsMatch = articleRecords.length === Number(snapshot.article_count ?? 0)
        && imageRecords.length === Number(snapshot.image_count ?? 0)
        && logRecords.length === Number(snapshot.article_count ?? 0);
      contentHashMatch = Boolean(articleRawIds.length) && snapshot.manifest_sha256 === snapshotManifestHash(articleRawIds);
      const sortedArticleRawIds = [...articleRawIds].sort();
      contentRawIdsMatch = JSON.stringify(sortedArticleRawIds) === JSON.stringify(imageRawIds)
        && JSON.stringify(sortedArticleRawIds) === JSON.stringify(logRawIds);
    }
    const requiredFilesExist = Boolean(manifest && articlesFile && imagesFile && logsFile && readmeFile);
    results.push({
      snapshot_id: snapshot.id,
      snapshot_name: snapshot.snapshot_name,
      folder_exists: Boolean(folder),
      manifest_exists: Boolean(manifest),
      required_files_exist: requiredFilesExist,
      content_counts_match: contentCountsMatch,
      content_hash_match: contentHashMatch,
      content_raw_ids_match: contentRawIdsMatch,
      database_paths_match: snapshot.raw_manifest_path === expected.raw_manifest_path && snapshot.image_manifest_path === expected.image_manifest_path && snapshot.crawl_log_path === expected.crawl_log_path,
      drive_paths_match: Boolean(driveRecord) && driveRecord.raw_manifest_path === expected.raw_manifest_path && driveRecord.image_manifest_path === expected.image_manifest_path && driveRecord.crawl_log_path === expected.crawl_log_path,
      expected,
      current_database: { raw_manifest_path: snapshot.raw_manifest_path, image_manifest_path: snapshot.image_manifest_path, crawl_log_path: snapshot.crawl_log_path },
      manifest_id: manifest?.id ?? ""
    });
  }
  return results;
}
async function repairSnapshotPaths() {
  const before = await auditSnapshotPaths();
  const missingDriveFolders = before.filter((row) => !row.folder_exists || !row.manifest_exists);
  const needsRepair = before.filter((row) => row.folder_exists && row.manifest_exists && (!row.database_paths_match || !row.drive_paths_match));
  const backupPath = `00_Project_Management/Migration_Backups/guide_rounds_1_3_20260824/snapshot_path_repair_${timestampKey()}`;
  const backupFolder = await ensureFolderPath(backupPath);
  await createTextFile(backupFolder.id, "before_repair.json", JSON.stringify(needsRepair, null, 2));
  for (const item of needsRepair) {
    if (!item.folder_exists || !item.manifest_exists) throw new Error(`Snapshot ${item.snapshot_name} thiếu folder hoặc manifest, dừng repair.`);
    const manifestContent = await downloadDriveText(item.manifest_id);
    const parsed = parseCsvRows(manifestContent);
    const currentRecord = parsed.records[0];
    if (!currentRecord) throw new Error(`Snapshot ${item.snapshot_name} không có dòng manifest.`);
    await createTextFile(backupFolder.id, `${item.snapshot_name}__raw_snapshot_manifest.csv`, manifestContent, "text/csv");
    await updateTextFile(item.manifest_id, recordsToCsv([{ ...currentRecord, ...item.expected }], parsed.headers), "text/csv");
    const { error } = await supabase.from("raw_snapshots").update(item.expected).eq("id", item.snapshot_id);
    if (error) throw new Error(`Không cập nhật raw_snapshots ${item.snapshot_name}: ${error.message}`);
  }
  const after = await auditSnapshotPaths();
  const remaining = after.filter((row) => row.folder_exists && row.manifest_exists && (!row.database_paths_match || !row.drive_paths_match));
  await createTextFile(backupFolder.id, "after_repair.json", JSON.stringify(after, null, 2));
  if (remaining.length) throw new Error(`Repair xong nhưng còn ${remaining.length} snapshot path sai.`);
  return { backupPath, repaired: needsRepair.length, verifiedDriveSnapshots: after.filter((row) => row.folder_exists && row.manifest_exists).length, missingDriveFolders: missingDriveFolders.length };
}

function snapshotManifestHash(rawIds) {
  return createHash("sha256").update(rawIds.join("\n")).digest("hex");
}

function groupRows(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const value = row[key];
    if (!value) continue;
    const group = groups.get(value) ?? [];
    group.push(row);
    groups.set(value, group);
  }
  return groups;
}

function orderedRows(rows, rawIds) {
  const byRawId = new Map(rows.map((row) => [row.raw_id, row]));
  return rawIds.map((rawId) => byRawId.get(rawId)).filter(Boolean);
}

async function buildSnapshotLifecycleAudit() {
  const [pathRows, snapshots, allRuns, allItems] = await Promise.all([
    auditSnapshotPaths(),
    queryAll("raw_snapshots"),
    queryAll("processing_runs", "id,run_code,raw_snapshot_id,collection_batch_id,input_count,status,assigned_processor_code,started_at,completed_at"),
    queryAll("processing_run_raw_items", "processing_run_id,raw_id,collection_batch_id,ordinal")
  ]);
  const auditedSnapshotIds = new Set(pathRows.map((row) => row.snapshot_id));
  const relevantRuns = allRuns.filter((run) => auditedSnapshotIds.has(run.raw_snapshot_id));
  const relevantRunIds = new Set(relevantRuns.map((run) => run.id));
  const relevantItems = allItems.filter((item) => relevantRunIds.has(item.processing_run_id));
  const rawIds = [...new Set(relevantItems.map((item) => item.raw_id).filter(Boolean))];
  const [rawRows, imageRows, logRows] = await Promise.all([
    queryByValues("raw_articles", "raw_id", rawIds),
    queryByValues("image_manifest", "raw_id", rawIds),
    queryByValues("crawl_logs", "raw_id", rawIds)
  ]);
  const processedRows = await queryByValues("processed_samples", "processing_run_id", [...relevantRunIds], "sample_id,processing_run_id,overall_status,created_at");
  const submissionRows = await queryByValues("annotation_submissions", "sample_id", processedRows.map((row) => row.sample_id), "id,sample_id,submitted_at");

  const snapshotsById = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
  const runsBySnapshot = groupRows(relevantRuns, "raw_snapshot_id");
  const itemsByRun = groupRows(relevantItems, "processing_run_id");
  const processedByRun = groupRows(processedRows, "processing_run_id");
  const submissionsBySample = groupRows(submissionRows, "sample_id");
  const rawById = new Map(rawRows.map((row) => [row.raw_id, row]));
  const imagesByRaw = groupRows(imageRows, "raw_id");
  const logsByRaw = groupRows(logRows, "raw_id");
  const rows = [];
  const candidates = [];

  for (const pathRow of pathRows) {
    const snapshot = snapshotsById.get(pathRow.snapshot_id);
    const runs = runsBySnapshot.get(pathRow.snapshot_id) ?? [];
    const run = runs.length === 1 ? runs[0] : null;
    const items = run ? [...(itemsByRun.get(run.id) ?? [])].sort((left, right) => Number(left.ordinal ?? 0) - Number(right.ordinal ?? 0)) : [];
    const orderedRawIds = items.map((item) => item.raw_id).filter(Boolean);
    const uniqueRawIds = [...new Set(orderedRawIds)];
    const articles = uniqueRawIds.map((rawId) => rawById.get(rawId)).filter(Boolean);
    const images = uniqueRawIds.flatMap((rawId) => imagesByRaw.get(rawId) ?? []);
    const logs = uniqueRawIds.flatMap((rawId) => logsByRaw.get(rawId) ?? []);
    const processed = run ? processedByRun.get(run.id) ?? [] : [];
    const annotationSubmissionCount = processed.reduce((sum, sample) => sum + (submissionsBySample.get(sample.sample_id)?.length ?? 0), 0);
    const sourceCount = new Set(articles.map((article) => article.source_id)).size;
    const evidenceIssues = [];

    if (!snapshot) evidenceIssues.push("SNAPSHOT_ROW_MISSING");
    if (runs.length > 1) evidenceIssues.push("MULTIPLE_PROCESSING_RUNS");
    if (run && !orderedRawIds.length) evidenceIssues.push("PROCESSING_ITEMS_MISSING");
    if (orderedRawIds.length !== uniqueRawIds.length) evidenceIssues.push("DUPLICATE_RAW_ITEM");
    if (run && Number(run.input_count ?? 0) !== uniqueRawIds.length) evidenceIssues.push("RUN_INPUT_COUNT_MISMATCH");
    if (snapshot && Number(snapshot.article_count ?? 0) !== uniqueRawIds.length) evidenceIssues.push("SNAPSHOT_ARTICLE_COUNT_MISMATCH");
    if (articles.length !== uniqueRawIds.length) evidenceIssues.push("RAW_ARTICLE_MISSING");
    if (images.length !== uniqueRawIds.length) evidenceIssues.push("IMAGE_MANIFEST_COUNT_MISMATCH");
    if (logs.length !== uniqueRawIds.length) evidenceIssues.push("CRAWL_LOG_COUNT_MISMATCH");
    if (snapshot && Number(snapshot.image_count ?? 0) !== images.length) evidenceIssues.push("SNAPSHOT_IMAGE_COUNT_MISMATCH");
    if (snapshot && Number(snapshot.source_count ?? 0) !== sourceCount) evidenceIssues.push("SNAPSHOT_SOURCE_COUNT_MISMATCH");
    if (snapshot && orderedRawIds.length && snapshot.manifest_sha256 !== snapshotManifestHash(orderedRawIds)) evidenceIssues.push("MANIFEST_HASH_MISMATCH");
    if (run && items.some((item) => item.collection_batch_id !== run.collection_batch_id)) evidenceIssues.push("COLLECTION_BATCH_MISMATCH");

    const materialized = pathRow.folder_exists && pathRow.manifest_exists && pathRow.required_files_exist && pathRow.content_counts_match && pathRow.content_hash_match && pathRow.content_raw_ids_match && pathRow.database_paths_match && pathRow.drive_paths_match;
    let classification = "MATERIALIZED_OK";
    if (materialized && !runs.length) classification = "ORPHAN_MATERIALIZED";
    else if (!materialized && !runs.length) classification = "ORPHAN_UNREFERENCED";
    else if (!materialized && evidenceIssues.length) classification = "BLOCKED_INCOMPLETE_EVIDENCE";
    else if (!materialized) classification = "RECOVERABLE_REFERENCED";

    const row = {
      snapshot_id: pathRow.snapshot_id,
      snapshot_name: pathRow.snapshot_name,
      classification,
      folder_exists: pathRow.folder_exists,
      manifest_exists: pathRow.manifest_exists,
      required_files_exist: pathRow.required_files_exist,
      content_counts_match: pathRow.content_counts_match,
      content_hash_match: pathRow.content_hash_match,
      content_raw_ids_match: pathRow.content_raw_ids_match,
      database_paths_match: pathRow.database_paths_match,
      drive_paths_match: pathRow.drive_paths_match,
      processing_run_count: runs.length,
      processing_run_code: run?.run_code ?? "",
      processing_run_status: run?.status ?? "",
      assigned_processor_code: run?.assigned_processor_code ?? "",
      collection_batch_id: run?.collection_batch_id ?? "",
      raw_item_count: uniqueRawIds.length,
      raw_article_count: articles.length,
      image_manifest_count: images.length,
      crawl_log_count: logs.length,
      processed_sample_count: processed.length,
      annotation_submission_count: annotationSubmissionCount,
      evidence_issues: evidenceIssues.join("|")
    };
    rows.push(row);

    if (classification === "RECOVERABLE_REFERENCED") {
      candidates.push({
        row,
        snapshot,
        run,
        items,
        rawIds: orderedRawIds,
        articles: orderedRows(articles, orderedRawIds),
        images: orderedRows(images, orderedRawIds),
        logs: orderedRows(logs, orderedRawIds),
        expected: pathRow.expected
      });
    }
  }

  const summary = rows.reduce((result, row) => {
    result[row.classification] = (result[row.classification] ?? 0) + 1;
    return result;
  }, {});
  return { summary, rows, candidates };
}

async function backupSnapshotLifecycle(lifecycle) {
  const backupPath = `00_Project_Management/Migration_Backups/guide_rounds_4_5_20260824/snapshot_lifecycle_${timestampKey()}`;
  const backupFolder = await ensureFolderPath(backupPath);
  await createTextFile(backupFolder.id, "lifecycle_summary.json", JSON.stringify(lifecycle.summary, null, 2));
  await createTextFile(backupFolder.id, "snapshot_lifecycle.csv", recordsToCsv(lifecycle.rows), "text/csv");
  await createTextFile(backupFolder.id, "recovery_candidates.json", JSON.stringify(lifecycle.candidates, null, 2));
  return { backupPath, backupFolder };
}

async function recoverSnapshotDrive() {
  const before = await buildSnapshotLifecycleAudit();
  const { backupPath, backupFolder } = await backupSnapshotLifecycle(before);
  const existingFilesBackup = await ensureFolderPath(`${backupPath}/existing_partial_files`);
  const recovered = [];
  const failed = [];

  for (const candidate of before.candidates) {
    try {
      const snapshotPath = `03_Processed_Data/01_Input_Snapshots/${candidate.snapshot.snapshot_name}`;
      const existingFolder = await findDrivePath(snapshotPath);
      if (existingFolder) {
        const snapshotBackupFolder = await ensureFolderPath(`${backupPath}/existing_partial_files/${candidate.snapshot.snapshot_name}`);
        for (const file of await listChildren(existingFolder.id)) {
          if (file.mimeType === FOLDER_MIME) continue;
          await createTextFile(snapshotBackupFolder.id, file.name, await downloadDriveText(file.id), file.name.endsWith(".md") ? "text/markdown" : "text/csv");
        }
      }

      const folder = await ensureFolderPath(snapshotPath);
      const snapshotRow = { ...candidate.snapshot, ...candidate.expected };
      await createOrUpdateTextFile(folder.id, "raw_snapshot_manifest.csv", recordsToCsv([snapshotRow]), "text/csv");
      await createOrUpdateTextFile(folder.id, "articles_raw_snapshot.csv", recordsToCsv(candidate.articles), "text/csv");
      await createOrUpdateTextFile(folder.id, "image_manifest_snapshot.csv", recordsToCsv(candidate.images), "text/csv");
      await createOrUpdateTextFile(folder.id, "crawl_log_snapshot.csv", recordsToCsv(candidate.logs), "text/csv");
      await createOrUpdateTextFile(folder.id, "README.md", `# ${candidate.snapshot.snapshot_name}\n\nProcessing run: ${candidate.run.run_code ?? candidate.run.id}\nRecovered at: ${new Date().toISOString()}\nRecovery basis: processing_run_raw_items + Supabase raw manifests.\n\nThis folder freezes raw manifests before processing. Raw data must not be edited in place after this snapshot.\n`, "text/markdown");
      const { error } = await supabase.from("raw_snapshots").update(candidate.expected).eq("id", candidate.snapshot.id);
      if (error) throw new Error(error.message);
      recovered.push({ snapshot_id: candidate.snapshot.id, snapshot_name: candidate.snapshot.snapshot_name, processing_run_code: candidate.run.run_code, raw_count: candidate.rawIds.length });
    } catch (error) {
      failed.push({ snapshot_id: candidate.snapshot.id, snapshot_name: candidate.snapshot.snapshot_name, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const after = await buildSnapshotLifecycleAudit();
  await createTextFile(backupFolder.id, "recovered.csv", recordsToCsv(recovered), "text/csv");
  await createTextFile(backupFolder.id, "failed.csv", recordsToCsv(failed), "text/csv");
  await createTextFile(backupFolder.id, "lifecycle_after.csv", recordsToCsv(after.rows), "text/csv");
  await createTextFile(backupFolder.id, "lifecycle_after_summary.json", JSON.stringify(after.summary, null, 2));
  return { backupPath, before: before.summary, candidates: before.candidates.length, recovered: recovered.length, failed, after: after.summary };
}
if (mode === "apply-month-exclusions") {
  const result = await applyMonthExclusions();
  console.log(JSON.stringify({ mode, ...result }, null, 2));
} else if (mode === "audit-month-mismatch") {
  const audit = await buildMonthMismatchAudit();
  const reportPath = writeMonthMismatchAuditReport(audit);
  console.log(JSON.stringify({ mode, reportPath, summary: audit.summary }, null, 2));
} else if (mode === "audit-snapshot-lifecycle") {
  const lifecycle = await buildSnapshotLifecycleAudit();
  console.log(JSON.stringify({
    mode,
    summary: lifecycle.summary,
    snapshots: lifecycle.rows.filter((row) => row.classification !== "MATERIALIZED_OK")
  }, null, 2));
} else if (mode === "recover-snapshot-drive") {
  const result = await recoverSnapshotDrive();
  console.log(JSON.stringify({ mode, ...result }, null, 2));
} else {
  const audit = await buildAudit();
  if (mode === "backup-and-audit") {
    const backupPath = await backupAudit(audit);
    console.log(JSON.stringify({ mode, backupPath, summary: audit.summary }, null, 2));
  } else if (mode === "repair-snapshots") {
    const result = await repairSnapshotPaths();
    console.log(JSON.stringify({ mode, ...result, summary: audit.summary }, null, 2));
  } else {
    const snapshotPaths = await auditSnapshotPaths();
    const existingDriveSnapshots = snapshotPaths.filter((row) => row.folder_exists && row.manifest_exists);
    console.log(JSON.stringify({
      mode,
      summary: audit.summary,
      snapshot_paths: {
        total: snapshotPaths.length,
        existing_drive_snapshots: existingDriveSnapshots.length,
        missing_drive_folder_or_manifest: snapshotPaths.length - existingDriveSnapshots.length,
        existing_database_path_mismatch: existingDriveSnapshots.filter((row) => !row.database_paths_match).length,
        existing_drive_manifest_mismatch: existingDriveSnapshots.filter((row) => !row.drive_paths_match).length
      }
    }, null, 2));
  }
}