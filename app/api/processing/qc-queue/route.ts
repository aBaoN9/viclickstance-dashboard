import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { isGoogleDriveConfigured, uploadProcessedSampleToDrive } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";

const rejectionReasons = [
  "R01_MISSING_HEADLINE", "R02_INVALID_LANGUAGE", "R03_INVALID_DATE", "R04_OUTSIDE_DATE_RANGE",
  "R05_INVALID_PAGE", "R06_SPONSORED_CONTENT", "R07_EXACT_DUPLICATE", "R08_NEAR_DUPLICATE",
  "R09_INVALID_IMAGE", "R10_IMAGE_ARTICLE_MISMATCH", "R11_PAYWALL_OR_LOGIN",
  "R12_CRAWLER_EXTRACTION_ERROR", "R13_MISSING_REQUIRED_METADATA", "R14_OTHER"
] as const;

const decisionSchema = z.object({
  sampleId: z.string().regex(/^VCS\d{7}$/),
  expectedUpdatedAt: z.string().min(1),
  decision: z.enum(["APPROVE_VALID", "CONFIRM_REJECTED"]),
  rejectionReason: z.enum(rejectionReasons).optional().nullable(),
  decisionNote: z.string().trim().min(3).max(1000)
});

type ProcessingDecision = {
  decision: "APPROVE_VALID" | "CONFIRM_REJECTED";
  decidedAt: string;
  decidedBy: string;
  note: string;
  rejectionReason: string | null;
};

function memberCode(email: string | null) {
  return email?.split("@")[0]?.trim().toUpperCase() || "PM";
}

function readLatestDecision(note: unknown): ProcessingDecision | null {
  const lines = String(note ?? "").split(/\r?\n/).filter((line) => line.startsWith("PM_ROLE2_QC="));
  for (const line of lines.reverse()) {
    try {
      return JSON.parse(line.slice("PM_ROLE2_QC=".length)) as ProcessingDecision;
    } catch {}
  }
  return null;
}

function appendDecision(note: unknown, decision: ProcessingDecision) {
  const current = String(note ?? "").trim();
  return `${current ? `${current}\n` : ""}PM_ROLE2_QC=${JSON.stringify(decision)}`;
}

function isCurrentDecision(decision: ProcessingDecision | null, updatedAt: unknown) {
  if (!decision) return false;
  const decidedAtMs = Date.parse(decision.decidedAt);
  const updatedAtMs = Date.parse(String(updatedAt ?? ""));
  return Number.isFinite(decidedAtMs) && Number.isFinite(updatedAtMs) && decidedAtMs >= updatedAtMs;
}

const qcSelect = "sample_id, raw_id, processing_run_id, source_id, source_name, project_category, headline_raw, headline_annotation, lead_raw, lead_clean, body_excerpt_clean, canonical_url_clean, publish_datetime_iso, publish_month, original_image_path, standard_image_path, thumbnail_image_path, image_width, image_height, image_file_size, image_status, project_category_status, text_quality_status, image_quality_status, metadata_quality_status, duplicate_status, overall_status, rejection_reason, processing_note, reviewer_id, updated_at";

