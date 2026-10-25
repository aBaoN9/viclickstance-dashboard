import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { processingRunAccessResponse } from "@/lib/processing-run-access";

const processedHeader = [
  "sample_id",
  "raw_id",
  "processing_version",
  "processing_datetime",
  "source_id",
  "source_name",
  "source_domain",
  "article_url",
  "final_url",
  "canonical_url_clean",
  "headline_raw",
  "headline_annotation",
  "headline_model",
  "lead_raw",
  "lead_clean",
  "body_excerpt_clean",
  "headline_char_count",
  "headline_word_count",
  "language_detected",
  "language_confidence",
  "category_raw",
  "subcategory_raw",
  "project_category",
  "project_category_status",
  "publish_datetime_iso",
  "updated_datetime_iso",
  "publish_month",
  "original_image_path",
  "standard_image_path",
  "thumbnail_image_path",
  "image_width",
  "image_height",
  "image_file_size",
  "image_sha256",
  "image_phash",
  "image_status",
  "image_duplicate_cluster_id",
  "duplicate_status",
  "duplicate_type",
  "duplicate_cluster_id",
  "suspected_republication",
  "event_cluster_id",
  "text_quality_status",
  "image_quality_status",
  "metadata_quality_status",
  "overall_status",
  "rejection_reason",
  "reviewer_id",
  "processing_note",
  "created_at",
  "updated_at"
] as const;

type ProcessedRow = Record<(typeof processedHeader)[number], string | number | boolean | null>;

function csvEscape(value: unknown) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function toCsv(rows: unknown[][]) {
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}

async function resolveRun(batchId: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId);
  const query = supabaseAdmin!.from("processing_runs").select("id, run_code, collection_batch_id, assigned_processor_code, status");
  const { data, error } = isUuid ? await query.eq("id", batchId).maybeSingle() : await query.eq("run_code", batchId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function rawIdsForRun(processingRunId: string) {
  const { data, error } = await supabaseAdmin!.from("processing_run_raw_items").select("raw_id").eq("processing_run_id", processingRunId).order("ordinal");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.raw_id);
}

async function processedRowsForRun(processingRunId: string) {
  const { data, error } = await supabaseAdmin!
    .from("processed_samples")
    .select(processedHeader.join(", "))
    .eq("processing_run_id", processingRunId)
    .order("sample_id");
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ProcessedRow[];
}

function rowsByHeader<T extends Record<string, unknown>>(header: readonly string[], rows: T[]) {
  return [header as unknown as string[], ...rows.map((row) => header.map((key) => row[key]))];
}

