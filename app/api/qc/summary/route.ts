import { requireApiProfile } from "@/lib/api-auth";
import { loadQcWorkspaceData } from "@/lib/qc-data";

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  try {
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim().toLocaleLowerCase("vi-VN");
    const state = url.searchParams.get("state") ?? "ALL";
    const month = url.searchParams.get("month") ?? "ALL";
    const source = url.searchParams.get("source") ?? "ALL";
    const category = url.searchParams.get("category") ?? "ALL";
    const projectBatch = url.searchParams.get("projectBatch") ?? "ALL";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize") ?? 40) || 40));
    const workspace = await loadQcWorkspaceData();
    const filtered = workspace.rows.filter((row) => {
      if (state !== "ALL" && row.state !== state) return false;
      if (month !== "ALL" && row.publishMonth !== month) return false;
      if (source !== "ALL" && row.sourceId !== source) return false;
      if (category !== "ALL" && row.category !== category) return false;
      if (projectBatch !== "ALL" && row.projectBatchCode !== projectBatch) return false;
      if (!search) return true;
      return [row.sampleId, row.rawId, row.headline, row.sourceId, row.sourceName, row.category, row.projectBatchCode]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase("vi-VN").includes(search));
    });
    const offset = (page - 1) * pageSize;
    const facets = {
      months: [...new Set(workspace.rows.map((row) => row.publishMonth).filter(Boolean))].sort(),
      sources: [...new Set(workspace.rows.map((row) => row.sourceId).filter(Boolean))].sort(),
      categories: [...new Set(workspace.rows.map((row) => row.category).filter(Boolean))].sort(),
      projectBatches: [...new Set(workspace.rows.map((row) => row.projectBatchCode).filter(Boolean))].sort()
    };
    return Response.json({
      success: true,
      counts: workspace.counts,
      samples: filtered.slice(offset, offset + pageSize),
      pagination: { page, pageSize, total: filtered.length, totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)) },
      facets,
      generatedAt: workspace.generatedAt
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được dữ liệu QC." }, { status: 500 });
  }
}

