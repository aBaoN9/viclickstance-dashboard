"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, CheckCircle2, Database, Download, RefreshCw, Sparkles, TrendingUp, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CircularProgressCard } from "@/components/circular-progress-card";
import { DonutChartCard } from "@/components/donut-chart-card";
import { ProjectPipeline } from "@/components/project-pipeline";
import { RecentSamplesTable, type RecentDashboardSample } from "@/components/recent-samples-table";
import { StatCard } from "@/components/stat-card";

const emptyPipeline = ["Proposal & Guidelines", "Data Collection", "Data Processing", "Annotation", "Quality Control", "Adjudication", "Final Dataset v1.0", "Archive"].map((name) => ({ name, value: 0, status: "todo" as const }));

type ChartItem = { name: string; value: number; color: string; percent?: string };
type RoleProgress = {
  role: string;
  label: string;
  members: number;
  activeMembers: number;
  done: number;
  target: number;
  note: string;
};
type ProjectBatchSummary = {
  code: string;
  title: string | null;
  target: number;
  sourceCount: number;
  categoryCount: number;
  status: string;
  createdAt: string;
  collectionBatchCount: number;
  collectionTargetTotal: number;
  collectionOpenCount: number;
  collectionReadyCount: number;
  collectionLockedCount: number;
  rawCount: number;
  processedCount: number;
  annotationCount: number;
  processingRunCount: number;
  annotationBatchCount: number;
  stageAssignmentsCount: number;
  completedStages: number;
};
type DashboardSummary = {
  success: boolean;
  generatedAt: string;
  counts: Record<string, number>;
  readiness: number;
  activeCoverage: number;
  health: "connected" | "needs_attention";
  errors: string[];
  roles: Record<string, { total: number; active: number }>;
  latestProjectBatch: ProjectBatchSummary | null;
  currentCampaign: { rawCount: number; processedCount: number; annotationCount: number; completedStages: number };
  roleProgress: RoleProgress[];
  distributions: { sources: ChartItem[]; categories: ChartItem[]; labels: ChartItem[] };
  imageQuality: { valid: number; total: number; percent: number };
  driveAudit: { raw: Record<string, number>; latestCampaignRaw: Record<string, number> };
  recentSamples: RecentDashboardSample[];
  latestCollectionBatches: Array<{ batchCode: string; sourceId: string; category: string; assignee: string; status: string; target: number; saved: number; driveSuccess: number }>;
  latestAssignments: Array<{ stage: string; memberCode: string; target: number; status: string; rangeStart: number; rangeEnd: number; folderPath: string; hasDrive: boolean }>;
  pipeline: Array<{ name: string; value: number; status: "done" | "active" | "warning" | "todo" }>;
};

