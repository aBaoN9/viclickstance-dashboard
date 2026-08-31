import { requireApiProfile } from "@/lib/api-auth";
import { recordsToCsv } from "@/lib/google-drive";
import { loadProjectPreviewRows } from "@/lib/project-preview-data";

const presets = new Set(["ALL", "FINAL_READY", "WAITING_ROLE2", "WAITING_ANNOTATION", "WAITING_QC", "CONFLICT", "REJECTED", "DRIVE_MISMATCH"]);
const previewCsvHeaders = ["rawId", "sampleId", "headline", "sourceId", "sourceName", "category", "publishMonth", "articleUrl", "collectorId", "processorCode", "projectBatchCode", "collectionBatchId", "processingRunCode", "processingItemStatus", "processedStatus", "rejectionReason", "annotationAssignments", "annotationSubmissions", "qcState", "qcStatus", "conflictStatus", "finalReady", "driveStatus", "driveMetadataPath", "driveHtmlPath", "stage", "updatedAt", "finalVersions"];

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  try {
    const url = new URL(request.url);
    const preset = presets.has(url.searchParams.get("preset") ?? "") ? url.searchParams.get("preset")! : "ALL";
    const month = url.searchParams.get("month") ?? "ALL";
    const source = url.searchParams.get("source") ?? "ALL";
    const category = url.searchParams.get("category") ?? "ALL";
    const projectBatch = url.searchParams.get("projectBatch") ?? "ALL";
    const collectionBatch = url.searchParams.get("collectionBatch") ?? "ALL";
    const search = (url.searchParams.get("search") ?? "").trim().toLocaleLowerCase("vi-VN");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize") ?? 50) || 50));
    const workspace = await loadProjectPreviewRows();
    const filtered = workspace.rows.filter((row) => {
      if (month !== "ALL" && row.publishMonth !== month) return false;
      if (source !== "ALL" && row.sourceId !== source) return false;
      if (category !== "ALL" && row.category !== category) return false;
      if (projectBatch !== "ALL" && row.projectBatchCode !== projectBatch) return false;
      if (collectionBatch !== "ALL" && row.collectionBatchId !== collectionBatch) return false;
      if (preset === "FINAL_READY" && !row.finalReady) return false;
      if (preset === "WAITING_ROLE2" && !["RAW_ONLY", "WAITING_ROLE2", "ROLE2_REVIEW"].includes(row.stage)) return false;
      if (preset === "WAITING_ANNOTATION" && row.stage !== "ANNOTATION") return false;
      if (preset === "WAITING_QC" && row.stage !== "WAITING_QC") return false;
      if (preset === "CONFLICT" && row.conflictStatus !== "OPEN") return false;
      if (preset === "REJECTED" && !["ROLE2_REJECTED"].includes(row.stage) && row.qcStatus !== "REJECT") return false;
      if (preset === "DRIVE_MISMATCH" && row.driveStatus === "SUCCESS") return false;
      if (!search) return true;
      return [row.rawId, row.sampleId, row.headline, row.sourceId, row.sourceName, row.category, row.projectBatchCode, row.collectionBatchId].filter(Boolean).some((value) => String(value).toLocaleLowerCase("vi-VN").includes(search));
    });
    if (url.searchParams.get("format") === "csv") {
      const csv = recordsToCsv(filtered.map(({ finalVersions, ...row }) => ({ ...row, finalVersions: finalVersions.join("|") })), previewCsvHeaders);
      return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="ViClickStance_DRAFT_PREVIEW.csv"', "X-ViClickStance-Preview": "DRAFT-NOT-OFFICIAL" } });
    }
    const offset = (page - 1) * pageSize;
    const stageCounts = workspace.rows.reduce<Record<string, number>>((acc, row) => { acc[row.stage] = (acc[row.stage] ?? 0) + 1; return acc; }, {});
    return Response.json({
      success: true,
      notice: "BẢN XEM TRƯỚC – CHƯA PHẢI DATASET CHÍNH THỨC",
      generatedAt: workspace.generatedAt,
      counts: { totalRaw: workspace.rows.length, finalReady: workspace.rows.filter((row) => row.finalReady).length, finalExported: workspace.rows.filter((row) => row.finalVersions.length).length, driveMismatch: workspace.rows.filter((row) => row.driveStatus !== "SUCCESS").length, stages: stageCounts },
      rows: filtered.slice(offset, offset + pageSize),
      pagination: { page, pageSize, total: filtered.length, totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)) },
      facets: { months: [...new Set(workspace.rows.map((row) => row.publishMonth).filter(Boolean))].sort(), sources: [...new Set(workspace.rows.map((row) => row.sourceId).filter(Boolean))].sort(), categories: [...new Set(workspace.rows.map((row) => row.category).filter(Boolean))].sort(), projectBatches: [...new Set(workspace.rows.map((row) => row.projectBatchCode).filter(Boolean))].sort(), collectionBatches: [...new Set(workspace.rows.map((row) => row.collectionBatchId).filter(Boolean))].sort() }
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tạo được bản xem trước." }, { status: 500 });
  }
}