async function loadPendingProcessedSamples() {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin!
      .from("processed_samples")
      .select(qcSelect)
      .in("overall_status", ["REVIEW", "REJECTED"])
      .order("updated_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

async function queryByValues(table: string, select: string, column: string, values: string[]) {
  if (!values.length) return [];
  const rows: any[] = [];
  for (let index = 0; index < values.length; index += 200) {
    const chunk = values.slice(index, index + 200);
    const { data, error } = await supabaseAdmin!.from(table).select(select).in(column, chunk);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function downstreamUsage(sampleId: string) {
  const [assignment, submission, qc, final] = await Promise.all([
    supabaseAdmin!.from("annotation_assignments").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("annotation_submissions").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("qc_reviews").select("id", { count: "exact", head: true }).eq("sample_id", sampleId),
    supabaseAdmin!.from("final_dataset_records").select("sample_id", { count: "exact", head: true }).eq("sample_id", sampleId)
  ]);
  for (const result of [assignment, submission, qc, final]) if (result.error) throw new Error(result.error.message);
  return {
    annotationAssignments: assignment.count ?? 0,
    annotationSubmissions: submission.count ?? 0,
    qcReviews: qc.count ?? 0,
    finalRecords: final.count ?? 0
  };
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;

  try {
    const candidateRows = await loadPendingProcessedSamples();
    const runIds = [...new Set(candidateRows.map((sample) => sample.processing_run_id).filter(Boolean))];
    const sampleIds = candidateRows.map((sample) => sample.sample_id);
    const rawIds = candidateRows.map((sample) => sample.raw_id);
    const [runs, rawRows, imageRows, assignments, submissions, qcRows, finalRows, resolvedResult] = await Promise.all([
      queryByValues("processing_runs", "id, run_code, collection_batch_id, assigned_processor_code, status", "id", runIds),
      queryByValues("raw_articles", "raw_id, headline_raw, lead_raw, body_excerpt_raw, publish_datetime_iso, thumbnail_url, image_file_name, collection_note, crawl_batch_id", "raw_id", rawIds),
      queryByValues("image_manifest", "raw_id, image_url, local_image_path, image_width, image_height, file_size_bytes, download_status, image_note", "raw_id", rawIds),
      queryByValues("annotation_assignments", "sample_id", "sample_id", sampleIds),
      queryByValues("annotation_submissions", "sample_id", "sample_id", sampleIds),
      queryByValues("qc_reviews", "sample_id", "sample_id", sampleIds),
      queryByValues("final_dataset_records", "sample_id", "sample_id", sampleIds),
      supabaseAdmin!.from("processed_samples").select("sample_id", { count: "exact", head: true }).like("processing_note", "%PM_ROLE2_QC=%")
    ]);
    if (resolvedResult.error) throw new Error(resolvedResult.error.message);

    const runById = new Map(runs.map((run) => [run.id, run]));
    const rawById = new Map(rawRows.map((raw) => [raw.raw_id, raw]));
    const imageByRawId = new Map(imageRows.map((image) => [image.raw_id, image]));
    const collectionBatchIds = [...new Set(runs.map((run) => run.collection_batch_id).filter(Boolean))];
    const collectionBatches = await queryByValues("collection_batches", "crawl_batch_id, batch_month, source_id, project_category", "crawl_batch_id", collectionBatchIds);
    const collectionBatchById = new Map(collectionBatches.map((batch) => [batch.crawl_batch_id, batch]));
    const usedSamples = new Set([
      ...assignments.map((row) => row.sample_id),
      ...submissions.map((row) => row.sample_id),
      ...qcRows.map((row) => row.sample_id),
      ...finalRows.map((row) => row.sample_id)
    ]);
    const rows = candidateRows.map((sample) => {
      const run = sample.processing_run_id ? runById.get(sample.processing_run_id) : null;
      const raw = rawById.get(sample.raw_id);
      const image = imageByRawId.get(sample.raw_id);
      const collectionBatch = run?.collection_batch_id ? collectionBatchById.get(run.collection_batch_id) : null;
      const decision = readLatestDecision(sample.processing_note);
      return {
        sampleId: sample.sample_id,
        rawId: sample.raw_id,
        sourceId: sample.source_id,
        sourceName: sample.source_name,
        category: sample.project_category,
        headlineRaw: sample.headline_raw,
        headlineAnnotation: sample.headline_annotation,
        leadRaw: raw?.lead_raw ?? sample.lead_raw,
        leadClean: sample.lead_clean,
        bodyExcerptRaw: raw?.body_excerpt_raw ?? null,
        bodyExcerptClean: sample.body_excerpt_clean,
        canonicalUrl: sample.canonical_url_clean,
        publishDatetime: sample.publish_datetime_iso ?? raw?.publish_datetime_iso ?? null,
        expectedMonth: collectionBatch?.batch_month ?? null,
        imageUrl: image?.image_url ?? raw?.thumbnail_url ?? null,
        imagePath: sample.standard_image_path ?? sample.original_image_path ?? image?.local_image_path ?? null,
        imageWidth: sample.image_width ?? image?.image_width ?? null,
        imageHeight: sample.image_height ?? image?.image_height ?? null,
        imageFileSize: sample.image_file_size ?? image?.file_size_bytes ?? null,
        imageStatus: sample.image_status ?? image?.download_status ?? null,
        imageNote: image?.image_note ?? null,
        collectionNote: raw?.collection_note ?? null,
        projectCategoryStatus: sample.project_category_status,
        textQualityStatus: sample.text_quality_status,
        imageQualityStatus: sample.image_quality_status,
        metadataQualityStatus: sample.metadata_quality_status,
        duplicateStatus: sample.duplicate_status,
        overallStatus: sample.overall_status,
        rejectionReason: sample.rejection_reason,
        processingNote: sample.processing_note,
        processorCode: run?.assigned_processor_code ?? "--",
        runCode: run?.run_code ?? null,
        runStatus: run?.status ?? null,
        downstreamLocked: usedSamples.has(sample.sample_id),
        decision,
        updatedAt: sample.updated_at
      };
    });
    const pending = rows.filter((row) => !isCurrentDecision(row.decision, row.updatedAt) && (row.overallStatus === "REVIEW" || row.overallStatus === "REJECTED"));
    return Response.json({
      success: true,
      counts: {
        pending: pending.length,
        pendingReview: pending.filter((row) => row.overallStatus === "REVIEW").length,
        pendingRejected: pending.filter((row) => row.overallStatus === "REJECTED").length,
        downstreamLocked: pending.filter((row) => row.downstreamLocked).length,
        resolved: resolvedResult.count ?? 0
      },
      pending,
      resolved: [],
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được hàng đợi duyệt Role 2." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Quyết định duyệt Role 2 chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });

  try {
    const { data: sample, error } = await supabaseAdmin!
      .from("processed_samples")
      .select("*")
      .eq("sample_id", parsed.data.sampleId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!sample) return Response.json({ success: false, message: "Không tìm thấy processed sample." }, { status: 404 });
    if (sample.updated_at !== parsed.data.expectedUpdatedAt) {
      return Response.json({ success: false, code: "PROCESSING_QC_STALE", message: "Mẫu vừa được cập nhật ở nơi khác. Hãy làm mới hàng đợi trước khi quyết định." }, { status: 409 });
    }
    if (sample.overall_status !== "REVIEW" && sample.overall_status !== "REJECTED") {
      return Response.json({ success: false, code: "PROCESSING_QC_NOT_PENDING", message: `Mẫu hiện là ${sample.overall_status}, không còn nằm trong hàng đợi Role 2.` }, { status: 409 });
    }
    const usage = await downstreamUsage(sample.sample_id);
    if (Object.values(usage).some((count) => count > 0)) {
      return Response.json({ success: false, code: "PROCESSING_QC_DOWNSTREAM_LOCKED", message: "Mẫu đã có dữ liệu ở Role 3/QC/final nên không được sửa tại hàng đợi Role 2.", usage }, { status: 409 });
    }

    const decidedAt = new Date().toISOString();
    const decision: ProcessingDecision = {
      decision: parsed.data.decision,
      decidedAt,
      decidedBy: memberCode(auth.profile.email),
      note: parsed.data.decisionNote,
      rejectionReason: parsed.data.rejectionReason ?? null
    };
    const updates: Record<string, unknown> = {
      reviewer_id: auth.profile.id,
      processing_note: appendDecision(sample.processing_note, decision),
      updated_at: decidedAt
    };

    if (parsed.data.decision === "APPROVE_VALID") {
      if (sample.overall_status !== "REVIEW") {
        return Response.json({ success: false, message: "Mẫu REJECTED phải được Role 2 sửa lại trước khi có thể duyệt VALID." }, { status: 409 });
      }
      const qualityStatuses = [sample.project_category_status, sample.text_quality_status, sample.image_quality_status, sample.metadata_quality_status];
      if (qualityStatuses.includes("REJECT") || sample.duplicate_status === "DUPLICATE") {
        return Response.json({ success: false, message: "Mẫu còn check REJECT/DUPLICATE; hãy xác nhận loại hoặc yêu cầu Role 2 sửa, không thể duyệt VALID." }, { status: 409 });
      }
      if (!sample.headline_annotation || !sample.canonical_url_clean || !sample.publish_datetime_iso || (!sample.thumbnail_image_path && !sample.original_image_path)) {
        return Response.json({ success: false, message: "Mẫu thiếu headline, URL, ngày hoặc đường dẫn ảnh nên chưa đủ điều kiện VALID." }, { status: 409 });
      }
      Object.assign(updates, {
        project_category_status: "PASS",
        text_quality_status: "PASS",
        image_quality_status: "PASS",
        metadata_quality_status: "PASS",
        duplicate_status: "UNIQUE",
        overall_status: "VALID",
        rejection_reason: null
      });
    } else {
      if (!parsed.data.rejectionReason) {
        return Response.json({ success: false, message: "Xác nhận loại cần chọn rejection_reason theo guide." }, { status: 400 });
      }
      Object.assign(updates, { overall_status: "REJECTED", rejection_reason: parsed.data.rejectionReason });
    }

    const { data: updated, error: updateError } = await supabaseAdmin!
      .from("processed_samples")
      .update(updates)
      .eq("sample_id", sample.sample_id)
      .eq("updated_at", parsed.data.expectedUpdatedAt)
      .select("*")
      .maybeSingle();
    if (updateError) throw new Error(updateError.message);
    if (!updated) return Response.json({ success: false, code: "PROCESSING_QC_STALE", message: "Mẫu vừa thay đổi trước khi ghi quyết định. Hãy làm mới và thử lại." }, { status: 409 });

    await supabaseAdmin!
      .from("processing_run_raw_items")
      .update({ item_status: updated.overall_status === "VALID" ? "PROCESSED" : "REJECTED" })
      .eq("processing_run_id", updated.processing_run_id)
      .eq("raw_id", updated.raw_id);

    let drive = null;
    let driveWarning = "";
    if (isGoogleDriveConfigured()) {
      const { data: run, error: runError } = await supabaseAdmin!
        .from("processing_runs")
        .select("id, run_code")
        .eq("id", updated.processing_run_id)
        .maybeSingle();
      if (runError) throw new Error(runError.message);
      try {
        drive = await uploadProcessedSampleToDrive({
          runCode: run?.run_code ?? run?.id ?? String(updated.processing_run_id),
          sampleId: updated.sample_id,
          rawId: updated.raw_id,
          overallStatus: updated.overall_status,
          processedRow: updated,
          annotationReadyRow: updated.overall_status === "VALID" ? {
            sample_id: updated.sample_id,
            raw_id: updated.raw_id,
            headline_annotation: updated.headline_annotation,
            source_id: updated.source_id,
            category: updated.project_category,
            canonical_url: updated.canonical_url_clean,
            event_cluster_id: updated.event_cluster_id ?? "",
            annotation_batch_id: run?.run_code ?? run?.id ?? String(updated.processing_run_id)
          } : null,
          issueRow: updated.overall_status === "REJECTED" ? {
            decision_datetime: decidedAt,
            raw_id: updated.raw_id,
            source: updated.source_name || updated.source_id,
            headline_raw: updated.headline_raw,
            canonical_url_clean: updated.canonical_url_clean,
            rejection_reason: updated.rejection_reason,
            reviewer_id: auth.profile.id,
            decision_note: parsed.data.decisionNote
          } : null
        });
      } catch (driveError) {
        driveWarning = driveError instanceof Error ? driveError.message : "Không đồng bộ được quyết định lên Drive.";
      }
    } else {
      driveWarning = "Google Drive chưa được cấu hình trên server.";
    }

    return Response.json({ success: true, sampleId: updated.sample_id, overallStatus: updated.overall_status, drive, driveWarning, message: driveWarning ? `Đã lưu quyết định trên Supabase; Drive cần đồng bộ lại: ${driveWarning}` : `Đã chốt ${updated.sample_id} thành ${updated.overall_status} và đồng bộ Drive.` });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không lưu được quyết định duyệt Role 2." }, { status: 500 });
  }
}
