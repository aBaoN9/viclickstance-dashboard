import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { OFFICIAL_SOURCE_ID_PATTERN, sourceCategoryAllowed } from "@/lib/viclickstance-schema";

const collectionBatchRoles = ["PROJECT_MANAGER", "STUDENT_LEADER"] as const;

const createBatchSchema = z.object({
  sourceId: z.string().regex(OFFICIAL_SOURCE_ID_PATTERN),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  category: z.string().min(1).max(64),
  target: z.number().int().min(1).max(500),
  assignee: z.string().trim().regex(/^C\d{2}$/i),
  note: z.string().trim().max(500).optional()
});

function formatBatchPrefix(sourceId: string, month: string, category: string) {
  return `COL_${sourceId}_${month.replace("-", "")}_${category}`;
}

function nextBatchNumber(existingIds: string[], prefix: string) {
  const usedNumbers = existingIds
    .map((id) => id.match(new RegExp(`^${prefix}_B(\d+)$`))?.[1])
    .filter((value): value is string => Boolean(value))
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
  return Math.max(0, ...usedNumbers) + 1;
}

async function getActiveCollectorCode(code: string) {
  const normalizedCode = code.toUpperCase();
  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const user = usersData.users.find((item) => item.email?.toLowerCase() === `${normalizedCode.toLowerCase()}@vcs.vn`);
  if (!user) return null;

  const { data: profile, error: profileError } = await supabaseAdmin!
    .from("profiles")
    .select("id, role, is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  if (!profile?.is_active || profile.role !== "COLLECTION_MEMBER") return null;
  return normalizedCode;
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, [...collectionBatchRoles]);
  if ("response" in auth) return auth.response;

  const parsed = createBatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Thông tin batch chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const { sourceId, month, category, target, assignee, note } = parsed.data;
  let activeAssignee = null;
  try {
    activeAssignee = await getActiveCollectorCode(assignee);
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không kiểm tra được nhân sự." }, { status: 500 });
  }
  if (!activeAssignee) {
    return Response.json({ success: false, message: "Collector đang tắt hoặc không tồn tại." }, { status: 400 });
  }

  const [sourceResult, categoryResult] = await Promise.all([
    supabaseAdmin!.from("official_sources").select("source_id, source_name, source_domain, is_active").eq("source_id", sourceId).maybeSingle(),
    supabaseAdmin!.from("project_categories").select("project_category, category_name").eq("project_category", category).maybeSingle()
  ]);

  if (sourceResult.error) return Response.json({ success: false, message: sourceResult.error.message }, { status: 500 });
  if (categoryResult.error) return Response.json({ success: false, message: categoryResult.error.message }, { status: 500 });
  if (!sourceResult.data || sourceResult.data.is_active === false) {
    return Response.json({ success: false, message: "Nguồn báo không tồn tại hoặc đang tắt." }, { status: 400 });
  }
  if (!categoryResult.data) {
    return Response.json({ success: false, message: "Danh mục chuẩn không tồn tại." }, { status: 400 });
  }
  if (!sourceCategoryAllowed(sourceId, category)) {
    return Response.json({ success: false, message: "Category này không nằm trong ma trận nguồn-category đã duyệt." }, { status: 400 });
  }

  const prefix = formatBatchPrefix(sourceId, month, category);
  const { data: existingBatches, error: existingError } = await supabaseAdmin!
    .from("collection_batches")
    .select("crawl_batch_id")
    .like("crawl_batch_id", `${prefix}_B%`);

  if (existingError) {
    return Response.json({ success: false, message: existingError.message }, { status: 500 });
  }

  const batchNumber = nextBatchNumber((existingBatches ?? []).map((batch) => batch.crawl_batch_id), prefix);
  const batchId = `${prefix}_B${String(batchNumber).padStart(2, "0")}`;

  const { data: insertedBatch, error: insertError } = await supabaseAdmin!
    .from("collection_batches")
    .insert({
      crawl_batch_id: batchId,
      source_id: sourceId,
      batch_month: month,
      project_category: category,
      target_count: target,
      next_sequence: 1,
      assignee_code: activeAssignee,
      status: "OPEN",
      batch_note: note || null
    })
    .select("crawl_batch_id, source_id, batch_month, project_category, target_count, next_sequence, assignee_code, status")
    .single();

  if (insertError) {
    return Response.json({ success: false, message: insertError.message }, { status: 500 });
  }

  return Response.json({
    success: true,
    message: `Đã tạo batch ${batchId}.`,
    batch: {
      id: insertedBatch.crawl_batch_id,
      sourceId: insertedBatch.source_id,
      month: insertedBatch.batch_month,
      category: insertedBatch.project_category,
      target: insertedBatch.target_count,
      nextSequence: insertedBatch.next_sequence,
      assignee: insertedBatch.assignee_code,
      status: insertedBatch.status,
      collected: 0
    }
  });
}

