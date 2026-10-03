import { ensureAssignmentDriveManifest } from "@/lib/google-drive";
import { withDriveManifestLock } from "@/lib/drive-manifest-lock";
import { supabaseAdmin } from "@/lib/supabase-admin";

type AssignmentStage = "COLLECTION" | "PROCESSING" | "ANNOTATION";

type AssignmentDriveRow = {
  id: string;
  project_batch_id: string;
  stage: AssignmentStage;
  member_code: string;
  folder_path: string;
  file_manifest: unknown;
  created_at?: string;
};

type DriveSyncState = {
  status: "SYNCING" | "SUCCESS" | "FAILED";
  attemptedAt: string;
  completedAt?: string;
  error?: string;
  requiresAuth?: boolean;
  nextAttemptAt?: string;
};

function manifestObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function assignmentDriveReady(fileManifest: unknown) {
  const manifest = manifestObject(fileManifest);
  const drive = manifestObject(manifest.drive);
  return typeof drive.folderId === "string" && drive.folderId.length > 0;
}

function assignmentDriveSyncStatus(fileManifest: unknown) {
  const manifest = manifestObject(fileManifest);
  const driveSync = manifestObject(manifest.driveSync);
  return typeof driveSync.status === "string" ? driveSync.status : "";
}

function assignmentDriveSyncMetadata(fileManifest: unknown) {
  const manifest = manifestObject(fileManifest);
  return manifestObject(manifest.driveSync);
}

function isDriveAuthenticationError(message: string) {
  return /expired or revoked|invalid_grant|oauth.*(?:invalid|revoked|expired)/i.test(message);
}

function withDriveSyncState(fileManifest: unknown, driveSync: DriveSyncState, drive?: unknown) {
  const manifest = manifestObject(fileManifest);
  return {
    ...manifest,
    ...(drive ? { drive } : {}),
    driveSync
  };
}

