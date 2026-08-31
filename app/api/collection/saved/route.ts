import { requireApiProfile } from "@/lib/api-auth";
import { type AppRole } from "@/lib/auth-roles";
import { supabaseAdmin } from "@/lib/supabase-admin";

const allowedRoles: AppRole[] = ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER", "PROCESSING_MEMBER"];
const rawSelectWithDriveStatus = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, drive_upload_status, drive_error, drive_uploaded_at, created_at, updated_at";
const rawSelectFallback = "raw_id, source_id, source_name, source_domain, article_url, canonical_url, headline_raw, lead_raw, body_excerpt_raw, category_raw, subcategory_raw, project_category, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, timezone, crawl_datetime_iso, author_raw, article_type, language, thumbnail_url, image_file_name, image_alt, image_caption, image_credit, html_file_name, http_status, page_status, collector_id, crawl_batch_id, collection_note, drive_html_path, drive_metadata_path, created_at, updated_at";

function missingDriveStatusColumn(message: string) {
  return /drive_upload_status|drive_error|drive_uploaded_at/i.test(message);
}

function buildRawQuery(selectColumns: string, batchId: string, collectorId: string, limit: number) {
  let query = supabaseAdmin!
    .from("raw_articles")
    .select(selectColumns)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (batchId) {
    query = query.eq("crawl_batch_id", batchId);
  } else if (collectorId) {
    query = query.eq("collector_id", collectorId);
  }

  return query;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, allowedRoles);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId")?.trim() ?? "";
  const projectBatchId = url.searchParams.get("projectBatchId")?.trim() ?? "";
  const collectorId = url.searchParams.get("collectorId")?.trim().toUpperCase() ?? "";
  const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 500);

  try {
    let rawResult = await buildRawQuery(rawSelectWithDriveStatus, batchId, collectorId, limit);
    let rawRows = rawResult.data;
    let rawError = rawResult.error;
    if (rawError && missingDriveStatusColumn(rawError.message)) {
      const fallbackResult = await buildRawQuery(rawSelectFallback, batchId, collectorId, limit);
      rawRows = (fallbackResult.data ?? []).map((raw: any) => ({ ...raw, drive_upload_status: "PENDING", drive_error: null, drive_uploaded_at: null }));
      rawError = fallbackResult.error;
    }
    if (rawError) return Response.json({ success: false, message: rawError.message }, { status: 500 });

    const normalizedRawRows = (rawRows ?? []) as Array<Record<string, any>>;
    const rawIds = normalizedRawRows.map((row) => row.raw_id).filter(Boolean);
    const batchIds = Array.from(new Set(normalizedRawRows.map((row) => row.crawl_batch_id).filter(Boolean)));

    const [imagesResult, logsResult, batchesResult] = await Promise.all([
      rawIds.length
        ? supabaseAdmin!.from("image_manifest").select("raw_id, image_url, local_image_path, image_extension, mime_type, image_width, image_height, file_size_bytes, download_status, is_main_image, is_placeholder, image_note").in("raw_id", rawIds)
        : Promise.resolve({ data: [], error: null }),
      rawIds.length
        ? supabaseAdmin!.from("crawl_logs").select("raw_id, request_id, requested_url, final_url, request_datetime, http_status, retry_count, content_type, elapsed_ms, error_type, error_message, crawler_version").in("raw_id", rawIds)
        : Promise.resolve({ data: [], error: null }),
      batchIds.length
        ? supabaseAdmin!.from("collection_batches").select("crawl_batch_id, project_batch_id, source_id, batch_month, project_category, target_count, assignee_code, range_start, range_end, status").in("crawl_batch_id", batchIds)
        : Promise.resolve({ data: [], error: null })
    ]);

    const relatedError = imagesResult.error ?? logsResult.error ?? batchesResult.error;
    if (relatedError) return Response.json({ success: false, message: relatedError.message }, { status: 500 });

    const imageByRawId = new Map((imagesResult.data ?? []).map((image: any) => [image.raw_id, image]));
    const logByRawId = new Map((logsResult.data ?? []).map((log: any) => [log.raw_id, log]));
    const batchById = new Map((batchesResult.data ?? []).map((batch: any) => [batch.crawl_batch_id, batch]));

    return Response.json({
      success: true,
      count: normalizedRawRows.length,
      items: normalizedRawRows.map((raw: any) => ({
        raw,
        image: imageByRawId.get(raw.raw_id) ?? null,
        crawlLog: logByRawId.get(raw.raw_id) ?? null,
        batch: batchById.get(raw.crawl_batch_id) ?? null
      }))
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Kh\u00f4ng t\u1ea3i \u0111\u01b0\u1ee3c raw \u0111\u00e3 l\u01b0u." }, { status: 500 });
  }
}
