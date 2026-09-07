import { type WorkspaceSection } from "@/lib/workspace-tabs";

export const appRoleLabels = {
  PROJECT_MANAGER: "Quản lý dự án",
  STUDENT_LEADER: "Trưởng nhóm sinh viên",
  COLLECTION_MEMBER: "Thành viên thu thập",
  PROCESSING_MEMBER: "Thành viên xử lý",
  ANNOTATION_MEMBER: "Thành viên gán nhãn",
  QC_MEMBER: "Thành viên QC"
} as const;

export type AppRole = keyof typeof appRoleLabels;

export type AuthProfile = {
  id: string;
  full_name: string;
  role: AppRole;
  team_name: string | null;
  is_active: boolean;
};

export const roleWorkspaceAccess: Record<AppRole, WorkspaceSection[]> = {
  PROJECT_MANAGER: ["dashboard", "data-foundation", "personnel", "collection", "processing", "annotation", "my-progress", "system-health", "quality-control", "final-dataset"],
  STUDENT_LEADER: ["dashboard", "data-foundation", "collection", "processing", "annotation", "my-progress", "quality-control", "final-dataset"],
  COLLECTION_MEMBER: ["dashboard", "data-foundation", "collection", "my-progress"],
  PROCESSING_MEMBER: ["dashboard", "data-foundation", "processing", "my-progress"],
  ANNOTATION_MEMBER: ["dashboard", "data-foundation", "annotation", "my-progress"],
  QC_MEMBER: ["dashboard", "data-foundation", "quality-control", "final-dataset"]
};

export function isAppRole(role: string | null | undefined): role is AppRole {
  return Boolean(role && role in appRoleLabels);
}

export function getAllowedWorkspaceSections(role: string | null | undefined): WorkspaceSection[] {
  if (!isAppRole(role)) return ["dashboard"];
  return roleWorkspaceAccess[role];
}
