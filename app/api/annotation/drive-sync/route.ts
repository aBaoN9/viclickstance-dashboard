import { z } from "zod";
import { syncAnnotationDrive } from "@/lib/annotation-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";

export const maxDuration = 300;

const requestSchema = z.object({
  assignmentId: z.string().uuid().optional()
});

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  const parsed = requestSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Phạm vi đồng bộ gán nhãn chưa hợp lệ." }, { status: 400 });
  }

  try {
    const result = await syncAnnotationDrive(parsed.data);
    return Response.json({
      success: result.failedWorkspaceCount === 0,
      message: result.failedWorkspaceCount
        ? `Đồng bộ được ${result.syncedWorkspaceCount}/${result.workspaceCount} workspace gán nhãn.`
        : `Đã đồng bộ ${result.syncedWorkspaceCount} workspace gán nhãn lên Drive.`,
      result
    }, { status: result.failedWorkspaceCount ? 207 : 200 });
  } catch (error) {
    return Response.json({
      success: false,
      message: error instanceof Error ? error.message : "Không đồng bộ được dữ liệu gán nhãn lên Drive."
    }, { status: 500 });
  }
}
