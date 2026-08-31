import { requireApiProfile } from "@/lib/api-auth";
import { listProjectDriveFolder, previewProjectDriveFile } from "@/lib/google-drive";

export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  try {
    const url = new URL(request.url);
    const action = url.searchParams.get("action") ?? "list";
    const path = url.searchParams.get("path") ?? "";
    if (action === "preview") return Response.json({ success: true, preview: await previewProjectDriveFile(path) });
    return Response.json({ success: true, folder: await listProjectDriveFolder(path) });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không đọc được Drive dự án." }, { status: 500 });
  }
}
