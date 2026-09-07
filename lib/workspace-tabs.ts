import { Activity, BarChart3, Database, Layers3, LayoutDashboard, PackageCheck, PenLine, ShieldCheck, UploadCloud, UsersRound } from "lucide-react";

export type WorkspaceSection =
  | "dashboard"
  | "data-foundation"
  | "personnel"
  | "collection"
  | "processing"
  | "annotation"
  | "my-progress"
  | "system-health"
  | "quality-control"
  | "final-dataset";

export const workspaceTabs = [
  { id: "dashboard", label: "Dashboard", description: "T\u1ed5ng quan th\u1eadt/draft theo d\u1eef li\u1ec7u Supabase", icon: LayoutDashboard },
  { id: "data-foundation", label: "Kho d\u1eef li\u1ec7u", description: "Drive lake, Supabase warehouse, datamart", icon: Database },
  { id: "personnel", label: "Nh\u00e2n s\u1ef1 & giao vi\u1ec7c", description: "Giao batch, b\u1eadt/t\u1eaft nh\u00e2n s\u1ef1, xem l\u1ecbch s\u1eed", icon: UsersRound },
  { id: "collection", label: "Thu th\u1eadp", description: "Ghi raw_articles, image_manifest, crawl_logs", icon: UploadCloud },
  { id: "processing", label: "X\u1eed l\u00fd", description: "Schema validation, dedup, image QC, event cluster", icon: Layers3 },
  { id: "annotation", label: "G\u00e1n nh\u00e3n", description: "Assignment, autosave, submit annotation", icon: PenLine },
  { id: "my-progress", label: "Tiến độ của tôi", description: "Sản lượng tuần, toàn thời gian và lịch sử cá nhân", icon: BarChart3 },
  { id: "system-health", label: "V\u1eadn h\u00e0nh", description: "S\u1ee9c kh\u1ecfe h\u1ec7 th\u1ed1ng, m\u00e3 l\u1ed7i, retry v\u00e0 b\u00e1o c\u00e1o", icon: Activity },
  { id: "quality-control", label: "QC & Ph\u00e2n x\u1eed", description: "Quality control, conflict, adjudication", icon: ShieldCheck },
  { id: "final-dataset", label: "Final & Archive", description: "\u0110\u00f3ng b\u0103ng dataset, export v\u00e0 l\u01b0u version c\u0169", icon: PackageCheck }
] as const satisfies readonly { id: WorkspaceSection; label: string; description: string; icon: typeof LayoutDashboard }[];

export const defaultWorkspaceSection: WorkspaceSection = "dashboard";

export type WorkspaceTab = (typeof workspaceTabs)[number];
