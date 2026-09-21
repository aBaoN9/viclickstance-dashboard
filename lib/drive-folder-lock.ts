import { createHash, randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";

const staleAfterMs = 60_000;
const waitTimeoutMs = 30_000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lockStoragePath(parentId: string, name: string) {
  const key = createHash("sha256").update(`${parentId}:${name}`).digest("hex").slice(0, 32);
  return `_system_locks/drive_folders/${key}`;
}

export async function withDriveFolderLock<T>(parentId: string, name: string, action: () => Promise<T>) {
  if (!supabaseAdmin) return action();
  const storagePath = lockStoragePath(parentId, name);
  const token = randomUUID();
  const deadline = Date.now() + waitTimeoutMs;

  while (Date.now() < deadline) {
    const acquiredAt = new Date().toISOString();
    const { error } = await supabaseAdmin.from("guideline_documents").insert({
      title: `System lock: Drive folder ${name}`,
      document_type: "system_lock",
      version: token,
      storage_path: storagePath,
      summary: JSON.stringify({ parentId, name, acquiredAt }),
      status: "active"
    });

    if (!error) {
      try {
        return await action();
      } finally {
        await supabaseAdmin.from("guideline_documents").delete().eq("storage_path", storagePath).eq("version", token);
      }
    }
    if (error.code !== "23505") throw error;

    const { data: current, error: readError } = await supabaseAdmin
      .from("guideline_documents")
      .select("version,summary,created_at")
      .eq("storage_path", storagePath)
      .maybeSingle();
    if (readError) throw readError;
    let acquiredAtValue = current?.created_at ?? "";
    try {
      const summary = JSON.parse(current?.summary || "{}") as { acquiredAt?: string };
      acquiredAtValue = summary.acquiredAt || acquiredAtValue;
    } catch {}
    const acquiredAtMs = Date.parse(acquiredAtValue);
    if (!Number.isFinite(acquiredAtMs) || Date.now() - acquiredAtMs > staleAfterMs) {
      await supabaseAdmin.from("guideline_documents").delete().eq("storage_path", storagePath).eq("version", current?.version ?? "");
      continue;
    }
    await delay(150 + Math.floor(Math.random() * 200));
  }

  throw new Error(`Drive đang tạo thư mục ${name}. Hãy thử lại sau ít giây.`);
}
