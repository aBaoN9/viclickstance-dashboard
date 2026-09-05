"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Database, Download, Layers3, RefreshCw, Sparkles, Zap } from "lucide-react";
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
  id: string;
  code: string;
  title: string | null;
  target: number;
  sourceCount: number;
  categoryCount: number;
  monthStart: string | null;
  monthEnd: string | null;
  deadline: string | null;
  status: string;
  createdAt: string;
};
type ScopeCounts = {
  target: number;
  projectBatches: number;
  collectionBatches: number;
  rawArticles: number;
  eligibleRawArticles: number;
  excludedRawArticles: number;
  driveSuccess: number;
  processingRuns: number;
  processedSamples: number;
  validProcessedSamples: number;
  annotationAssignments: number;
  annotationSubmissions: number;
  annotatedSamples: number;
  annotationTarget: number;
  qcReviews: number;
  conflicts: number;
  resolvedConflicts: number;
  finalDatasetRecords: number;
  stageAssignments: number;
};
type DashboardScope = {
  key: string;
  kind: "overall" | "batch";
  label: string;
  batch: ProjectBatchSummary | null;
  counts: ScopeCounts;
  coverage: number;
  roleProgress: RoleProgress[];
  distributions: { sources: ChartItem[]; categories: ChartItem[]; labels: ChartItem[] };
  imageQuality: { valid: number; total: number; percent: number };
  driveAudit: Record<string, number>;
  recentSamples: RecentDashboardSample[];
  collectionBatches: Array<{ batchCode: string; sourceId: string; category: string; assignee: string; status: string; target: number; saved: number; driveSuccess: number }>;
  pipeline: Array<{ name: string; value: number; status: "done" | "active" | "warning" | "todo" }>;
};
type DashboardSummary = {
  success: boolean;
  generatedAt: string;
  health: "connected" | "needs_attention";
  errors: string[];
  latestBatchId: string | null;
  batchOptions: Array<{ id: string; code: string; title: string | null; target: number; createdAt: string; status: string }>;
  roles: Record<string, { total: number; active: number }>;
  scope: DashboardScope;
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

  const { scope } = summary;
  push("overview", "generated_at", summary.generatedAt);
  push("overview", "scope", scope.label, scope.kind);
  push("overview", "health", summary.health);
  Object.entries(scope.counts).forEach(([name, value]) => push("overview", name, value));
  push("overview", "collection_coverage_percent", `${scope.coverage}%`);

  for (const [role, info] of Object.entries(summary.roles)) {
    push("roles", role, info.total, `active=${info.active}`);
  }

  if (scope.batch) {
    push("selected_batch", "code", scope.batch.code);
    push("selected_batch", "target", scope.batch.target);
    push("selected_batch", "source_count", scope.batch.sourceCount);
    push("selected_batch", "category_count", scope.batch.categoryCount);
    push("selected_batch", "deadline", scope.batch.deadline);
  }

  scope.collectionBatches.forEach((batch, index) => {
    push("collection_batches", `#${index + 1} ${batch.batchCode}`, batch.target, `saved=${batch.saved};status=${batch.status};assignee=${batch.assignee};drive=${batch.driveSuccess}`);
  });

  scope.recentSamples.forEach((sample, index) => {
    push("recent_samples", `#${index + 1} ${sample.rawId}`, sample.status, `${sample.source} · ${sample.category}`);
  });

  return lines.join("\n");
}