async function updateManifest(id: string, fileManifest: Record<string, unknown>) {
  const { error } = await supabaseAdmin!
    .from("batch_stage_assignments")
    .update({ file_manifest: fileManifest })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

async function syncOneAssignment(assignment: AssignmentDriveRow) {
  try {
    return await withDriveManifestLock(`assignment:${assignment.id}`, async () => {
      const { data: current, error: readError } = await supabaseAdmin!
        .from("batch_stage_assignments")
        .select("id,project_batch_id,stage,member_code,folder_path,file_manifest,created_at")
        .eq("id", assignment.id)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!current) throw new Error(`Không tìm thấy phân công ${assignment.id}.`);
      const latest = current as AssignmentDriveRow;
      if (assignmentDriveReady(latest.file_manifest)) {
        return { assignmentId: latest.id, memberCode: latest.member_code, stage: latest.stage, success: true, error: null };
      }

      const attemptedAt = new Date().toISOString();
      await updateManifest(latest.id, withDriveSyncState(latest.file_manifest, { status: "SYNCING", attemptedAt }));
      const drive = await ensureAssignmentDriveManifest(latest);
      const completedAt = new Date().toISOString();
      await updateManifest(latest.id, withDriveSyncState(latest.file_manifest, {
        status: "SUCCESS",
        attemptedAt,
        completedAt
      }, drive));
      return { assignmentId: latest.id, memberCode: latest.member_code, stage: latest.stage, success: true, error: null };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Không đồng bộ được thư mục Drive.";
    const requiresAuth = isDriveAuthenticationError(message);
    const attemptedAt = new Date().toISOString();
    await updateManifest(assignment.id, withDriveSyncState(assignment.file_manifest, {
      status: "FAILED",
      attemptedAt,
      completedAt: attemptedAt,
      error: message.slice(0, 1200),
      requiresAuth,
      nextAttemptAt: requiresAuth ? undefined : new Date(Date.now() + 10 * 60_000).toISOString()
    })).catch(() => undefined);
    return { assignmentId: assignment.id, memberCode: assignment.member_code, stage: assignment.stage, success: false, error: message };
  }
}

function chunkValues<T>(values: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}

export async function loadAssignmentDriveSummary(batchId: string) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const { data, error } = await supabaseAdmin
    .from("batch_stage_assignments")
    .select("id,project_batch_id,stage,member_code,folder_path,file_manifest,created_at")
    .eq("project_batch_id", batchId)
    .order("stage")
    .order("member_code");
  if (error) throw new Error(error.message);
  const assignments = (data ?? []) as AssignmentDriveRow[];
  const ready = assignments.filter((assignment) => assignmentDriveReady(assignment.file_manifest)).length;
  return {
    batchId,
    ready,
    total: assignments.length,
    missing: assignments.length - ready,
    status: assignments.length > 0 && ready === assignments.length ? "SUCCESS" as const : ready > 0 ? "PARTIAL" as const : "PENDING" as const,
    assignments
  };
}

export async function syncAssignmentDriveManifests(input: { batchId: string; missingOnly?: boolean; concurrency?: number; limit?: number; deadline?: number }) {
  const summaryBefore = await loadAssignmentDriveSummary(input.batchId);
  const candidates = summaryBefore.assignments
    .filter((assignment) => input.missingOnly === false || !assignmentDriveReady(assignment.file_manifest))
    .slice(0, input.limit ?? Number.POSITIVE_INFINITY);
  const outcomes: Awaited<ReturnType<typeof syncOneAssignment>>[] = [];
  const concurrency = Math.max(1, Math.min(input.concurrency ?? 3, 4));

  for (const chunk of chunkValues(candidates, concurrency)) {
    if (input.deadline !== undefined && Date.now() + 120_000 >= input.deadline) break;
    outcomes.push(...await Promise.all(chunk.map((assignment) => syncOneAssignment(assignment))));
  }

  const summaryAfter = await loadAssignmentDriveSummary(input.batchId);
  return {
    batchId: input.batchId,
    attempted: outcomes.length,
    succeeded: outcomes.filter((outcome) => outcome.success).length,
    failed: outcomes.filter((outcome) => !outcome.success).length,
    outcomes,
    summary: {
      ready: summaryAfter.ready,
      total: summaryAfter.total,
      missing: summaryAfter.missing,
      status: summaryAfter.status
    }
  };
}

export async function resumePendingAssignmentDriveSyncs(assignmentLimit = 6, deadline?: number, connectionChecked = false) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const { data, error } = await supabaseAdmin
    .from("batch_stage_assignments")
    .select("id,project_batch_id,stage,member_code,folder_path,file_manifest,created_at")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);

  const pending = ((data ?? []) as AssignmentDriveRow[])
    .filter((assignment) => {
      if (assignmentDriveReady(assignment.file_manifest)) return false;
      const metadata = assignmentDriveSyncMetadata(assignment.file_manifest);
      if (metadata.requiresAuth === true && !connectionChecked) return false;
      const nextAttemptAt = typeof metadata.nextAttemptAt === "string" ? Date.parse(metadata.nextAttemptAt) : Number.NaN;
      return ["PENDING", "SYNCING", "FAILED"].includes(assignmentDriveSyncStatus(assignment.file_manifest))
        && (!Number.isFinite(nextAttemptAt) || nextAttemptAt <= Date.now());
    })
    .reverse()
    .slice(0, Math.max(1, Math.min(assignmentLimit, 12)));
  const batchIds = Array.from(new Set(pending.map((assignment) => assignment.project_batch_id)));
  const results = [];
  let remaining = pending.length;

  for (const batchId of batchIds) {
    if (deadline !== undefined && Date.now() + 120_000 >= deadline) break;
    const batchLimit = pending.filter((assignment) => assignment.project_batch_id === batchId).length;
    const result = await syncAssignmentDriveManifests({ batchId, missingOnly: true, concurrency: 2, limit: Math.min(batchLimit, remaining), deadline });
    results.push(result);
    remaining -= result.attempted;
    if (remaining <= 0) break;
  }

  return {
    attempted: results.reduce((sum, result) => sum + result.attempted, 0),
    succeeded: results.reduce((sum, result) => sum + result.succeeded, 0),
    failed: results.reduce((sum, result) => sum + result.failed, 0),
    batches: results
  };
}
