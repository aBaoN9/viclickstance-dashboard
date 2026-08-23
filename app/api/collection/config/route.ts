import { requireApiProfile } from "@/lib/api-auth";
import { officialSourceById, SOURCE_CATEGORY_MATRIX, sourceMatchesGuide } from "@/lib/viclickstance-schema";
import { supabaseAdmin } from "@/lib/supabase-admin";

const PAGE_SIZE = 1000;

async function fetchAllCollectionBatches(selectColumns: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabaseAdmin!
      .from("collection_batches")
      .select(selectColumns)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { data: rows, error: null };
}

async function getActiveCollectors() {
  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const collectorUsers = usersData.users
    .map((user) => ({ id: user.id, code: user.email?.split("@")[0]?.toUpperCase() ?? "", email: user.email ?? null }))
    .filter((user) => /^C\d{2}$/.test(user.code));
  if (!collectorUsers.length) return [];

  const { data: profiles, error: profilesError } = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .in("id", collectorUsers.map((user) => user.id));
  if (profilesError) throw new Error(profilesError.message);

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return collectorUsers
    .map((user) => ({ ...user, profile: profileById.get(user.id) }))
    .filter((user) => user.profile?.role === "COLLECTION_MEMBER" && user.profile?.is_active)
    .map((user) => ({ code: user.code, email: user.email, name: user.profile?.full_name || user.code }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

async function getCollectionBatches() {
  const withWorkflowColumns = await fetchAllCollectionBatches("crawl_batch_id, project_batch_id, source_id, batch_month, project_category, target_count, next_sequence, assignee_code, status, range_start, range_end");

  if (!withWorkflowColumns.error) return withWorkflowColumns;

  return fetchAllCollectionBatches("crawl_batch_id, source_id, batch_month, project_category, target_count, next_sequence, assignee_code, status");
}

async function getRawCountsByBatch(batchIds: string[]) {
  const counts = new Map<string, number>();
  const uniqueBatchIds = [...new Set(batchIds.filter(Boolean))];
  const chunkSize = 200;
  for (let index = 0; index < uniqueBatchIds.length; index += chunkSize) {
    const chunk = uniqueBatchIds.slice(index, index + chunkSize);
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabaseAdmin!
        .from("raw_articles")
        .select("crawl_batch_id")
        .in("crawl_batch_id", chunk)
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        if (!row.crawl_batch_id) continue;
        counts.set(row.crawl_batch_id, (counts.get(row.crawl_batch_id) ?? 0) + 1);
      }
      if (!data || data.length < PAGE_SIZE) break;
    }
  }
  return counts;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request);
  if ("response" in auth) return auth.response;

  try {
    const [sourcesResult, categoriesResult, batchesResult, activeCollectors] = await Promise.all([
      supabaseAdmin!.from("official_sources").select("source_id, source_name, source_domain, final_target, is_active").order("source_id"),
      supabaseAdmin!.from("project_categories").select("project_category, category_name, category_note").order("project_category"),
      getCollectionBatches(),
      getActiveCollectors()
    ]);

    const error = sourcesResult.error ?? categoriesResult.error ?? batchesResult.error;
    if (error) {
      return Response.json({ success: false, message: error.message }, { status: 500 });
    }

    const workflowBatches = (batchesResult.data ?? []).filter((batch: any) => Boolean(batch.project_batch_id));
    const projectBatchIds = [...new Set(workflowBatches.map((batch: any) => batch.project_batch_id).filter(Boolean))];
    const { data: projectBatches, error: projectBatchError } = projectBatchIds.length ? await supabaseAdmin!
      .from("project_batches")
      .select("id, project_batch_code, batch_title, target_count, month_start, month_end, deadline, status")
      .in("id", projectBatchIds) : { data: [], error: null };
    if (projectBatchError) return Response.json({ success: false, message: projectBatchError.message }, { status: 500 });
    const projectBatchMap = new Map((projectBatches ?? []).map((batch) => [batch.id, batch]));
    const rawCountsByBatch = await getRawCountsByBatch(workflowBatches.map((batch: any) => batch.crawl_batch_id));

    return Response.json({
      success: true,
      sources: (sourcesResult.data ?? []).map((source) => {
        const expected = officialSourceById(source.source_id);
        return {
          id: source.source_id,
          name: source.source_name,
          domain: source.source_domain,
          finalTarget: source.final_target ?? 0,
          isActive: source.is_active ?? true,
          isGuideAligned: sourceMatchesGuide(source.source_id, source.source_domain),
          expectedName: expected?.name ?? null,
          expectedDomain: expected?.domain ?? null,
          allowedCategories: expected ? [...SOURCE_CATEGORY_MATRIX[expected.id]] : []
        };
      }),
      categories: (categoriesResult.data ?? []).map((category) => ({
        code: category.project_category,
        name: category.category_name,
        note: category.category_note ?? "",
        isActive: true
      })),
      activeCollectors,
      batches: workflowBatches.map((batch: any) => {
        const projectBatch = batch.project_batch_id ? projectBatchMap.get(batch.project_batch_id) : null;
        return {
        id: batch.crawl_batch_id,
        projectBatchId: batch.project_batch_id ?? null,
        projectBatchCode: projectBatch?.project_batch_code ?? null,
        projectBatchTitle: projectBatch?.batch_title ?? null,
        projectBatchTarget: projectBatch?.target_count ?? null,
        projectBatchMonthStart: projectBatch?.month_start ?? null,
        projectBatchMonthEnd: projectBatch?.month_end ?? null,
        projectBatchDeadline: projectBatch?.deadline ?? null,
        sourceId: batch.source_id,
        month: batch.batch_month,
        category: batch.project_category,
        target: batch.target_count ?? 25,
        nextSequence: batch.next_sequence ?? batch.range_start ?? 1,
        assignee: batch.assignee_code ?? "",
        status: batch.status ?? "OPEN",
        rangeStart: batch.range_start ?? 1,
        rangeEnd: batch.range_end ?? ((batch.range_start ?? 1) + (batch.target_count ?? 25) - 1),
        collected: rawCountsByBatch.get(batch.crawl_batch_id) ?? 0
        };
      })
    });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Kh\u00f4ng t\u1ea3i \u0111\u01b0\u1ee3c c\u1ea5u h\u00ecnh thu th\u1eadp." }, { status: 500 });
  }
}

