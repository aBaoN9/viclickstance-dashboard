import { createHash } from "crypto";
import { z } from "zod";
import { processingMembers } from "@/lib/project-personnel";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isGoogleDriveConfigured, uploadProcessingInputSnapshotToDrive } from "@/lib/google-drive";

const schema = z.object({ batchId: z.string().min(1), assignee: z.string().regex(/^P0[1-9]$/).optional() });

function dateKey(date = new Date()) {
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

function manifestHash(rawIds: string[]) {
  return createHash("sha256").update(rawIds.join("\n")).digest("hex");
}

function snapshotNameForRun(runCode: string | null, runId: string) {
  const suffix = (runCode ?? runId).match(/_R(\d{2,4})$/)?.[1] ?? "01";
  return `raw_snapshot_v1.0_${dateKey()}_R${suffix}`;
}

function getProfileCode(fullName: string | null, email: string | null) {
  const nameCode = fullName?.match(/^[A-Z]\d{2}/)?.[0];
  const emailCode = email?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase();
  return nameCode ?? emailCode ?? null;
}

async function getActiveProcessor(code: string) {
  const roster = processingMembers.find((member) => member.code === code);
  if (!roster) return null;

  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);

  const user = (usersData.users ?? []).find((item) => (item.email ?? "").split("@")[0]?.toUpperCase() === code);
  if (!user) return null;

  const { data: profile, error: profileError } = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  if (!profile || profile.role !== "PROCESSING_MEMBER" || !profile.is_active) return null;

  return { ...roster, name: profile.full_name || roster.name };
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin giao xử lý chưa hợp lệ." }, { status: 400 });

  const isManager = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";
  const profileCode = getProfileCode(auth.profile.full_name, auth.profile.email);
  const assigneeCode = isManager ? parsed.data.assignee : profileCode;
  if (!assigneeCode) return Response.json({ success: false, message: "Không xác định được mã nhân sự xử lý." }, { status: 400 });

  let processor;
  try {
    processor = await getActiveProcessor(assigneeCode);
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không kiểm tra được nhân sự xử lý." }, { status: 500 });
  }
  if (!processor) return Response.json({ success: false, message: "Processor không hoạt động hoặc không tồn tại." }, { status: 400 });

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.data.batchId);
  const runQuery = supabaseAdmin!.from("processing_runs").select("id, run_code, run_note, status, assigned_processor_code, raw_snapshot_id, collection_batch_id");
  let { data: run, error: readError } = isUuid
    ? await runQuery.eq("id", parsed.data.batchId).maybeSingle()
    : await runQuery.eq("run_code", parsed.data.batchId).maybeSingle();

  if (readError) return Response.json({ success: false, message: readError.message }, { status: 500 });
  if (!run) return Response.json({ success: false, message: "Không tìm thấy processing run." }, { status: 404 });

  if (!["READY", "PROCESSING", "RUNNING"].includes(run.status)) {
    return Response.json({ success: false, message: "Batch đã nộp hoặc không còn ở trạng thái xử lý." }, { status: 409 });
  }

  if (run.assigned_processor_code && run.assigned_processor_code !== processor.code) {
    return Response.json({ success: false, message: `Batch này đang được ${run.assigned_processor_code} xử lý.` }, { status: 409 });
  }
  if (!isManager && run.status !== "READY" && run.assigned_processor_code !== processor.code) {
    return Response.json({ success: false, message: "Batch này chưa sẵn sàng hoặc đã bị khóa." }, { status: 409 });
  }

  if (!run.assigned_processor_code) {
    const { data: collectionBatch, error: collectionBatchError } = await supabaseAdmin!
      .from("collection_batches")
      .select("source_id")
      .eq("crawl_batch_id", run.collection_batch_id)
      .maybeSingle();
    if (collectionBatchError) return Response.json({ success: false, message: collectionBatchError.message }, { status: 500 });
    if (collectionBatch?.source_id) {
      const { data: source, error: sourceError } = await supabaseAdmin!
        .from("official_sources")
        .select("is_active")
        .eq("source_id", collectionBatch.source_id)
        .maybeSingle();
      if (sourceError) return Response.json({ success: false, message: sourceError.message }, { status: 500 });
      if (!source || source.is_active === false) {
        return Response.json({
          success: false,
          code: "SOURCE_SUSPENDED",
          message: "Nguồn đang tạm dừng theo quyết định PM. Batch chỉ được xem, chưa thể nhận xử lý."
        }, { status: 409 });
      }
    }

    const { data: claimedRun, error: claimError } = await supabaseAdmin!
      .from("processing_runs")
      .update({ status: "PROCESSING", assigned_processor_code: processor.code })
      .eq("id", run.id)
      .eq("status", "READY")
      .is("assigned_processor_code", null)
      .select("id, run_code, run_note, status, assigned_processor_code, raw_snapshot_id, collection_batch_id")
      .maybeSingle();

    if (claimError) return Response.json({ success: false, message: claimError.message }, { status: 500 });
    if (!claimedRun) {
      const { data: currentRun, error: currentError } = await supabaseAdmin!
        .from("processing_runs")
        .select("status, assigned_processor_code")
        .eq("id", run.id)
        .maybeSingle();
      if (currentError) return Response.json({ success: false, message: currentError.message }, { status: 500 });
      if (currentRun?.assigned_processor_code) return Response.json({ success: false, message: `Batch này vừa được ${currentRun.assigned_processor_code} nhận trước.` }, { status: 409 });
      return Response.json({ success: false, message: "Batch này không còn ở trạng thái sẵn sàng để nhận." }, { status: 409 });
    }
    run = claimedRun;
  }

  const { data: runItems, error: itemsError } = await supabaseAdmin!
    .from("processing_run_raw_items")
    .select("raw_id")
    .eq("processing_run_id", run.id)
    .order("ordinal");
  if (itemsError) return Response.json({ success: false, message: itemsError.message }, { status: 500 });
  const rawIds = (runItems ?? []).map((item) => item.raw_id as string);
  if (!rawIds.length) return Response.json({ success: false, message: "Processing run chưa có raw để tạo snapshot." }, { status: 400 });

  const [rawResult, imageResult, crawlResult] = await Promise.all([
    supabaseAdmin!.from("raw_articles").select("*").in("raw_id", rawIds).order("raw_id"),
    supabaseAdmin!.from("image_manifest").select("*").in("raw_id", rawIds).order("raw_id"),
    supabaseAdmin!.from("crawl_logs").select("*").in("raw_id", rawIds).order("raw_id")
  ]);
  const dataError = rawResult.error ?? imageResult.error ?? crawlResult.error;
  if (dataError) return Response.json({ success: false, message: dataError.message }, { status: 500 });

  let snapshotId = run.raw_snapshot_id as string | null;
  let snapshotRow: Record<string, unknown> | null = null;
  if (snapshotId) {
    const { data: existingSnapshot, error: snapshotReadError } = await supabaseAdmin!
      .from("raw_snapshots")
      .select("*")
      .eq("id", snapshotId)
      .maybeSingle();
    if (snapshotReadError) return Response.json({ success: false, message: snapshotReadError.message }, { status: 500 });
    snapshotRow = existingSnapshot as Record<string, unknown> | null;
  }

  if (!snapshotRow) {
    const publishDates = (rawResult.data ?? []).map((row: any) => row.publish_datetime_iso).filter(Boolean).sort();
    const snapshotName = snapshotNameForRun(run.run_code, run.id);
    const { data: createdSnapshot, error: snapshotCreateError } = await supabaseAdmin!
      .from("raw_snapshots")
      .insert({
        snapshot_name: snapshotName,
        raw_manifest_path: `03_Processed_Data/01_Input_Snapshots/${snapshotName}/articles_raw_snapshot.csv`,
        image_manifest_path: `03_Processed_Data/01_Input_Snapshots/${snapshotName}/image_manifest_snapshot.csv`,
        crawl_log_path: `03_Processed_Data/01_Input_Snapshots/${snapshotName}/crawl_log_snapshot.csv`,
        article_count: rawIds.length,
        image_count: imageResult.data?.length ?? 0,
        source_count: new Set((rawResult.data ?? []).map((row: any) => row.source_id)).size,
        publish_datetime_min: publishDates[0] ?? null,
        publish_datetime_max: publishDates[publishDates.length - 1] ?? null,
        manifest_sha256: manifestHash(rawIds),
        crawler_version: "viclickstance-web",
        created_by: auth.profile.id
      })
      .select("*")
      .single();
    if (snapshotCreateError) return Response.json({ success: false, message: snapshotCreateError.message }, { status: 500 });
    snapshotRow = createdSnapshot as Record<string, unknown>;
    snapshotId = createdSnapshot.id;
  }

  let driveMessage = "";
  if (isGoogleDriveConfigured() && snapshotRow) {
    try {
      const driveSnapshot = await uploadProcessingInputSnapshotToDrive({
        runCode: run.run_code ?? run.id,
        snapshotName: String(snapshotRow.snapshot_name),
        snapshotRow,
        articlesRawRows: rawResult.data ?? [],
        imageManifestRows: imageResult.data ?? [],
        crawlLogRows: crawlResult.data ?? []
      });
      await supabaseAdmin!.from("raw_snapshots").update({
        raw_manifest_path: `${driveSnapshot.basePath}/articles_raw_snapshot.csv`,
        image_manifest_path: `${driveSnapshot.basePath}/image_manifest_snapshot.csv`,
        crawl_log_path: `${driveSnapshot.basePath}/crawl_log_snapshot.csv`
      }).eq("id", snapshotId);
      driveMessage = ` Snapshot Drive: ${driveSnapshot.basePath}.`;
    } catch (driveError) {
      driveMessage = ` Snapshot Drive chưa đồng bộ: ${driveError instanceof Error ? driveError.message : "lỗi không xác định"}.`;
    }
  }

  const baseNote = (run.run_note ?? "").replace(/\s*processing_assignee=[A-Z]\d{2}\s*/g, " ").trim();
  const runNote = `${baseNote}${baseNote ? " | " : ""}processing_assignee=${processor.code}${snapshotRow ? ` | snapshot=${snapshotRow.snapshot_name}` : ""}`;
  const { error } = await supabaseAdmin!
    .from("processing_runs")
    .update({ status: "PROCESSING", assigned_processor_code: processor.code, raw_snapshot_id: snapshotId, run_note: runNote })
    .eq("id", run.id)
    .eq("assigned_processor_code", processor.code);

  if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
  return Response.json({ success: true, message: `Đã khóa ${run.run_code ?? run.id} cho ${processor.code}.${driveMessage}` });
}