function countBy<T>(rows: T[], keyFn: (row: T) => string | null | undefined) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = keyFn(row) || "UNKNOWN";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right));
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "PROCESSING_MEMBER"]);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") ?? "";
  const kind = url.searchParams.get("kind") ?? "raw";
  if (!batchId) return Response.json({ success: false, message: "Thiếu batchId." }, { status: 400 });

  try {
    const run = await resolveRun(batchId);
    if (!run) return Response.json({ success: false, message: "Không tìm thấy processing run." }, { status: 404 });
    const denied = processingRunAccessResponse(auth.profile, run);
    if (denied) return denied;
    const rawIds = await rawIdsForRun(run.id);
    if (!rawIds.length) return Response.json({ success: false, message: "Processing run chưa có raw sample." }, { status: 400 });
    const filenameBase = run.run_code ?? run.id;

    if (["processed", "annotation-ready", "mapping", "rejection", "dedup", "image-report", "summary", "statistics", "event-clusters", "duplicate-clusters"].includes(kind)) {
      const processedRows = await processedRowsForRun(run.id);
      const validRows = processedRows.filter((row) => row.overall_status === "VALID");
      const rejectedRows = processedRows.filter((row) => row.overall_status === "REJECTED");

      if (kind === "processed") {
        return csvResponse(toCsv(rowsByHeader(processedHeader, processedRows)), `${filenameBase}_master_processed_v0.1.csv`);
      }

      if (kind === "annotation-ready") {
        return csvResponse(toCsv(rowsByHeader(processedHeader, validRows)), `${filenameBase}_master_annotation_ready_v0.9.csv`);
      }

      if (kind === "mapping") {
        const header = ["sample_id", "raw_id", "source_id", "canonical_url_clean", "processing_version"];
        return csvResponse(toCsv(rowsByHeader(header, validRows)), `${filenameBase}_sample_id_raw_id_mapping.csv`);
      }

      if (kind === "rejection") {
        const header = ["raw_id", "source_id", "headline_raw", "canonical_url_clean", "rejection_reason", "reviewer_id", "decision_datetime", "decision_note"];
        const rows = rejectedRows.map((row) => ({ ...row, decision_datetime: row.updated_at, decision_note: row.processing_note }));
        return csvResponse(toCsv(rowsByHeader(header, rows)), `${filenameBase}_Rejection_Report.csv`);
      }

      if (kind === "dedup") {
        const header = ["sample_id", "raw_id", "canonical_url_clean", "headline_annotation", "duplicate_status", "duplicate_type", "duplicate_cluster_id", "suspected_republication", "event_cluster_id", "processing_note"];
        const rows = processedRows.filter((row) => row.duplicate_status && row.duplicate_status !== "UNIQUE");
        return csvResponse(toCsv(rowsByHeader(header, rows)), `${filenameBase}_Deduplication_Report.csv`);
      }

      if (kind === "image-report") {
        const header = ["sample_id", "raw_id", "original_image_path", "standard_image_path", "thumbnail_image_path", "image_width", "image_height", "image_file_size", "image_sha256", "image_phash", "image_status", "image_duplicate_cluster_id", "image_quality_status", "overall_status", "rejection_reason"];
        return csvResponse(toCsv(rowsByHeader(header, processedRows)), `${filenameBase}_Image_Quality_Report.csv`);
      }

      if (kind === "event-clusters") {
        const header = ["event_cluster_id", "sample_count", "sample_ids", "raw_ids"];
        const clusters = countBy(validRows, (row) => String(row.event_cluster_id || "UNASSIGNED")).map(([clusterId, sampleCount]) => {
          const rows = validRows.filter((row) => String(row.event_cluster_id || "UNASSIGNED") === clusterId);
          return { event_cluster_id: clusterId, sample_count: sampleCount, sample_ids: rows.map((row) => row.sample_id).join(";"), raw_ids: rows.map((row) => row.raw_id).join(";") };
        });
        return csvResponse(toCsv(rowsByHeader(header, clusters)), `${filenameBase}_event_clusters.csv`);
      }

      if (kind === "duplicate-clusters") {
        const header = ["duplicate_cluster_id", "duplicate_status", "sample_count", "sample_ids", "raw_ids"];
        const rows = processedRows.filter((row) => row.duplicate_cluster_id || row.duplicate_status === "DUPLICATE" || row.duplicate_status === "REVIEW");
        const clusterIds = [...new Set(rows.map((row) => String(row.duplicate_cluster_id || row.duplicate_status || "REVIEW")))];
        const clusters = clusterIds.map((clusterId) => {
          const clusterRows = rows.filter((row) => String(row.duplicate_cluster_id || row.duplicate_status || "REVIEW") === clusterId);
          return { duplicate_cluster_id: clusterId, duplicate_status: clusterRows[0]?.duplicate_status ?? "REVIEW", sample_count: clusterRows.length, sample_ids: clusterRows.map((row) => row.sample_id).join(";"), raw_ids: clusterRows.map((row) => row.raw_id).join(";") };
        });
        return csvResponse(toCsv(rowsByHeader(header, clusters)), `${filenameBase}_duplicate_clusters.csv`);
      }

      if (kind === "statistics") {
        const rows = [
          ["group", "value", "count"],
          ...countBy(processedRows, (row) => String(row.source_id)).map(([value, count]) => ["source_id", value, count]),
          ...countBy(processedRows, (row) => String(row.project_category)).map(([value, count]) => ["project_category", value, count]),
          ...countBy(processedRows, (row) => String(row.publish_month)).map(([value, count]) => ["publish_month", value, count]),
          ...countBy(processedRows, (row) => String(row.overall_status)).map(([value, count]) => ["overall_status", value, count]),
          ...countBy(processedRows, (row) => String(row.image_quality_status)).map(([value, count]) => ["image_quality_status", value, count])
        ];
        return csvResponse(toCsv(rows), `${filenameBase}_Data_Statistics.csv`);
      }

      const duplicateCount = processedRows.filter((row) => row.duplicate_status === "DUPLICATE").length;
      const imageRejectedCount = processedRows.filter((row) => row.image_quality_status === "REJECT" || row.rejection_reason === "R09_INVALID_IMAGE").length;
      const nonVietnameseCount = processedRows.filter((row) => row.rejection_reason === "R02_INVALID_LANGUAGE").length;
      const sponsoredCount = processedRows.filter((row) => row.rejection_reason === "R06_SPONSORED_CONTENT").length;
      const rows = [
        ["metric", "value"],
        ["run_code", filenameBase],
        ["input_raw_samples", rawIds.length],
        ["processed_samples", processedRows.length],
        ["valid_samples", validRows.length],
        ["review_samples", processedRows.filter((row) => row.overall_status === "REVIEW").length],
        ["rejected_samples", rejectedRows.length],
        ["duplicate_samples", duplicateCount],
        ["invalid_images", imageRejectedCount],
        ["sponsored_content", sponsoredCount],
        ["non_vietnamese", nonVietnameseCount],
        ["source_count", countBy(processedRows, (row) => String(row.source_id)).length],
        ["category_count", countBy(processedRows, (row) => String(row.project_category)).length],
        ["month_count", countBy(processedRows, (row) => String(row.publish_month)).length],
        ["event_cluster_count", countBy(validRows, (row) => String(row.event_cluster_id || "UNASSIGNED")).length],
        ["duplicate_cluster_count", countBy(processedRows.filter((row) => row.duplicate_cluster_id), (row) => String(row.duplicate_cluster_id)).length]
      ];
      return csvResponse(toCsv(rows), `${filenameBase}_Processing_Summary.csv`);
    }

    if (kind === "image") {
      const { data, error } = await supabaseAdmin!.from("image_manifest").select("raw_id, image_url, local_image_path, image_extension, mime_type, image_width, image_height, file_size_bytes, sha256, download_status, is_main_image, is_placeholder, image_note").in("raw_id", rawIds);
      if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
      const header = ["raw_id", "image_url", "local_image_path", "image_extension", "mime_type", "image_width", "image_height", "file_size_bytes", "sha256", "download_status", "is_main_image", "is_placeholder", "image_note"];
      const csv = toCsv([header, ...(data ?? []).map((row) => header.map((key) => row[key as keyof typeof row]))]);
      return csvResponse(csv, `${filenameBase}_image_manifest.csv`);
    }

    if (kind === "checklist") {
      const rows = [["step", "status", "output"], ["Tiếp nhận raw", "pending", "raw_snapshot_v1.0"], ["Kiểm schema", "pending", "master_processed_v0.1"], ["Chuẩn hóa metadata", "pending", "master_processed_v0.2"], ["Làm sạch văn bản", "pending", "review_flags"], ["Lọc trùng", "pending", "master_processed_v0.3"], ["Kiểm ảnh", "pending", "master_processed_v0.4"], ["Gom sự kiện", "pending", "annotation_ready_v0.9"]];
      return csvResponse(toCsv(rows), `${filenameBase}_processing_checklist.csv`);
    }

    const { data, error } = await supabaseAdmin!
      .from("raw_articles")
      .select("raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, project_category, publish_datetime_iso, thumbnail_url, image_file_name, html_file_name, crawl_batch_id")
      .in("raw_id", rawIds)
      .order("raw_id");
    if (error) return Response.json({ success: false, message: error.message }, { status: 500 });
    const header = ["raw_id", "source_id", "source_name", "source_domain", "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "category_raw", "project_category", "publish_datetime_iso", "thumbnail_url", "image_file_name", "html_file_name", "crawl_batch_id"];
    const csv = toCsv([header, ...(data ?? []).map((row) => header.map((key) => row[key as keyof typeof row]))]);
    return csvResponse(csv, `${filenameBase}_raw_articles.csv`);
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không xuất được dữ liệu xử lý." }, { status: 500 });
  }
}

function csvResponse(csv: string, filename: string) {
  return new Response("\ufeff" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    }
  });
}
