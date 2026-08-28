import { uploadAnnotationWorkspaceToDrive } from "@/lib/google-drive";
import { supabaseAdmin } from "@/lib/supabase-admin";

type AnnotationAssignmentRow = {
  id: string;
  annotation_batch_id: string;
  sample_id: string;
  annotator_id: string | null;
  status: string;
  assigned_at: string;
  due_at: string | null;
  submitted_at: string | null;
  assignment_note: string | null;
};

type SyncGroup = {
  annotationBatchId: string;
  annotatorId: string;
  annotatorCode: string;
  assignments: AnnotationAssignmentRow[];
};

const PAGE_SIZE = 1000;
const IN_FILTER_CHUNK_SIZE = 200;

function annotatorCodeFromIdentity(fullName?: string | null, email?: string | null) {
  return fullName?.match(/^(A\d{2})\b/i)?.[1]?.toUpperCase()
    ?? email?.match(/^(a\d{2})@/i)?.[1]?.toUpperCase()
    ?? null;
}

async function loadAssignments(assignmentId?: string) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const select = "id, annotation_batch_id, sample_id, annotator_id, status, assigned_at, due_at, submitted_at, assignment_note";
  if (assignmentId) {
    const { data, error } = await supabaseAdmin.from("annotation_assignments").select(select).eq("id", assignmentId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return [];
    const seed = data as AnnotationAssignmentRow;
    if (!seed.annotator_id) return [seed];
    const { data: workspaceRows, error: workspaceError } = await supabaseAdmin
      .from("annotation_assignments")
      .select(select)
      .eq("annotation_batch_id", seed.annotation_batch_id)
      .eq("annotator_id", seed.annotator_id)
      .order("assigned_at", { ascending: true });
    if (workspaceError) throw new Error(workspaceError.message);
    return (workspaceRows ?? []) as AnnotationAssignmentRow[];
  }

  const rows: AnnotationAssignmentRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabaseAdmin
      .from("annotation_assignments")
      .select(select)
      .order("assigned_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as AnnotationAssignmentRow[]));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return rows;
}

async function loadRowsByIds(table: string, field: string, ids: string[]) {
  if (!supabaseAdmin || !ids.length) return [] as Record<string, any>[];
  const rows: Record<string, any>[] = [];
  for (let index = 0; index < ids.length; index += IN_FILTER_CHUNK_SIZE) {
    const chunk = ids.slice(index, index + IN_FILTER_CHUNK_SIZE);
    const { data, error } = await supabaseAdmin.from(table).select("*").in(field, chunk);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

async function buildGroups(assignments: AnnotationAssignmentRow[]) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const annotatorIds = [...new Set(assignments.map((row) => row.annotator_id).filter(Boolean))] as string[];
  const { data: profiles, error: profilesError } = annotatorIds.length
    ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", annotatorIds)
    : { data: [], error: null };
  if (profilesError) throw new Error(profilesError.message);
  const { data: usersData, error: usersError } = annotatorIds.length
    ? await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 })
    : { data: { users: [] }, error: null };
  if (usersError) throw new Error(usersError.message);

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  const emailById = new Map((usersData.users ?? []).map((user) => [user.id, user.email ?? null]));
  const grouped = new Map<string, SyncGroup>();
  for (const assignment of assignments) {
    if (!assignment.annotator_id) continue;
    const profile = profileById.get(assignment.annotator_id);
    const annotatorCode = annotatorCodeFromIdentity(profile?.full_name, emailById.get(assignment.annotator_id));
    if (!annotatorCode) throw new Error(`Không xác định được mã Axx cho annotator ${assignment.annotator_id}.`);
    const key = `${assignment.annotation_batch_id}::${assignment.annotator_id}`;
    const group = grouped.get(key) ?? {
      annotationBatchId: assignment.annotation_batch_id,
      annotatorId: assignment.annotator_id,
      annotatorCode,
      assignments: []
    };
    group.assignments.push(assignment);
    grouped.set(key, group);
  }
  return [...grouped.values()];
}

