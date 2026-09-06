import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { runCollectionHandoffCheck } from "@/lib/collection-handoff-check";

const querySchema = z.object({ batchId: z.string().min(1), driveAudit: z.boolean().default(false), allowPartial: z.boolean().default(false) });

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    batchId: url.searchParams.get("batchId"),
    driveAudit: ["1", "true", "yes"].includes(String(url.searchParams.get("driveAudit") ?? "").toLowerCase()),
    allowPartial: ["1", "true", "yes"].includes(String(url.searchParams.get("allowPartial") ?? "").toLowerCase())
  });
  if (!parsed.success) return Response.json({ success: false, message: "Thiếu mã batch." }, { status: 400 });

  try {
    const result = await runCollectionHandoffCheck(parsed.data.batchId, { driveAudit: parsed.data.driveAudit, allowPartial: parsed.data.allowPartial });
    return Response.json({ success: true, ...result });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không kiểm tra được bàn giao batch." }, { status: 500 });
  }
}