export function DashboardContent({ accessToken }: { accessToken?: string }) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [scopeMode, setScopeMode] = useState<"overall" | "batch">("batch");
  const [selectedBatchId, setSelectedBatchId] = useState("latest");
  const activeScope = scopeMode === "overall" ? "overall" : selectedBatchId;

  const loadSummary = useCallback(async (forceRefresh = false) => {
    if (!accessToken) return;
    setIsLoading(true);
    try {
      const refreshQuery = forceRefresh ? "&refresh=1" : "";
      const response = await fetch(`/api/dashboard/summary?scope=${encodeURIComponent(activeScope)}${refreshQuery}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload?.success) setSummary(payload as DashboardSummary);
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, activeScope]);

  const refreshSummary = useCallback(() => loadSummary(true), [loadSummary]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const liveStats = useMemo(() => {
    const counts = summary?.scope.counts;
    const raw = counts?.rawArticles ?? 0;
    const processed = counts?.processedSamples ?? 0;
    const batches = counts?.collectionBatches ?? 0;
    const submissions = counts?.annotationSubmissions ?? 0;
    return [
      { title: "Raw articles", value: raw.toLocaleString("vi-VN"), note: `${counts?.eligibleRawArticles ?? raw} đủ điều kiện · ${counts?.excludedRawArticles ?? 0} loại trừ`, tone: "emerald" },
      { title: "Processed samples", value: processed.toLocaleString("vi-VN"), note: `${counts?.validProcessedSamples ?? 0} mẫu VALID`, tone: "violet" },
      { title: "Collection batches", value: batches.toLocaleString("vi-VN"), note: `${counts?.projectBatches ?? 0} batch lớn trong phạm vi`, tone: "blue" },
      { title: "Tổng lượt gán đã nộp", value: submissions.toLocaleString("vi-VN"), note: `${counts?.annotatedSamples ?? 0} mẫu đã có ít nhất một nhãn`, tone: "amber" }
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

  const scope = summary?.scope;
  const selectedBatch = scope?.batch;

  return (
    <div className="content-frame dashboard-fit grid gap-5">
      <section className="flex flex-col gap-3 rounded-[1.4rem] border border-white/70 bg-white/90 p-4 shadow-[0_14px_40px_rgba(15,23,42,.08)] lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">Phạm vi báo cáo</p>
          <h2 className="mt-1 text-lg font-black text-slate-950">Chọn số liệu muốn theo dõi</h2>
          <p className="mt-1 text-xs font-semibold text-slate-500">Mọi thẻ, biểu đồ và file CSV bên dưới dùng cùng một phạm vi. Số liệu được gom tối đa 45 giây để giảm tải.</p>
          {summary?.generatedAt ? <p className="mt-1 text-[11px] font-semibold text-slate-400">Cập nhật lúc {new Date(summary.generatedAt).toLocaleString("vi-VN")}</p> : null}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="inline-flex rounded-2xl bg-slate-100 p-1">
            <button type="button" onClick={() => setScopeMode("overall")} className={`rounded-xl px-4 py-2 text-xs font-black transition ${scopeMode === "overall" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>Toàn dự án</button>
            <button type="button" onClick={() => setScopeMode("batch")} className={`rounded-xl px-4 py-2 text-xs font-black transition ${scopeMode === "batch" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>Theo batch</button>
          </div>
          {scopeMode === "batch" ? <label className="grid gap-1 text-xs font-bold text-slate-500">Batch cần xem<select value={selectedBatchId} onChange={(event) => setSelectedBatchId(event.target.value)} className="h-10 min-w-[17rem] rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="latest">Batch mới nhất</option>{(summary?.batchOptions ?? []).map((batchOption) => <option key={batchOption.id} value={batchOption.id}>{batchOption.code} · {batchOption.target.toLocaleString("vi-VN")} bài</option>)}</select></label> : null}
        </div>
      </section>

      <DashboardHero summary={summary} isLoading={isLoading} onRefresh={refreshSummary} onExportCsv={downloadCsv} />

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4">
        {liveStats.map((stat) => <StatCard key={stat.title} stat={stat} />)}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {(scope?.roleProgress ?? []).map((item) => {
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
            <CardTitle className="text-base font-black text-slate-950">Phạm vi đang xem</CardTitle>
            <p className="text-xs font-semibold text-slate-500">{scope?.label ?? "Đang tải"} · dữ liệu thật từ Supabase</p>
          </CardHeader>
          <CardContent className="grid gap-4">
            {selectedBatch ? (
              <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 md:grid-cols-2">
                <div>
                  <div className="text-lg font-black text-slate-950">{selectedBatch.code}</div>
                  <div className="mt-1 text-xs font-semibold text-slate-500">{selectedBatch.title ?? "Chưa đặt tiêu đề"}</div>
                  <div className="mt-3 grid gap-2 text-sm font-semibold text-slate-700">
                    <div>Nguồn: {selectedBatch.sourceCount} · Category: {selectedBatch.categoryCount}</div>
                    <div>Khoảng tháng: {selectedBatch.monthStart ?? "--"} → {selectedBatch.monthEnd ?? "--"}</div>
                    <div>Deadline: {selectedBatch.deadline ?? "Chưa đặt"}</div>
                  </div>
                </div>
                <div className="grid gap-2 text-xs font-semibold text-slate-600">
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Target: {selectedBatch.target.toLocaleString("vi-VN")} bài</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Batch con: {scope?.counts.collectionBatches ?? 0}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Processing run: {scope?.counts.processingRuns ?? 0}</div>
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-100">Trạng thái: {selectedBatch.status}</div>
                </div>
              </div>
            ) : <div className="grid gap-2 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-700 md:grid-cols-3"><div>{scope?.counts.projectBatches ?? 0} batch lớn</div><div>Mục tiêu đã giao: {(scope?.counts.target ?? 0).toLocaleString("vi-VN")}</div><div>{scope?.counts.collectionBatches ?? 0} batch con</div></div>}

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
                  {(scope?.collectionBatches ?? []).slice(0, 12).map((batch) => (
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
            {(scope?.collectionBatches.length ?? 0) > 12 ? <p className="text-xs font-semibold text-slate-500">Đang hiển thị 12/{scope?.collectionBatches.length} batch con đầu tiên trong phạm vi.</p> : null}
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
            <Button type="button" onClick={refreshSummary} disabled={!accessToken || isLoading} className="min-h-11 justify-start gap-2 rounded-2xl text-sm font-black text-slate-700">
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /> {isLoading ? "Đang tải" : "Làm mới dữ liệu"}
            </Button>
            <div className="rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-600">
              <div>Phạm vi: {scope?.label ?? "--"}</div>
              <div>Role 1 raw: {scope?.counts.eligibleRawArticles ?? 0} đủ điều kiện / {scope?.counts.rawArticles ?? 0} đã lưu</div>
              <div>Role 2 processed: {scope?.counts.processedSamples ?? 0}</div>
              <div>Role 3 submissions: {scope?.counts.annotationSubmissions ?? 0}</div>
              <div>Final records: {scope?.counts.finalDatasetRecords ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-amber-50 p-4 text-xs font-semibold leading-6 text-amber-900">
              Dashboard này chỉ đọc dữ liệu thật từ Supabase, không đụng vào luồng nhập liệu của các mem.
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(17rem,.65fr)]">
        <ProjectPipeline pipeline={scope?.pipeline ?? emptyPipeline} />
        <DonutChartCard title="Phân bổ nhãn đã gán" data={scope?.distributions.labels ?? []} centerValue={String(scope?.counts.annotationSubmissions ?? 0)} centerLabel="phiếu" />
      </section>

      <section className="grid gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))] 2xl:grid-cols-[repeat(3,minmax(0,1fr))]">
        <DonutChartCard title="Phân bổ theo nguồn" data={scope?.distributions.sources ?? []} centerValue={String(scope?.counts.eligibleRawArticles ?? 0)} centerLabel="raw đạt" compact />
        <DonutChartCard title="Phân bổ theo danh mục" data={scope?.distributions.categories ?? []} centerValue={String(scope?.counts.eligibleRawArticles ?? 0)} centerLabel="raw đạt" compact />
        <CircularProgressCard imageQuality={scope?.imageQuality ?? { valid: 0, total: 0, percent: 0 }} />
      </section>

      <RecentSamplesTable samples={scope?.recentSamples ?? []} />
    </div>
  );
}

function DashboardHero({ summary, isLoading, onRefresh, onExportCsv }: { summary: DashboardSummary | null; isLoading: boolean; onRefresh: () => void; onExportCsv: () => void }) {
  const scope = summary?.scope;
  const counts = scope?.counts;
  const rawArticles = counts?.rawArticles ?? 0;
  const eligibleRawArticles = counts?.eligibleRawArticles ?? rawArticles;
  const excludedRawArticles = counts?.excludedRawArticles ?? 0;
  const processedSamples = counts?.processedSamples ?? 0;
  const submissions = counts?.annotationSubmissions ?? 0;
  const heroStats = [
    { label: "raw đã lưu", value: rawArticles.toLocaleString("vi-VN"), icon: Database },
    { label: "tiến độ thu thập", value: `${scope?.coverage ?? 0}%`, icon: CheckCircle2 },
    { label: "kết nối dữ liệu", value: summary?.health === "connected" ? "Ổn định" : "Cần kiểm tra", icon: Zap }
  ];
  const pipelineStages = [
    {
      name: "Thu thập",
      done: eligibleRawArticles,
      target: counts?.target ?? 0,
      note: `${rawArticles} đã lưu · ${excludedRawArticles} loại trừ`,
      color: "bg-emerald-500"
    },
    {
      name: "Xử lý",
      done: processedSamples,
      target: eligibleRawArticles,
      note: `${counts?.validProcessedSamples ?? 0} mẫu VALID`,
      color: "bg-violet-500"
    },
    {
      name: "Gán nhãn",
      done: submissions,
      target: counts?.annotationTarget ?? 0,
      note: `${counts?.annotatedSamples ?? 0} mẫu đã có ít nhất một nhãn`,
      color: "bg-amber-500"
    }
  ];
  const hasAnyData = rawArticles > 0 || processedSamples > 0 || submissions > 0;

  return (
    <section className="premium-glow relative grid overflow-hidden rounded-[2.15rem] p-6 text-white shadow-[0_30px_90px_rgba(110,19,31,.18)] lg:grid-cols-[minmax(0,1.12fr)_minmax(20rem,.88fr)] lg:p-7">
      <div className="pointer-events-none absolute -bottom-56 -right-40 h-[28rem] w-[28rem] rounded-full bg-white/14" />
      <div className="relative z-10 min-w-0">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/13 px-3 py-2 text-xs font-bold text-white/90 backdrop-blur">
          <Sparkles className="h-3.5 w-3.5" /> ViClickStance · Data workspace
        </span>
        <h2 className="mt-5 max-w-[45rem] text-[clamp(2.25rem,5vw,4rem)] font-black leading-[0.94] tracking-[-0.085em]">Dashboard điều hành dữ liệu</h2>
        <p className="mt-4 max-w-[42rem] text-sm leading-6 text-white/80">{isLoading ? "Đang cập nhật số liệu từ Supabase..." : hasAnyData ? `Đang xem ${scope?.label ?? "phạm vi đã chọn"}: ${eligibleRawArticles.toLocaleString("vi-VN")} raw đủ điều kiện, ${excludedRawArticles.toLocaleString("vi-VN")} raw loại trừ, ${processedSamples.toLocaleString("vi-VN")} processed và ${submissions.toLocaleString("vi-VN")} phiếu gán nhãn.` : `Phạm vi ${scope?.label ?? "đã chọn"} chưa có dữ liệu.`}</p>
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
            <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /> {isLoading ? "Đang tải" : "Làm mới số liệu"}
          </Button>
          <Button type="button" onClick={onExportCsv} disabled={!summary} className="min-h-10 rounded-full border-white/30 bg-transparent px-4 text-xs font-black text-white hover:bg-white/10">
            <Download className="mr-2 h-4 w-4" /> Xuất CSV
          </Button>
        </div>
      </div>

      <div className="relative z-10 mt-6 rounded-[1.8rem] border border-white/40 bg-white/92 p-5 text-slate-950 shadow-[0_24px_80px_rgba(25,10,18,.2)] backdrop-blur lg:mt-0">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold text-slate-950">Luồng tiến độ dữ liệu</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">Số liệu thật theo đúng phạm vi đang chọn</p>
          </div>
          <span className="max-w-[12rem] truncate rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-700">{scope?.label ?? "Đang tải"}</span>
        </div>
        <div className="mt-4 flex items-center gap-2 text-xs font-black text-slate-500">
          <span>Thu thập</span><ArrowRight className="h-3.5 w-3.5" /><span>Xử lý</span><ArrowRight className="h-3.5 w-3.5" /><span>Gán nhãn</span>
        </div>
        <div className="mt-4 grid gap-3">
          {pipelineStages.map((stage) => {
            const stageProgress = stage.target > 0 ? Math.min(100, Math.round((stage.done / stage.target) * 100)) : 0;
            return <div key={stage.name} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100"><div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2"><Layers3 className="h-4 w-4 text-slate-500" /><b className="text-sm text-slate-950">{stage.name}</b></div><p className="mt-1 text-[11px] font-semibold text-slate-500">{stage.note}</p></div><div className="text-right"><b className="text-sm text-slate-950">{stage.done.toLocaleString("vi-VN")}/{stage.target.toLocaleString("vi-VN")}</b><p className="text-[11px] font-black text-slate-500">{stageProgress}%</p></div></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full transition-all ${stage.color}`} style={{ width: `${stageProgress}%` }} /></div></div>;
          })}
        </div>
      </div>
    </section>
  );
}

