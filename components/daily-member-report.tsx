"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, RefreshCw, TrendingUp, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ReportRow = {
  code: string;
  name: string;
  roleLabel: string;
  completed: number;
  accepted: number;
  issueCount: number;
  inProgress: number;
  drafts: number;
  openIssues: number;
  lastActivityAt: string | null;
  state: string;
  kpiTarget: number;
  kpiProgress: number;
  kpiStatus: "ACHIEVED" | "ON_TRACK" | "BEHIND";
  kpiUnit: string;
};

type DailyReport = {
  rows: ReportRow[];
  summary: {
    completed: number;
    accepted: number;
    activeMembers: number;
    noActivityMembers: number;
    inProgress: number;
    openIssues: number;
    kpiAchieved: number;
    kpiTarget: number;
    kpiProgress: number;
  };
  kpiHistory: Array<{ date: string; achieved: number; target: number; percent: number }>;
};

const stateLabels: Record<string, string> = { ACTIVE: "Có hoạt động", NO_ACTIVITY: "Chưa có sản phẩm", IN_PROGRESS: "Đang giữ việc", ATTENTION: "Cần chú ý" };
const stateClasses: Record<string, string> = { ACTIVE: "bg-emerald-100 text-emerald-800", NO_ACTIVITY: "bg-slate-100 text-slate-600", IN_PROGRESS: "bg-sky-100 text-sky-800", ATTENTION: "bg-amber-100 text-amber-800" };
const kpiLabels = { ACHIEVED: "Đạt KPI", ON_TRACK: "Đang theo dõi", BEHIND: "Chưa đạt" };
const kpiClasses = { ACHIEVED: "bg-emerald-100 text-emerald-800", ON_TRACK: "bg-sky-100 text-sky-800", BEHIND: "bg-amber-100 text-amber-800" };

export function DailyMemberReport({ accessToken }: { accessToken?: string }) {
  const [report, setReport] = useState<DailyReport | null>(null);
  const [date, setDate] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()));
  const [role, setRole] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    if (!accessToken) return;
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch(`/api/reports/daily-members?${new URLSearchParams({ date, role })}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được báo cáo nhân sự.");
      setReport(payload.report);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tải được báo cáo nhân sự.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [accessToken, date, role]);
  const metrics = report ? [
    ["KPI đạt", `${report.summary.kpiAchieved}/${report.summary.kpiTarget}`],
    ["Tiến độ KPI", `${report.summary.kpiProgress}%`],
    ["Hoàn thành", report.summary.completed],
    ["Đạt", report.summary.accepted],
    ["Có hoạt động", report.summary.activeMembers],
    ["Chưa có", report.summary.noActivityMembers],
    ["Đang giữ", report.summary.inProgress],
    ["Cần chú ý", report.summary.openIssues]
  ] : [];
  const maxHistory = Math.max(1, ...(report?.kpiHistory.map((item) => item.target) ?? [1]));

  return <Card className="rounded-[1.5rem] border-white/70 bg-white/90 shadow-[0_14px_40px_rgba(15,23,42,.08)]">
    <CardHeader className="gap-4 border-b border-slate-100">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div><CardTitle className="flex items-center gap-2"><UsersRound className="h-5 w-5 text-primary" />Báo cáo nhân sự hằng ngày</CardTitle><p className="mt-2 text-xs font-semibold text-slate-500">KPI reset theo 00:00 giờ Việt Nam; đếm sản phẩm thực tế đã lưu/nộp, tách riêng công việc đang giữ và vấn đề chất lượng.</p></div>
        <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs font-bold text-slate-500">Ngày<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800" /></label><label className="grid gap-1 text-xs font-bold text-slate-500">Role<select value={role} onChange={(event) => setRole(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800"><option value="ALL">Tất cả</option><option value="COLLECTION">Role 1</option><option value="PROCESSING">Role 2</option><option value="ANNOTATION">Role 3</option></select></label><Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Làm mới</Button></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-8">{metrics.map(([label, value]) => <div key={String(label)} className="rounded-2xl bg-slate-50 p-3"><div className="text-xs font-bold text-slate-500">{label}</div><div className="mt-1 text-xl font-black text-slate-950">{typeof value === "number" ? value.toLocaleString("vi-VN") : value}</div></div>)}</div>
      {message ? <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700"><AlertTriangle className="mr-2 inline h-4 w-4" />{message}</p> : null}
    </CardHeader>
    <CardContent className="grid gap-5 p-0">
      <div className="overflow-x-auto"><table className="min-w-[980px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Thành viên</th><th className="px-4 py-3">KPI ngày</th><th className="px-4 py-3">Hoàn thành</th><th className="px-4 py-3">Đạt / Vấn đề</th><th className="px-4 py-3">Đang giữ / Nháp</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Hoạt động cuối</th></tr></thead><tbody>{report?.rows.map((row) => <tr key={row.code} className="border-t border-slate-100"><td className="px-4 py-3"><b className="block text-slate-900">{row.code} · {row.name}</b><small className="text-slate-400">{row.roleLabel}</small></td><td className="min-w-48 px-4 py-3"><div className="flex items-center justify-between gap-2"><b className="text-slate-900">{row.completed}/{row.kpiTarget}</b><Badge className={kpiClasses[row.kpiStatus]}>{kpiLabels[row.kpiStatus]}</Badge></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${row.kpiStatus === "ACHIEVED" ? "bg-emerald-500" : row.kpiStatus === "ON_TRACK" ? "bg-sky-500" : "bg-amber-500"}`} style={{ width: `${row.kpiProgress}%` }} /></div><small className="mt-1 block text-xs text-slate-400">{row.kpiUnit} · {row.kpiProgress}%</small></td><td className="px-4 py-3 text-xl font-black text-slate-900">{row.completed}</td><td className="px-4 py-3"><b className="text-emerald-700">{row.accepted} đạt</b><span className="block text-xs text-amber-700">{row.issueCount} trong ngày · {row.openIssues} đang mở</span></td><td className="px-4 py-3"><b>{row.inProgress}</b><span className="block text-xs text-slate-400">{row.drafts} nháp</span></td><td className="px-4 py-3"><Badge className={stateClasses[row.state] ?? stateClasses.NO_ACTIVITY}>{stateLabels[row.state] ?? row.state}</Badge></td><td className="px-4 py-3 text-xs font-semibold text-slate-500">{row.lastActivityAt ? new Date(row.lastActivityAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "--"}</td></tr>)}{!loading && !report?.rows.length ? <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400"><CalendarDays className="mx-auto mb-2 h-6 w-6" />Không có thành viên phù hợp bộ lọc.</td></tr> : null}</tbody></table></div>
      {report ? <section className="border-t border-slate-100 px-4 pb-5 pt-1"><div className="mb-3 flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" /><b className="text-sm text-slate-900">Lịch sử KPI 7 ngày</b><span className="text-xs font-semibold text-slate-400">Mục tiêu tính theo thành viên có việc</span></div><div className="grid h-40 grid-cols-7 items-end gap-2">{report.kpiHistory.map((item) => <div key={item.date} className="grid h-full grid-rows-[1fr_auto_auto] items-end gap-1 text-center"><div className="flex h-full items-end justify-center"><div className="w-full max-w-12 rounded-t-xl bg-gradient-to-t from-blue-700 to-sky-400" style={{ height: `${Math.max(5, Math.round((item.achieved / maxHistory) * 100))}%` }} /></div><b className="text-xs text-slate-800">{item.achieved}/{item.target}</b><span className="text-[10px] font-bold text-slate-400">{item.date.slice(5)}</span></div>)}</div></section> : null}
    </CardContent>
  </Card>;
}