function csvEscape(value: string | number | boolean | null | undefined) {
  const text = String(value ?? "");
  if (/[,"\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function buildProgressCsv(summary: DashboardSummary) {
  const lines = [
    ["section", "name", "value", "details"].join(",")
  ];
  const push = (section: string, name: string, value: string | number | boolean | null | undefined, details = "") => {
    lines.push([section, name, value, details].map(csvEscape).join(","));
  };

  push("overview", "generated_at", summary.generatedAt);
  push("overview", "health", summary.health);
  push("overview", "raw_articles", summary.counts.rawArticles ?? 0);
  push("overview", "processed_samples", summary.counts.processedSamples ?? 0);
  push("overview", "annotation_submissions", summary.counts.annotationSubmissions ?? 0);
  push("overview", "qc_reviews", summary.counts.qcReviews ?? 0);
  push("overview", "final_dataset_records", summary.counts.finalDatasetRecords ?? 0);
  push("overview", "readiness_percent", `${summary.readiness}%`);
  push("overview", "active_coverage_percent", `${summary.activeCoverage}%`);

  for (const [role, info] of Object.entries(summary.roles)) {
    push("roles", role, info.total, `active=${info.active}`);
  }

  if (summary.latestProjectBatch) {
    push("latest_batch", "code", summary.latestProjectBatch.code);
    push("latest_batch", "target", summary.latestProjectBatch.target);
    push("latest_batch", "source_count", summary.latestProjectBatch.sourceCount);
    push("latest_batch", "category_count", summary.latestProjectBatch.categoryCount);
    push("latest_batch", "collection_batches", summary.latestProjectBatch.collectionBatchCount);
    push("latest_batch", "collection_target_total", summary.latestProjectBatch.collectionTargetTotal);
    push("latest_batch", "raw_count", summary.latestProjectBatch.rawCount);
    push("latest_batch", "processed_count", summary.latestProjectBatch.processedCount);
    push("latest_batch", "annotation_count", summary.latestProjectBatch.annotationCount);
  }

  summary.latestCollectionBatches.forEach((batch, index) => {
    push("collection_batches", `#${index + 1} ${batch.batchCode}`, batch.target, `saved=${batch.saved};status=${batch.status};assignee=${batch.assignee};drive=${batch.driveSuccess}`);
  });

  summary.latestAssignments.forEach((assignment, index) => {
    push("stage_assignments", `#${index + 1} ${assignment.stage}/${assignment.memberCode}`, assignment.target, `status=${assignment.status};range=${assignment.rangeStart}-${assignment.rangeEnd}`);
  });

  summary.recentSamples.forEach((sample, index) => {
    push("recent_samples", `#${index + 1} ${sample.rawId}`, sample.status, `${sample.source} · ${sample.category}`);
  });

  return lines.join("\n");
}

export function DashboardContent({ accessToken }: { accessToken?: string }) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!accessToken) return;
    setIsLoading(true);
    try {
      const response = await fetch("/api/dashboard/summary", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload?.success) setSummary(payload as DashboardSummary);
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const liveStats = useMemo(() => {
    const raw = summary?.counts.rawArticles ?? 0;
    const processed = summary?.counts.processedSamples ?? 0;
    const batches = summary?.counts.collectionBatches ?? 0;
    const submissions = summary?.counts.annotationSubmissions ?? 0;
    return [
      { title: "Raw articles", value: raw.toLocaleString("vi-VN"), note: "Số bài đã lưu vào raw_articles", tone: "emerald" },
      { title: "Processed samples", value: processed.toLocaleString("vi-VN"), note: "Số mẫu đã qua xử lý", tone: "violet" },
      { title: "Collection batches", value: batches.toLocaleString("vi-VN"), note: "Lô thu thập trong Supabase", tone: "blue" },
      { title: "Annotation submissions", value: submissions.toLocaleString("vi-VN"), note: "Phiếu gán nhãn đã nộp", tone: "amber" }
    ] as const;
  }, [summary]);

  const downloadCsv = useCallback(() => {
    if (!summary) return;
    const csv = buildProgressCsv(summary);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `viclickstance_progress_${new Date(summary.generatedAt).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [summary]);

  const latestBatch = summary?.latestProjectBatch;

  return (
    <div className="content-frame dashboard-fit grid gap-5">
      <DashboardHero summary={summary} isLoading={isLoading} onRefresh={loadSummary} onExportCsv={downloadCsv} />

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4">
        {liveStats.map((stat) => <StatCard key={stat.title} stat={stat} />)}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {(summary?.roleProgress ?? []).map((item) => {
          const progress = item.target > 0 ? Math.min(100, Math.round((item.done / item.target) * 100)) : 0;
          return (
            <Card key={item.role} className="dashboard-chart-card rounded-[1.4rem] border-white/70 bg-white/90 shadow-[0_14px_40px_rgba(15,23,42,.08)]">
              <CardHeader className="gap-1 pb-3">
                <CardTitle className="text-base font-black text-slate-950">{item.label}</CardTitle>
                <p className="text-xs font-semibold text-slate-500">{item.note}</p>
              </CardHeader>
              <CardContent className="grid gap-3">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <div className="text-2xl font-black tracking-[-0.06em] text-slate-950">{item.done.toLocaleString("vi-VN")}</div>
                    <p className="text-xs font-semibold text-slate-500">/{item.target.toLocaleString("vi-VN")} mẫu</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 px-3 py-2 text-right text-xs font-bold text-slate-600">
                    <div>{item.members} mem</div>
                    <div>{item.activeMembers} active</div>
                  </div>
                </div>
                <Progress value={progress} className="h-2" indicatorClassName={progress >= 100 ? "bg-emerald-500" : "bg-sky-500"} />
                <div className="text-xs font-semibold text-slate-500">Tiến độ hiện tại: {progress}%</div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,.65fr)]">
        <Card className="dashboard-chart-card rounded-[1.4rem] border-white/70 bg-white/90 shadow-[0_14px_40px_rgba(15,23,42,.08)]">
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-black text-slate-950">Batch mới nhất</CardTitle>
            <p className="text-xs font-semibold text-slate-500">Báo cáo thật từ batch lớn gần nhất trong Supabase</p>
          </CardHeader>
          <CardContent className="grid gap-4">
            {latestBatch ? (
              <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 md:grid-cols-2">
                <div>
                  <div className="text-lg font-black text-slate-950">{latestBatch.code}</div>
                  <div className="mt-1 text-xs font-semibold text-slate-500">{latestBatch.title ?? "No title"}</div>
                  <div className="mt-3 grid gap-2 text-sm font-semibold text-slate-700">
                    <div>Nguồn: {latestBatch.sourceCount} · Category: {latestBatch.categoryCount}</div>
                    <div>Batch con: {latestBatch.collectionBatchCount} · Target: {latestBatch.collectionTargetTotal}</div>
                    <div>Raw hiện có: {latestBatch.rawCount} · Processed: {latestBatch.processedCount} · Annotation: {latestBatch.annotationCount}</div>
                  </div>
                </div>
                <div className="grid gap-2 text-xs font-semibold text-slate-600">
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">OPEN: {latestBatch.collectionOpenCount}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">READY_FOR_PROCESSING: {latestBatch.collectionReadyCount}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Locked: {latestBatch.collectionLockedCount}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Process runs: {latestBatch.processingRunCount}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Annotation batches: {latestBatch.annotationBatchCount}</div>
                </div>
              </div>
            ) : <div className="rounded-2xl bg-slate-50 px-4 py-5 text-sm font-semibold text-slate-500">Chưa có batch lớn nào.</div>}

            <div className="dashboard-table-wrap max-h-[22rem] overflow-auto rounded-2xl ring-1 ring-slate-100">
              <table className="min-w-full border-separate border-spacing-0 text-left text-xs font-semibold">
                <thead className="sticky top-0 bg-white text-slate-500">
                  <tr>
                    <th className="border-b border-slate-100 px-3 py-3">Batch con</th>
                    <th className="border-b border-slate-100 px-3 py-3">Assignee</th>
                    <th className="border-b border-slate-100 px-3 py-3">Target</th>
                    <th className="border-b border-slate-100 px-3 py-3">Đã lưu</th>
                    <th className="border-b border-slate-100 px-3 py-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary?.latestCollectionBatches ?? []).slice(0, 12).map((batch) => (
                    <tr key={batch.batchCode} className="odd:bg-slate-50/60">
                      <td className="border-b border-slate-100 px-3 py-3 text-slate-950">{batch.batchCode}</td>
                      <td className="border-b border-slate-100 px-3 py-3 text-slate-600">{batch.assignee}</td>
                      <td className="border-b border-slate-100 px-3 py-3 text-slate-600">{batch.target}</td>
                      <td className="border-b border-slate-100 px-3 py-3 text-slate-600">{batch.saved}</td>
                      <td className="border-b border-slate-100 px-3 py-3 text-slate-600">{batch.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card className="dashboard-chart-card rounded-[1.4rem] border-white/70 bg-white/90 shadow-[0_14px_40px_rgba(15,23,42,.08)]">
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-black text-slate-950">Xuất báo cáo</CardTitle>
            <p className="text-xs font-semibold text-slate-500">Tải file tiến trình để mở nhanh bằng Excel hoặc Google Sheet</p>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Button type="button" onClick={downloadCsv} disabled={!summary || isLoading} className="min-h-11 justify-start gap-2 rounded-2xl text-sm font-black">
              <Download className="h-4 w-4" /> Xuất CSV tiến trình
            </Button>
            <Button type="button" onClick={loadSummary} disabled={!accessToken || isLoading} className="min-h-11 justify-start gap-2 rounded-2xl text-sm font-black text-slate-700">
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /> {isLoading ? "Đang tải" : "Làm mới dữ liệu"}
            </Button>
            <div className="rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-600">
              <div>Role 1 raw: {summary?.counts.rawArticles ?? 0}</div>
              <div>Role 2 processed: {summary?.counts.processedSamples ?? 0}</div>
              <div>Role 3 submissions: {summary?.counts.annotationSubmissions ?? 0}</div>
              <div>Final records: {summary?.counts.finalDatasetRecords ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-amber-50 p-4 text-xs font-semibold leading-6 text-amber-900">
              Dashboard này chỉ đọc dữ liệu thật từ Supabase, không đụng vào luồng nhập liệu của các mem.
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(17rem,.65fr)]">
        <ProjectPipeline pipeline={summary?.pipeline ?? emptyPipeline} />
        <DonutChartCard title="Phân bổ nhãn đã gán" data={summary?.distributions.labels ?? []} centerValue={String(summary?.counts.annotationSubmissions ?? 0)} centerLabel="phiếu" />
      </section>

      <section className="grid gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))] 2xl:grid-cols-[repeat(3,minmax(0,1fr))]">
        <DonutChartCard title="Phân bổ theo nguồn" data={summary?.distributions.sources ?? []} centerValue={String(summary?.counts.rawArticles ?? 0)} centerLabel="raw" compact />
        <DonutChartCard title="Phân bổ theo danh mục" data={summary?.distributions.categories ?? []} centerValue={String(summary?.counts.rawArticles ?? 0)} centerLabel="raw" compact />
        <CircularProgressCard imageQuality={summary?.imageQuality ?? { valid: 0, total: 0, percent: 0 }} />
      </section>

      <RecentSamplesTable samples={summary?.recentSamples ?? []} />
    </div>
  );
}

function DashboardHero({ summary, isLoading, onRefresh, onExportCsv }: { summary: DashboardSummary | null; isLoading: boolean; onRefresh: () => void; onExportCsv: () => void }) {
  const rawArticles = summary?.counts.rawArticles ?? 0;
  const processedSamples = summary?.counts.processedSamples ?? 0;
  const readiness = summary?.readiness ?? 0;
  const activeCoverage = summary?.activeCoverage ?? 0;
  const bars = summary?.pipeline?.length ? summary.pipeline.map((stage) => stage.value) : emptyPipeline.map((stage) => stage.value);
  const heroStats = [
    { label: "raw samples", value: rawArticles.toLocaleString("vi-VN"), icon: Database },
    { label: "coverage", value: `${activeCoverage}%`, icon: CheckCircle2 },
    { label: "status", value: summary?.health === "connected" ? "Live" : "Check", icon: Zap }
  ];
  const hasAnyData = rawArticles > 0 || processedSamples > 0;

  return (
    <section className="premium-glow relative grid overflow-hidden rounded-[2.15rem] p-6 text-white shadow-[0_30px_90px_rgba(110,19,31,.18)] lg:grid-cols-[minmax(0,1.12fr)_minmax(20rem,.88fr)] lg:p-7">
      <div className="pointer-events-none absolute -bottom-56 -right-40 h-[28rem] w-[28rem] rounded-full bg-white/14" />
      <div className="relative z-10 min-w-0">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/13 px-3 py-2 text-xs font-bold text-white/90 backdrop-blur">
          <Sparkles className="h-3.5 w-3.5" /> ViClickStance · Data workspace
        </span>
        <h2 className="mt-5 max-w-[45rem] text-[clamp(2.25rem,5vw,4rem)] font-black leading-[0.94] tracking-[-0.085em]">Dashboard điều hành dữ liệu</h2>
        <p className="mt-4 max-w-[42rem] text-sm leading-6 text-white/80">{isLoading ? "Đang cập nhật số liệu từ Supabase..." : hasAnyData ? `Kho hiện có ${rawArticles.toLocaleString("vi-VN")} raw articles và ${processedSamples.toLocaleString("vi-VN")} processed samples.` : "Kho dữ liệu chưa có mẫu."}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {heroStats.map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-[1.1rem] border border-white/13 bg-white/12 px-4 py-3 backdrop-blur">
              <div className="flex items-center gap-2 text-white/70"><Icon className="h-4 w-4" /><span className="text-xs font-semibold">{label}</span></div>
              <b className="mt-1 block text-2xl font-black tracking-[-0.055em]">{value}</b>
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button type="button" onClick={onRefresh} disabled={!summary || isLoading} className="min-h-10 rounded-full bg-white px-4 text-xs font-black text-slate-900 hover:bg-white/95">
            <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /> {isLoading ? "Đang tải" : "Làm mới"}
          </Button>
          <Button type="button" onClick={onExportCsv} disabled={!summary} className="min-h-10 rounded-full border-white/30 bg-transparent px-4 text-xs font-black text-white hover:bg-white/10">
            <Download className="mr-2 h-4 w-4" /> Xuất CSV
          </Button>
        </div>
      </div>

      <div className="relative z-10 mt-6 rounded-[1.8rem] border border-white/40 bg-white/88 p-5 text-slate-950 shadow-[0_24px_80px_rgba(25,10,18,.2)] backdrop-blur lg:mt-0">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold text-slate-950">Dataset readiness</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">Tính từ processed_samples thật</p>
          </div>
          <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-primary">{summary?.health === "connected" ? "Live" : "Check"}</span>
        </div>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <strong className="block text-[2.75rem] font-black leading-none tracking-[-0.075em]">{readiness}%</strong>
            <span className="mt-2 inline-flex items-center gap-1 text-sm font-black text-emerald-500"><TrendingUp className="h-4 w-4" /> {rawArticles > 0 ? `${rawArticles.toLocaleString("vi-VN")} raw đã lưu` : "Chưa có raw mẫu"}</span>
          </div>
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-primary"><BarChart3 className="h-6 w-6" /></div>
        </div>
        <div className="mt-6 grid h-28 grid-cols-8 items-end gap-2">
          {bars.map((height, index) => <span key={`${height}-${index}`} className="rounded-t-full rounded-b-lg bg-gradient-to-b from-rose-300 to-primary shadow-[0_8px_16px_rgba(229,9,20,.17)]" style={{ height: height > 0 ? `${height}%` : "0%", opacity: height <= 0 ? 0 : 1 }} />)}
        </div>
      </div>
    </section>
  );
}

