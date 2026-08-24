import { randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";

const lockStoragePath = "_system_locks/raw_drive_manifests";
const staleAfterMs = 5 * 60 * 1000;
const waitTimeoutMs = 90 * 1000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readLock() {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin
    .from("guideline_documents")
    .select("version, summary, created_at")
    .eq("storage_path", lockStoragePath)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function acquireRawDriveManifestLock() {
  if (!supabaseAdmin) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for Drive manifest locking.");
  const token = randomUUID();
  const deadline = Date.now() + waitTimeoutMs;

  while (Date.now() < deadline) {
    const acquiredAt = new Date().toISOString();
    const { error } = await supabaseAdmin.from("guideline_documents").insert({
      title: "System lock: raw Drive manifests",
      document_type: "system_lock",
      version: token,
      storage_path: lockStoragePath,
      summary: acquiredAt,
      status: "active"
    });
    if (!error) {
      return async () => {
        try {
          await supabaseAdmin
            ?.from("guideline_documents")
            .delete()
            .eq("storage_path", lockStoragePath)
            .eq("version", token);
        } catch {}
      };
    }
    if (error.code !== "23505") throw error;

    const current = await readLock();
    const acquiredAtMs = Date.parse(current?.summary || current?.created_at || "");
    if (!Number.isFinite(acquiredAtMs) || Date.now() - acquiredAtMs > staleAfterMs) {
      await supabaseAdmin
        .from("guideline_documents")
        .delete()
        .eq("storage_path", lockStoragePath)
        .eq("version", current?.version ?? "");
      continue;
    }
    await delay(250 + Math.floor(Math.random() * 350));
  }
  throw new Error("Drive đang đồng bộ manifest cho một raw khác. Hãy thử lưu lại sau ít phút.");
}

export async function withRawDriveManifestLock<T>(action: () => Promise<T>) {
  const release = await acquireRawDriveManifestLock();
  try {
    return await action();
  } finally {
    await release();
  }
}