import { createHash } from "crypto";
import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { runCollectionHandoffCheck } from "@/lib/collection-handoff-check";

const schema = z.object({
  batchId: z.string().min(1),
  handoffType: z.enum(["PARTIAL", "FINAL"]).default("PARTIAL"),
  shortfallReason: z.string().trim().max(500).optional().default("")
});

function getProfileCode(fullName: string | null, email: string | null) {
  const nameCode = fullName?.match(/^[A-Z]\d{2}/)?.[0];
  const emailCode = email?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase();
  return nameCode ?? emailCode ?? null;
}

function dateKey(date = new Date()) {
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

function runCode(batchId: string, sequence: number) {
  return `PROC_${batchId}_R${String(sequence).padStart(2, "0")}`;
}

function snapshotName(sequence: number) {
  return `raw_snapshot_v1.0_${dateKey()}_R${String(sequence).padStart(2, "0")}`;
}

function manifestHash(rawIds: string[]) {
  return createHash("sha256").update(rawIds.join("\n")).digest("hex");
}
function isMissingProcessingRunMigration(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return error?.code === "PGRST205" || message.includes("processing_run_raw_items") || message.includes("processing_runs") || message.includes("schema cache");
}

function migrationRequiredResponse() {
  return Response.json({
    success: false,
    message: "Supabase ch\u01b0a c\u00f3 migration 005 cho processing run. H\u00e3y ch\u1ea1y file supabase/migrations/005_viclickstance_partial_processing_runs.sql trong SQL Editor r\u1ed3i th\u1eed l\u1ea1i."
  }, { status: 500 });
}


function appendBatchNote(note: string | null, submittedBy: string | null, rawCount: number, code: string, handoffType: string, shortfallReason: string) {
  const baseNote = (note ?? "").trim();
  return [baseNote, submittedBy ? `submitted_by=${submittedBy}` : "", `submitted_at=${new Date().toISOString()}`, `submitted_raw_count=${rawCount}`, `processing_run=${code}`, `handoff_type=${handoffType}`, shortfallReason ? `shortfall_reason=${shortfallReason.replaceAll("|", "/")}` : ""].filter(Boolean).join(" | ");
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin batch chưa hợp lệ." }, { status: 400 });

  const { data: batch, error: batchError } = await supabaseAdmin!
    .from("collection_batches")
    .select("crawl_batch_id, assignee_code, target_count, status, batch_note, source_id, batch_month, project_category")
    .eq("crawl_batch_id", parsed.data.batchId)
    .maybeSingle();
  if (batchError) return Response.json({ success: false, message: batchError.message }, { status: 500 });
  if (!batch) return Response.json({ success: false, message: "Không tìm thấy batch thu thập." }, { status: 404 });

  const profileCode = getProfileCode(auth.profile.full_name, auth.profile.email);
  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  if (!isManager && batch.assignee_code !== profileCode) {
    return Response.json({ success: false, message: "Tài khoản này không phụ trách batch đang nộp." }, { status: 403 });
  }

  const handoffCheck = await runCollectionHandoffCheck(parsed.data.batchId, { driveAudit: true, allowPartial: parsed.data.handoffType === "PARTIAL" });
  if (!handoffCheck.canHandoff) {
    return Response.json({
      success: false,
      message: "Batch chưa đủ điều kiện bàn giao sang xử lý.",
      handoffCheck
    }, { status: 400 });
  }
  const hasShortfall = handoffCheck.target > 0 && handoffCheck.rawCount < handoffCheck.target;
  if (hasShortfall && parsed.data.handoffType !== "PARTIAL") {
    return Response.json({ success: false, message: "Batch chưa đủ raw; hãy chọn nộp số hiện có." }, { status: 400 });
  }
  if (hasShortfall && parsed.data.shortfallReason.length < 5) {
    return Response.json({ success: false, message: "Cần ghi lý do vì sao không thu thập đủ số lượng." }, { status: 400 });
  }

  const { data: rawRows, error: rawError } = await supabaseAdmin!
    .from("raw_articles")
    .select("raw_id, source_id, publish_datetime_iso, crawl_datetime_iso")
    .eq("crawl_batch_id", parsed.data.batchId)
    .order("raw_id");
  if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });

  const allRawRows = rawRows ?? [];
  if (!allRawRows.length) return Response.json({ success: false, message: "Batch chưa có raw sample nào để nộp sang xử lý." }, { status: 400 });

  const { data: existingItems, error: existingError } = await supabaseAdmin!
    .from("processing_run_raw_items")
    .select("raw_id")
    .eq("collection_batch_id", parsed.data.batchId);
  if (existingError) {
    if (isMissingProcessingRunMigration(existingError)) return migrationRequiredResponse();
    return Response.json({ success: false, message: existingError.message }, { status: 500 });
  }

  const submittedRawIds = new Set((existingItems ?? []).map((item) => item.raw_id));
  const newRawRows = allRawRows.filter((row) => !submittedRawIds.has(row.raw_id));
  if (!newRawRows.length) return Response.json({ success: false, message: "Các raw sample hiện có của batch này đã được nộp sang xử lý trước đó." }, { status: 400 });

  const { count: runCount, error: runCountError } = await supabaseAdmin!
    .from("processing_runs")
    .select("*", { count: "exact", head: true })
    .eq("collection_batch_id", parsed.data.batchId);
  if (runCountError) {
    if (isMissingProcessingRunMigration(runCountError)) return migrationRequiredResponse();
    return Response.json({ success: false, message: runCountError.message }, { status: 500 });
  }

  const sequence = (runCount ?? 0) + 1;
  const nextRunCode = runCode(parsed.data.batchId, sequence);
  const rawIds = newRawRows.map((row) => row.raw_id);
  const publishDates = newRawRows.map((row) => row.publish_datetime_iso).filter(Boolean).sort();
  const sourceCount = new Set(newRawRows.map((row) => row.source_id)).size;

  const { count: imageCount, error: imageCountError } = await supabaseAdmin!
    .from("image_manifest")
    .select("*", { count: "exact", head: true })
    .in("raw_id", rawIds);
  if (imageCountError) return Response.json({ success: false, message: imageCountError.message }, { status: 500 });

  const snapshotPrefix = `raw_snapshot_v1.0_${dateKey()}_R`;
  const { count: snapshotCount, error: snapshotCountError } = await supabaseAdmin!
    .from("raw_snapshots")
    .select("*", { count: "exact", head: true })
    .like("snapshot_name", `${snapshotPrefix}%`);
  if (snapshotCountError) return Response.json({ success: false, message: snapshotCountError.message }, { status: 500 });
  const nextSnapshotName = snapshotName((snapshotCount ?? 0) + 1);

  const { data: snapshot, error: snapshotError } = await supabaseAdmin!
    .from("raw_snapshots")
    .insert({
      snapshot_name: nextSnapshotName,
      raw_manifest_path: `03_Processed_Data/01_Input_Snapshots/${nextSnapshotName}/articles_raw_snapshot.csv`,
      image_manifest_path: `03_Processed_Data/01_Input_Snapshots/${nextSnapshotName}/image_manifest_snapshot.csv`,
      crawl_log_path: `03_Processed_Data/01_Input_Snapshots/${nextSnapshotName}/crawl_log_snapshot.csv`,
      article_count: rawIds.length,
      image_count: imageCount ?? 0,
      source_count: sourceCount,
      publish_datetime_min: publishDates[0] ?? null,
      publish_datetime_max: publishDates[publishDates.length - 1] ?? null,
      manifest_sha256: manifestHash(rawIds),
      crawler_version: "viclickstance-web",
      created_by: auth.profile.id
    })
    .select("id, snapshot_name")
    .single();
  if (snapshotError) return Response.json({ success: false, message: snapshotError.message }, { status: 500 });

  const { data: run, error: runError } = await supabaseAdmin!
    .from("processing_runs")
    .insert({
      run_code: nextRunCode,
      collection_batch_id: parsed.data.batchId,
      raw_snapshot_id: snapshot.id,
      processing_version: "v0.1",
      status: "READY",
      handoff_type: parsed.data.handoffType,
      run_sequence: sequence,
      input_count: rawIds.length,
      submitted_by: auth.profile.id,
      submitted_at: new Date().toISOString(),
      started_by: auth.profile.id,
      run_note: `collection_batch=${parsed.data.batchId} | snapshot=${snapshot.snapshot_name}${parsed.data.shortfallReason ? ` | shortfall_reason=${parsed.data.shortfallReason.replaceAll("|", "/")}` : ""}`
    })
    .select("id, run_code")
    .single();
  if (runError) {
    if (isMissingProcessingRunMigration(runError)) return migrationRequiredResponse();
    return Response.json({ success: false, message: runError.message }, { status: 500 });
  }

  const itemRows = rawIds.map((rawId, index) => ({ processing_run_id: run.id, raw_id: rawId, collection_batch_id: parsed.data.batchId, ordinal: index + 1 }));
  const { error: itemsError } = await supabaseAdmin!.from("processing_run_raw_items").insert(itemRows);
  if (itemsError) {
    if (isMissingProcessingRunMigration(itemsError)) return migrationRequiredResponse();
    return Response.json({ success: false, message: itemsError.message }, { status: 500 });
  }

  const submittedTotal = submittedRawIds.size + rawIds.length;
  const nextStatus = parsed.data.handoffType === "FINAL" || submittedTotal >= batch.target_count ? "READY_FOR_PROCESSING" : "PARTIAL_PROCESSING";
  const batchNote = appendBatchNote(batch.batch_note, profileCode, rawIds.length, nextRunCode, parsed.data.handoffType, parsed.data.shortfallReason);
  const { error: updateError } = await supabaseAdmin!
    .from("collection_batches")
    .update({ status: nextStatus, batch_note: batchNote, updated_at: new Date().toISOString() })
    .eq("crawl_batch_id", parsed.data.batchId);
  if (updateError) return Response.json({ success: false, message: updateError.message }, { status: 500 });

  return Response.json({
    success: true,
    runId: run.id,
    runCode: run.run_code,
    snapshotName: snapshot.snapshot_name,
    rawCount: rawIds.length,
    submittedTotal,
    remaining: Math.max(0, batch.target_count - submittedTotal),
    handoffType: parsed.data.handoffType,
    collectionBatchStatus: nextStatus,
    message: `Đã tạo ${run.run_code} với ${rawIds.length} raw sample (${parsed.data.handoffType === "FINAL" ? "nộp cuối" : "nộp một phần"}).`
  });
}

