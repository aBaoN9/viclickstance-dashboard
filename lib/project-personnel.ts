import { type AppRole } from "@/lib/auth-roles";
import { type WorkspaceSection } from "@/lib/workspace-tabs";

export type ProjectTeam = "Management" | "Collection" | "Processing" | "Annotation" | "QualityControl";
export type PersonnelAvailability = "Đang hoạt động" | "Tạm nghỉ" | "Không phân công";

export type ProjectMember = {
  code: string;
  name: string;
  team: ProjectTeam;
  roleLabel: string;
  email: string;
  appRole: AppRole;
  defaultSection: WorkspaceSection;
  responsibility: string;
  target: number;
  completed: number;
  status: "Chưa giao" | "Đang làm" | "Cần rà soát" | "Hoàn thành";
  availability: PersonnelAvailability;
};

const fallbackMembers = [
  { code: "C01", email: "c01@vcs.vn", name: "Collector 01", team: "Collection", roleLabel: "Thu thập dữ liệu", appRole: "COLLECTION_MEMBER", defaultSection: "collection", responsibility: "Thu thập bài theo batch được giao" },
  { code: "C02", email: "c02@vcs.vn", name: "Collector 02", team: "Collection", roleLabel: "Thu thập dữ liệu", appRole: "COLLECTION_MEMBER", defaultSection: "collection", responsibility: "Thu thập bài theo batch được giao" },
  { code: "C03", email: "c03@vcs.vn", name: "Collector 03", team: "Collection", roleLabel: "Thu thập dữ liệu", appRole: "COLLECTION_MEMBER", defaultSection: "collection", responsibility: "Thu thập bài theo batch được giao" },
  { code: "C04", email: "c04@vcs.vn", name: "Collector 04", team: "Collection", roleLabel: "Thu thập dữ liệu", appRole: "COLLECTION_MEMBER", defaultSection: "collection", responsibility: "Thu thập bài theo batch được giao" },
  { code: "P01", email: "p01@vcs.vn", name: "Processor 01", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P02", email: "p02@vcs.vn", name: "Processor 02", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P03", email: "p03@vcs.vn", name: "Processor 03", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P04", email: "p04@vcs.vn", name: "Processor 04", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P05", email: "p05@vcs.vn", name: "Processor 05", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P06", email: "p06@vcs.vn", name: "Processor 06", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P07", email: "p07@vcs.vn", name: "Processor 07", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P08", email: "p08@vcs.vn", name: "Processor 08", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "P09", email: "p09@vcs.vn", name: "Processor 09", team: "Processing", roleLabel: "Xử lý dữ liệu", appRole: "PROCESSING_MEMBER", defaultSection: "processing", responsibility: "Xử lý dữ liệu theo batch được giao" },
  { code: "A01", email: "a01@vcs.vn", name: "Annotator 01", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A02", email: "a02@vcs.vn", name: "Annotator 02", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A03", email: "a03@vcs.vn", name: "Annotator 03", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A04", email: "a04@vcs.vn", name: "Annotator 04", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A05", email: "a05@vcs.vn", name: "Annotator 05", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A06", email: "a06@vcs.vn", name: "Annotator 06", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A07", email: "a07@vcs.vn", name: "Annotator 07", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A08", email: "a08@vcs.vn", name: "Annotator 08", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A09", email: "a09@vcs.vn", name: "Annotator 09", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A10", email: "a10@vcs.vn", name: "Annotator 10", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A11", email: "a11@vcs.vn", name: "Annotator 11", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "A12", email: "a12@vcs.vn", name: "Annotator 12", team: "Annotation", roleLabel: "Gán nhãn", appRole: "ANNOTATION_MEMBER", defaultSection: "annotation", responsibility: "Gán nhãn theo batch được giao" },
  { code: "Q01", email: "q01@vcs.vn", name: "QC 01", team: "QualityControl", roleLabel: "Kiểm soát chất lượng", appRole: "QC_MEMBER", defaultSection: "quality-control", responsibility: "QC Role 2 và Role 3; không quản trị hoặc giao việc" },
  { code: "Q02", email: "q02@vcs.vn", name: "QC 02", team: "QualityControl", roleLabel: "Kiểm soát chất lượng", appRole: "QC_MEMBER", defaultSection: "quality-control", responsibility: "QC Role 2 và Role 3; không quản trị hoặc giao việc" }
] as const;

export const projectMembers: ProjectMember[] = fallbackMembers.map((member) => ({
  ...member,
  team: member.team as ProjectTeam,
  appRole: member.appRole as AppRole,
  defaultSection: member.defaultSection as WorkspaceSection,
  target: 0,
  completed: 0,
  status: "Chưa giao",
  availability: "Không phân công"
}));

export const collectionMembers = projectMembers.filter((member) => member.team === "Collection");
export const activeCollectionMembers = collectionMembers.filter((member) => member.availability === "Đang hoạt động");
export const processingMembers = projectMembers.filter((member) => member.team === "Processing");
export const annotationMembers = projectMembers.filter((member) => member.team === "Annotation");

export function getProjectMember(code: string | null | undefined) {
  return projectMembers.find((member) => member.code === code) ?? null;
}
