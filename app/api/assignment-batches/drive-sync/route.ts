import { z } from "zod";
import { loadAssignmentDriveSummary, syncAssignmentDriveManifests } from "@/lib/assignment-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";

const schema = z.object({ batchId: z.string().uuid() });

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  const requestId = requestIdFrom(request);
  const parsed = schema.safeParse({ batchId: new URL(request.url).searchParams.get("batchId") });
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Batch không hợp lệ." }, requestId, { status: 400 });
  try {
    const summary = await loadAssignmentDriveSummary(parsed.data.batchId);
    return responseWithRequestId({ success: true, summary }, requestId);
  } catch (error) {
    return responseWithRequestId({ success: false, message: errorMessage(error, "Không đọc được trạng thái Drive của batch.") }, requestId, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;
  const requestId = requestIdFrom(request);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return responseWithRequestId({ success: false, message: "Batch không hợp lệ." }, requestId, { status: 400 });
  const startedAt = performance.now();
  try {
    const result = await syncAssignmentDriveManifests({ batchId: parsed.data.batchId, missingOnly: true, concurrency: 3 });
    await logOperationalEvent({
      requestId,
      severity: result.failed ? "WARNING" : "INFO",
      area: "DRIVE",
      action: "ASSIGNMENT_BATCH_SYNC",
      status: result.failed ? "PARTIAL" : "SUCCESS",
      message: `Đồng bộ manifest batch: ${result.summary.ready}/${result.summary.total} thư mục sẵn sàng.`,
      profile: auth.profile,
      batchId: parsed.data.batchId,
      durationMs: Math.round(performance.now() - startedAt),
      details: { attempted: result.attempted, succeeded: result.succeeded, failed: result.failed }
    });
    return responseWithRequestId({ success: result.failed === 0, result, message: result.summary.missing === 0 ? "Drive đã đồng bộ đầy đủ." : `Drive còn thiếu ${result.summary.missing} thư mục.` }, requestId, { status: result.failed ? 207 : 200 });
  } catch (error) {
    const message = errorMessage(error, "Không đồng bộ lại được Drive của batch.");
    await logOperationalEvent({ requestId, severity: "ERROR", area: "DRIVE", action: "ASSIGNMENT_BATCH_SYNC", status: "FAILED", message, profile: auth.profile, batchId: parsed.data.batchId, durationMs: Math.round(performance.now() - startedAt) });
    return responseWithRequestId({ success: false, message }, requestId, { status: 500 });
  }
}
