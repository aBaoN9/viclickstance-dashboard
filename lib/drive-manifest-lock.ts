import { createHash, randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";

const staleAfterMs = 2 * 60 * 1000;
const waitTimeoutMs = 45 * 1000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lockStoragePath(scope: string) {
  const key = createHash("sha256").update(scope).digest("hex").slice(0, 32);
  return `_system_locks/drive_manifests/${key}`;
}

async function readLock(storagePath: string) {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin
    .from("guideline_documents")
    .select("version, summary, created_at")
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function acquireDriveManifestLock(scope: string) {
  if (!supabaseAdmin) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for Drive manifest locking.");
  const storagePath = lockStoragePath(scope);
  const token = randomUUID();
  const deadline = Date.now() + waitTimeoutMs;

  while (Date.now() < deadline) {
    const acquiredAt = new Date().toISOString();
    const { error } = await supabaseAdmin.from("guideline_documents").insert({
      title: `System lock: Drive manifest ${scope}`,
      document_type: "system_lock",
      version: token,
      storage_path: storagePath,
      summary: JSON.stringify({ scope, acquiredAt }),
      status: "active"
    });
    if (!error) {
      return async () => {
        try {
          await supabaseAdmin
            ?.from("guideline_documents")
            .delete()
            .eq("storage_path", storagePath)
            .eq("version", token);
        } catch {}
      };
    }
    if (error.code !== "23505") throw error;

    const current = await readLock(storagePath);
    let acquiredAtValue = current?.created_at ?? "";
    try {
      const summary = JSON.parse(current?.summary || "{}") as { acquiredAt?: string };
      acquiredAtValue = summary.acquiredAt || acquiredAtValue;
    } catch {}
    const acquiredAtMs = Date.parse(acquiredAtValue);
    if (!Number.isFinite(acquiredAtMs) || Date.now() - acquiredAtMs > staleAfterMs) {
      await supabaseAdmin
        .from("guideline_documents")
        .delete()
        .eq("storage_path", storagePath)
        .eq("version", current?.version ?? "");
      continue;
    }
    await delay(250 + Math.floor(Math.random() * 350));
  }
  throw new Error(`Drive đang đồng bộ manifest ${scope}. Hệ thống đã đưa dữ liệu vào hàng retry.`);
}

export async function withDriveManifestLock<T>(scope: string, action: () => Promise<T>) {
  const release = await acquireDriveManifestLock(scope);
  try {
    return await action();
  } finally {
    await release();
  }
}

export async function withRawDriveManifestLock<T>(action: () => Promise<T>) {
  return withDriveManifestLock("raw-global", action);
}
