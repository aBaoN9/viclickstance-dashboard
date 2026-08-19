import { supabaseAdmin } from "@/lib/supabase-admin";

const foundationTables = [
  { table: "profiles", group: "access", label: "Profiles" },
  { table: "official_sources", group: "reference", label: "Official sources" },
  { table: "project_categories", group: "reference", label: "Project categories" },
  { table: "category_targets", group: "reference", label: "Category targets" },
  { table: "source_category_mappings", group: "reference", label: "Source-category mappings" },
  { table: "monthly_collection_plan", group: "reference", label: "Monthly collection plan" },
  { table: "guideline_documents", group: "governance", label: "Guidelines" },
  { table: "schema_dictionary", group: "governance", label: "Schema dictionary" },
  { table: "project_batches", group: "management", label: "Project batches" },
  { table: "batch_stage_assignments", group: "management", label: "Batch stage assignments" },
  { table: "member_assignments", group: "management", label: "Member assignments" },
  { table: "project_tracker", group: "management", label: "Project tracker" },
  { table: "source_plan", group: "management", label: "Source plan" },
  { table: "issue_logs", group: "governance", label: "Issue logs" },
  { table: "category_mapping_logs", group: "governance", label: "Category mapping logs" },
  { table: "collection_batches", group: "raw", label: "Collection batches" },
  { table: "raw_articles", group: "raw", label: "Raw articles" },
  { table: "image_manifest", group: "raw", label: "Image manifest" },
  { table: "crawl_logs", group: "raw", label: "Crawl logs" },
  { table: "raw_snapshots", group: "processing", label: "Raw snapshots" },
  { table: "processing_runs", group: "processing", label: "Processing runs" },
  { table: "processed_samples", group: "processing", label: "Processed samples" },
  { table: "event_clusters", group: "processing", label: "Event clusters" },
  { table: "annotation_batches", group: "annotation", label: "Annotation batches" },
  { table: "annotation_assignments", group: "annotation", label: "Annotation assignments" },
  { table: "annotation_drafts", group: "annotation", label: "Annotation drafts" },
  { table: "annotation_submissions", group: "annotation", label: "Annotation submissions" },
  { table: "qc_reviews", group: "qc", label: "QC reviews" },
  { table: "conflict_cases", group: "qc", label: "Conflict cases" },
  { table: "adjudication_decisions", group: "qc", label: "Adjudication decisions" },
  { table: "annotation_decision_logs", group: "qc", label: "Annotation decision logs" },
  { table: "dataset_versions", group: "final", label: "Dataset versions" },
  { table: "final_dataset_records", group: "final", label: "Final dataset records" },
  { table: "export_jobs", group: "final", label: "Export jobs" }
] as const;

function getBearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? "";
}

export async function GET(request: Request) {
  if (!supabaseAdmin) {
    return Response.json({ success: false, message: "Server Supabase client is not configured." }, { status: 500 });
  }

  const token = getBearerToken(request);
  if (!token) {
    return Response.json({ success: false, message: "Authentication is required." }, { status: 401 });
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    return Response.json({ success: false, message: "Invalid or expired session." }, { status: 401 });
  }

  const results = await Promise.all(foundationTables.map(async (item) => {
    const { count, error } = await supabaseAdmin!
      .from(item.table)
      .select("*", { count: "exact", head: true });
    return {
      ...item,
      count: count ?? 0,
      status: error ? "error" : "ok",
      message: error?.message ?? null
    };
  }));

  const totals = results.reduce<Record<string, number>>((acc, item) => {
    acc[item.group] = (acc[item.group] ?? 0) + item.count;
    return acc;
  }, {});

  const errors = results.filter((item) => item.status === "error");

  return Response.json({
    success: true,
    project: {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      ref: process.env.NEXT_PUBLIC_SUPABASE_URL?.match(/https:\/\/([^.]+)/)?.[1] ?? "unknown"
    },
    generatedAt: new Date().toISOString(),
    health: errors.length ? "needs_attention" : "connected",
    totals,
    tables: results,
    errors
  });
}
