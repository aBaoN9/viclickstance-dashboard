import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { OFFICIAL_SOURCE_ID_PATTERN, sourceCategoryAllowed } from "@/lib/viclickstance-schema";

const planSchema = z.object({
  totalTarget: z.number().int().min(1).max(15000),
  sources: z.array(z.string().regex(OFFICIAL_SOURCE_ID_PATTERN)).min(1).max(10),
  categories: z.array(z.string().min(1).max(64)).min(1).max(10),
  months: z.array(z.string().regex(/^\d{4}-\d{2}$/)).min(1).max(12),
  assignees: z.array(z.string().regex(/^C\d{2}$/i)).min(1).max(4),
  note: z.string().trim().max(500).optional()
});

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function batchPrefix(sourceId: string, month: string, category: string) {
  return `COL_${sourceId}_${month.replace("-", "")}_${category}`;
}

function nextBatchNumber(existingIds: string[], prefix: string) {
  const usedNumbers = existingIds
    .map((id) => id.match(new RegExp(`^${prefix}_B(\d+)$`))?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number)
    .filter((value) => Number.isInteger(value) && value > 0);
  return Math.max(0, ...usedNumbers) + 1;
}

async function getActiveCollectors() {
  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const collectorUsers = usersData.users
    .map((user) => ({ id: user.id, code: user.email?.split("@")[0]?.toUpperCase() ?? "" }))
    .filter((user) => /^C\d{2}$/.test(user.code));
  if (!collectorUsers.length) return [];

  const { data: profiles, error: profilesError } = await supabaseAdmin!
    .from("profiles")
    .select("id, role, is_active")
    .in("id", collectorUsers.map((user) => user.id));
  if (profilesError) throw new Error(profilesError.message);

  const activeProfileIds = new Set((profiles ?? [])
    .filter((profile) => profile.role === "COLLECTION_MEMBER" && profile.is_active)
    .map((profile) => profile.id));
  return collectorUsers
    .filter((user) => activeProfileIds.has(user.id))
    .map((user) => user.code)
    .sort();
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;

  const parsed = planSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Mẫu giao việc chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const sources = uniqueValues(parsed.data.sources);
  const categories = uniqueValues(parsed.data.categories);
  const months = uniqueValues(parsed.data.months);
  const requestedAssignees = uniqueValues(parsed.data.assignees.map((code) => code.toUpperCase()));

  let activeCollectors: string[] = [];
  try {
    activeCollectors = await getActiveCollectors();
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không đọc được trạng thái nhân sự." }, { status: 500 });
  }

  const assignees = requestedAssignees.filter((code) => activeCollectors.includes(code));
  if (!assignees.length) {
    return Response.json({ success: false, message: "Chưa có collector đang bật trong danh sách được chọn." }, { status: 400 });
  }

  const [sourcesResult, categoriesResult, existingResult] = await Promise.all([
    supabaseAdmin!.from("official_sources").select("source_id, is_active").in("source_id", sources),
    supabaseAdmin!.from("project_categories").select("project_category").in("project_category", categories),
    supabaseAdmin!.from("collection_batches").select("crawl_batch_id")
  ]);

  if (sourcesResult.error) return Response.json({ success: false, message: sourcesResult.error.message }, { status: 500 });
  if (categoriesResult.error) return Response.json({ success: false, message: categoriesResult.error.message }, { status: 500 });
  if (existingResult.error) return Response.json({ success: false, message: existingResult.error.message }, { status: 500 });

  const activeSourceIds = new Set((sourcesResult.data ?? []).filter((source) => source.is_active !== false).map((source) => source.source_id));
  const validCategories = new Set((categoriesResult.data ?? []).map((category) => category.project_category));
  const validSources = sources.filter((source) => activeSourceIds.has(source));
  const validCategoryList = categories.filter((category) => validCategories.has(category));

  if (!validSources.length || !validCategoryList.length) {
    return Response.json({ success: false, message: "Nguồn hoặc category đang chọn chưa hợp lệ." }, { status: 400 });
  }

  const combinations = months.flatMap((month) => validSources.flatMap((sourceId) => validCategoryList.filter((category) => sourceCategoryAllowed(sourceId, category)).map((category) => ({ month, sourceId, category }))));
  if (!combinations.length) {
    return Response.json({ success: false, message: "Không có tổ hợp batch nào để tạo." }, { status: 400 });
  }
  if (combinations.length > 500) {
    return Response.json({ success: false, message: "Mau nay tao qua nhieu batch. Hay giam so thang, nguon hoac category trong mot lan tao." }, { status: 400 });
  }

  const plannedCombinationCount = Math.min(combinations.length, parsed.data.totalTarget);
  const plannedCombinations = combinations.slice(0, plannedCombinationCount);
  const baseTarget = Math.floor(parsed.data.totalTarget / plannedCombinationCount);
  let remainder = parsed.data.totalTarget % plannedCombinationCount;
  const existingIds = (existingResult.data ?? []).map((batch) => batch.crawl_batch_id);
  const payloads = plannedCombinations.map((combo, index) => {
    const target = baseTarget + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    const prefix = batchPrefix(combo.sourceId, combo.month, combo.category);
    const nextNumber = nextBatchNumber(existingIds, prefix);
    const batchId = `${prefix}_B${String(nextNumber).padStart(2, "0")}`;
    existingIds.push(batchId);
    return {
      crawl_batch_id: batchId,
      source_id: combo.sourceId,
      batch_month: combo.month,
      project_category: combo.category,
      target_count: target,
      next_sequence: 1,
      assignee_code: assignees[index % assignees.length],
      status: "OPEN",
      batch_note: parsed.data.note || `assignment_template=balanced_collection;created_by=${auth.profile.id}`
    };
  });

  const { data: insertedBatches, error: insertError } = await supabaseAdmin!
    .from("collection_batches")
    .insert(payloads)
    .select("crawl_batch_id, source_id, batch_month, project_category, target_count, next_sequence, assignee_code, status");

  if (insertError) {
    return Response.json({ success: false, message: insertError.message }, { status: 500 });
  }

  return Response.json({
    success: true,
    message: `Đã tạo ${insertedBatches?.length ?? 0} batch thu thập thật.`,
    batches: (insertedBatches ?? []).map((batch) => ({
      id: batch.crawl_batch_id,
      sourceId: batch.source_id,
      month: batch.batch_month,
      category: batch.project_category,
      target: batch.target_count,
      nextSequence: batch.next_sequence,
      assignee: batch.assignee_code,
      status: batch.status,
      collected: 0
    }))
  });
}


