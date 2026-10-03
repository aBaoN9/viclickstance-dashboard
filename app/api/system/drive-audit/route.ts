import { requireApiProfile } from "@/lib/api-auth";
import { auditDrivePaths } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const maxDuration = 300;

async function allRows<T>(table: string, select: string) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin!.from(table).select(select).range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) return rows;
  }
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  if (!supabaseAdmin) return Response.json({ success: false, message: "Thiếu cấu hình Supabase trên server." }, { status: 500 });

  try {
    const [rawRows, processingRows, annotationRows, versionRows] = await Promise.all([
      allRows<{ raw_id: string; drive_upload_status: string; drive_html_path: string | null; drive_metadata_path: string | null }>("raw_articles", "raw_id,drive_upload_status,drive_html_path,drive_metadata_path"),
      allRows<{ run_code: string; status: string; output_drive_path: string | null }>("processing_runs", "run_code,status,output_drive_path"),
      allRows<{ annotation_batch_id: string; drive_export_path: string | null }>("annotation_batches", "annotation_batch_id,drive_export_path"),
      allRows<{ version: string; dataset_path: string; data_dictionary_path: string | null; datasheet_path: string | null; statistics_path: string | null; changelog_path: string | null }>("dataset_versions", "version,dataset_path,data_dictionary_path,datasheet_path,statistics_path,changelog_path")
    ]);
    const targets = [
      ...rawRows.filter((row) => row.drive_upload_status !== "SUCCESS").flatMap((row) => [row.drive_html_path, row.drive_metadata_path].filter(Boolean).map((path) => ({ layer: "RAW", entityId: row.raw_id, path: path as string }))),
      ...processingRows.filter((row) => ["READY_FOR_ANNOTATION", "COMPLETED"].includes(row.status) && row.output_drive_path).map((row) => ({ layer: "PROCESSING", entityId: row.run_code, path: row.output_drive_path as string })),
      ...annotationRows.filter((row) => row.drive_export_path).map((row) => ({ layer: "ANNOTATION", entityId: row.annotation_batch_id, path: row.drive_export_path as string })),
      ...versionRows.flatMap((row) => [row.dataset_path, row.data_dictionary_path, row.datasheet_path, row.statistics_path, row.changelog_path].filter(Boolean).map((path) => ({ layer: "FINAL", entityId: row.version, path: path as string })))
    ];
    const audits = await auditDrivePaths(targets.map((target) => target.path));
    const auditByPath = new Map(audits.map((audit) => [audit.path, audit]));
    const results = targets.map((target) => ({ ...target, ...(auditByPath.get(target.path) ?? { exists: false, error: "Không nhận được kết quả audit." }) }));
    return Response.json({ success: true, scope: "targeted", generatedAt: new Date().toISOString(), summary: { checked: results.length, exists: results.filter((item) => item.exists).length, missing: results.filter((item) => !item.exists && !item.error).length, unknown: results.filter((item) => !item.exists && Boolean(item.error)).length }, results });
  } catch (error) {
    return Response.json({ success: false, code: "DRIVE_AUDIT_FAILED", message: error instanceof Error ? error.message : "Không audit được Drive." }, { status: 500 });
  }
}