function annotationValueRow(row: Record<string, any>, annotatorId: string) {
  return {
    assignment_id: row.assignment_id,
    sample_id: row.sample_id,
    annotator_id: annotatorId,
    clickbait_label: row.clickbait_label,
    HED: row.hed ?? 0,
    BST: row.bst ?? 0,
    ATT: row.att ?? 0,
    SLF: row.slf ?? 0,
    FSD: row.fsd ?? 0,
    CGB: row.cgb ?? 0,
    EI: row.ei ?? 0,
    clickbait_evidence: row.clickbait_evidence ?? "",
    strategy_evidence: row.strategy_evidence ?? "",
    confidence: row.confidence,
    needs_review: row.needs_review ?? 0,
    annotation_note: row.annotation_note ?? ""
  };
}

export async function syncAnnotationDrive(options: { assignmentId?: string } = {}) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const assignments = await loadAssignments(options.assignmentId);
  const groups = await buildGroups(assignments);
  const outcomes: Array<{ annotationBatchId: string; annotatorCode: string; basePath?: string; files?: number; error?: string }> = [];

  for (const group of groups) {
    try {
      const assignmentIds = group.assignments.map((row) => row.id);
      const sampleIds = [...new Set(group.assignments.map((row) => row.sample_id))];
      const [samples, drafts, submissions] = await Promise.all([
        loadRowsByIds("processed_samples", "sample_id", sampleIds),
        loadRowsByIds("annotation_drafts", "assignment_id", assignmentIds),
        loadRowsByIds("annotation_submissions", "assignment_id", assignmentIds)
      ]);
      const headlineBySampleId = new Map(samples.map((row) => [row.sample_id, row.headline_annotation ?? ""]));
      const statusByAssignmentId = new Map(group.assignments.map((row) => [row.id, row.status]));
      const result = await uploadAnnotationWorkspaceToDrive({
        annotationBatchId: group.annotationBatchId,
        annotatorCode: group.annotatorCode,
        assignmentRows: group.assignments.map((row) => ({
          assignment_id: row.id,
          sample_id: row.sample_id,
          headline_annotation: headlineBySampleId.get(row.sample_id) ?? "",
          assigned_annotator_id: group.annotatorId,
          annotation_batch_id: row.annotation_batch_id,
          status: row.status,
          assigned_at: row.assigned_at,
          due_at: row.due_at,
          submitted_at: row.submitted_at,
          note: row.assignment_note
        })),
        draftRows: drafts.map((row) => ({ ...annotationValueRow(row, group.annotatorId), updated_at: row.saved_at })),
        submissionRows: submissions.map((row) => ({
          ...annotationValueRow(row, group.annotatorId),
          submitted_at: row.submitted_at,
          status: statusByAssignmentId.get(row.assignment_id) ?? "SUBMITTED"
        })),
        decisionRows: []
      });
      outcomes.push({ annotationBatchId: group.annotationBatchId, annotatorCode: group.annotatorCode, basePath: result.basePath, files: result.files.length });
    } catch (error) {
      outcomes.push({
        annotationBatchId: group.annotationBatchId,
        annotatorCode: group.annotatorCode,
        error: error instanceof Error ? error.message : "Không đồng bộ được dữ liệu gán nhãn lên Drive."
      });
    }
  }

  const successfulBatchIds = [...new Set(outcomes.filter((item) => !item.error).map((item) => item.annotationBatchId))];
  for (const annotationBatchId of successfulBatchIds) {
    await supabaseAdmin
      .from("annotation_batches")
      .update({ drive_export_path: `04_Annotation/${annotationBatchId}`, updated_at: new Date().toISOString() })
      .eq("annotation_batch_id", annotationBatchId);
  }

  return {
    assignmentCount: assignments.length,
    workspaceCount: groups.length,
    syncedWorkspaceCount: outcomes.filter((item) => !item.error).length,
    failedWorkspaceCount: outcomes.filter((item) => item.error).length,
    outcomes
  };
}
