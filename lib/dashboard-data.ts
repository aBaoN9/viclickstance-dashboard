import { z } from "zod";
import { DATASET_CONFIG, PROJECT_TITLE, WORKFLOW } from "./viclickstance-schema";

export type DashboardStat = { title: string; value: string; note: string; percent: string; tone: string; icon: string };
export type PipelineItem = { name: string; value: number; status: "done" | "active" | "warning" | "todo" };
export type DistributionItem = { name: string; value: number; color: string; percent?: string };
export type RecentSample = { id: string; title: string; source: string; category: string; label: string; annotator: string; time: string; thumb: string };
export type RightPanelTask = { title: string; count: string; tone: "violet" | "amber" | "red" | "blue" };
export type NotificationItem = [title: string, time: string];
export type PersonalProgressItem = { label: string; value: number; text: string; color: string };

export const dashboardStats: DashboardStat[] = [];
export const pipeline: PipelineItem[] = [];
export const clickbaitDistribution: DistributionItem[] = [];
export const sourceDistribution: DistributionItem[] = [];
export const categoryDistribution: DistributionItem[] = [];
export const recentSamples: RecentSample[] = [];
export const rightPanelTasks: RightPanelTask[] = [];
export const notifications: NotificationItem[] = [];
export const personalProgress: PersonalProgressItem[] = [];

export const dashboardFormSchema = z.object({
  sample_id: z.string().regex(/^VCS\d{7}$/),
  clickbait_label: z.enum(["0", "1"]),
  confidence: z.enum(["1", "2", "3"])
});

export type DashboardFormInput = z.infer<typeof dashboardFormSchema>;
export { PROJECT_TITLE };
