import { createHash, randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";

const staleAfterMs = 2 * 60 * 1000;
const waitTimeoutMs = 20 * 1000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lockStoragePath(batchId: string) {
  const key = createHash("sha256").update(batchId).digest("hex").slice(0, 32);
  return `_system_locks/collection_save/${key}`;
}

export class CollectionSaveBusyError extends Error {
  constructor() {
    super("Batch đang được một thao tác khác lưu. Hệ thống chưa ghi trùng; hãy chờ vài giây rồi thử lại.");
    this.name = "CollectionSaveBusyError";
  }
}

export async function acquireCollectionBatchSaveLock(batchId: string) {
  if (!supabaseAdmin) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for collection save locking.");
  const storagePath = lockStoragePath(batchId);
  const token = randomUUID();
  const deadline = Date.now() + waitTimeoutMs;

  while (Date.now() < deadline) {
    const acquiredAt = new Date().toISOString();
    const { error } = await supabaseAdmin.from("guideline_documents").insert({
      title: `System lock: collection save ${batchId}`,
      document_type: "system_lock",
      version: token,
      storage_path: storagePath,
      summary: JSON.stringify({ batchId, acquiredAt }),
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

    const { data: current, error: readError } = await supabaseAdmin
      .from("guideline_documents")
      .select("version, summary, created_at")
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
      await supabaseAdmin
        .from("guideline_documents")
        .delete()
        .eq("storage_path", storagePath)
        .eq("version", current?.version ?? "");
      continue;
    }

    await delay(200 + Math.floor(Math.random() * 300));
  }

  throw new CollectionSaveBusyError();
}

export async function withCollectionBatchSaveLock<T>(batchId: string, action: () => Promise<T>) {
  const release = await acquireCollectionBatchSaveLock(batchId);
  try {
    return await action();
  } finally {
    await release();
  }
}
