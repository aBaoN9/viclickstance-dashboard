"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowDownToLine, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, RefreshCw, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AuthProfile } from "@/lib/auth-roles";
import type { ProjectMember } from "@/lib/project-personnel";

type Report = {
  generatedAt: string;
  member: { code: string; name: string; role: string; roleLabel: string };
  period: { today: string; weekStart: string; weekEnd: string };
  summary: { today: number; thisWeek: number; allTime: number; sentDownstream: number; assignedTarget: number; inProgress: number; drafts: number; issues: number };
  kpi: { target: number; achieved: number; percent: number; status: "ACHIEVED" | "ON_TRACK" | "BEHIND"; unit: string };
  daily: Array<{ date: string; completed: number; target: number; percent: number; status: "ACHIEVED" | "ON_TRACK" | "BEHIND"; unit: string }>;
  statusBreakdown: Array<{ status: string; count: number }>;
  history: Array<{ id: string; secondaryId: string | null; completedAt: string; status: string; batchCode: string | null; sourceId: string | null; category: string | null; note: string; sentDownstream: boolean }>;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

function formatDate(value: string) {
  return new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export function MemberProgressPanel({ accessToken, profile, activeMember }: { accessToken?: string; profile?: AuthProfile; activeMember?: ProjectMember | null }) {
  const [report, setReport] = useState<Report | null>(null);
  const [members, setMembers] = useState<Array<{ code: string; name: string; roleLabel: string }>>([]);
  const [memberCode, setMemberCode] = useState(activeMember?.code ?? "");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const canChoose = profile?.role === "PROJECT_MANAGER" || profile?.role === "STUDENT_LEADER";

  async function load(nextPage = page, nextMember = memberCode) {
    if (!accessToken) return;
    setLoading(true);
    setMessage("");
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: "25" });
      if (canChoose && nextMember) params.set("memberCode", nextMember);
      const response = await fetch(`/api/reports/personal-progress?${params}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được tiến độ cá nhân.");
      setReport(payload.report);
      setMembers(payload.members ?? []);
      if (canChoose && !nextMember && payload.report?.member?.code) setMemberCode(payload.report.member.code);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tải được tiến độ cá nhân.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(1, activeMember?.code ?? memberCode); }, [accessToken, activeMember?.code]);
  const maxDaily = useMemo(() => Math.max(1, ...(report?.daily.map((item) => Math.max(item.completed, item.target)) ?? [1])), [report]);
  const kpiStatusLabel = report?.kpi.status === "ACHIEVED" ? "Đạt KPI" : report?.kpi.status === "ON_TRACK" ? "Đang theo kịp" : "Cần tăng tốc";
  const kpiStatusClass = report?.kpi.status === "ACHIEVED" ? "bg-emerald-100 text-emerald-800" : report?.kpi.status === "ON_TRACK" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800";
  const summaryCards = report ? [
    { label: "Hôm nay", value: report.summary.today, icon: CalendarDays, note: "Sản phẩm đã lưu/nộp thành công" },
    { label: "Tuần này", value: report.summary.thisWeek, icon: Target, note: `${report.period.weekStart} → ${report.period.weekEnd}` },
    { label: "Toàn thời gian", value: report.summary.allTime, icon: ClipboardList, note: "Không tính số lần bấm lưu" },
    { label: "Đã sang khâu sau", value: report.summary.sentDownstream, icon: ArrowDownToLine, note: "Có đầu ra được khâu kế tiếp sử dụng" }
  ] : [];

  return <div className="content-frame grid gap-5">
    <section className="rounded-[1.6rem] border border-white/70 bg-gradient-to-br from-blue-950 via-blue-900 to-sky-700 p-6 text-white shadow-[0_20px_55px_rgba(30,64,175,.22)]">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div><p className="text-xs font-black uppercase tracking-[0.2em] text-blue-200">Tiến độ của tôi</p><h2 className="mt-2 text-2xl font-black">{report?.member.roleLabel ?? "Đang tải dữ liệu"}</h2><p className="mt-2 max-w-2xl text-sm font-medium text-blue-100">Chỉ đếm sản phẩm duy nhất đã lưu hoặc nộp thành công. Nháp và công việc đang giữ được tách riêng.</p></div>
        <div className="flex flex-wrap items-end gap-2">{canChoose ? <label className="grid gap-1 text-xs font-bold text-blue-100">Thành viên<select value={memberCode} onChange={(event) => { setMemberCode(event.target.value); setPage(1); void load(1, event.target.value); }} className="h-10 min-w-[15rem] rounded-xl border border-white/20 bg-white px-3 text-sm font-bold text-slate-900">{members.map((member) => <option key={member.code} value={member.code}>{member.code} · {member.name}</option>)}</select></label> : null}<Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Làm mới</Button></div>
      </div>
    </section>
    {message ? <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700"><AlertCircle className="mr-2 inline h-4 w-4" />{message}</div> : null}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{summaryCards.map(({ label, value, icon: Icon, note }) => <Card key={label} className="rounded-[1.4rem] border-white/70 bg-white/90"><CardContent className="p-5"><div className="flex items-center justify-between"><span className="text-sm font-bold text-slate-500">{label}</span><Icon className="h-5 w-5 text-primary" /></div><div className="mt-3 text-3xl font-black text-slate-950">{value.toLocaleString("vi-VN")}</div><p className="mt-1 text-xs font-semibold text-slate-400">{note}</p></CardContent></Card>)}</section>
    {report ? <Card className="rounded-[1.4rem] border-blue-100 bg-blue-50/70"><CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle>KPI hôm nay</CardTitle><p className="mt-1 text-xs font-semibold text-slate-500">Tự reset lúc 00:00 theo giờ Việt Nam</p></div><Badge className={kpiStatusClass}>{kpiStatusLabel}</Badge></CardHeader><CardContent><div className="flex items-end justify-between gap-4"><div><span className="text-4xl font-black text-slate-950">{report.kpi.achieved.toLocaleString("vi-VN")}</span><span className="ml-2 text-sm font-bold text-slate-500">/ {report.kpi.target.toLocaleString("vi-VN")} {report.kpi.unit}</span></div><b className="text-2xl font-black text-blue-700">{report.kpi.percent}%</b></div><div className="mt-4 h-3 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-gradient-to-r from-blue-700 to-sky-400" style={{ width: report.kpi.percent + "%" }} /></div><p className="mt-3 text-xs font-semibold text-slate-500">KPI chỉ tính sản phẩm đã lưu/nộp thành công, không tính nháp hoặc thao tác trùng.</p></CardContent></Card> : null}
    {report ? <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Card className="rounded-[1.4rem] border-white/70 bg-white/90"><CardHeader><CardTitle>Hoạt động 7 ngày gần nhất</CardTitle></CardHeader><CardContent><div className="grid h-48 grid-cols-7 items-end gap-2">{report.daily.map((item) => <div key={item.date} className="grid h-full grid-rows-[1fr_auto_auto] items-end gap-2 text-center"><div className="flex h-full items-end justify-center"><div className="w-full max-w-10 rounded-t-xl bg-gradient-to-t from-blue-700 to-sky-400" style={{ height: `${Math.max(5, Math.round(item.completed / maxDaily * 100))}%` }} /></div><b className="text-sm text-slate-800">{item.completed}</b><span className="text-[10px] font-bold text-slate-400">{item.date.slice(5)}</span></div>)}</div></CardContent></Card>
      <Card className="rounded-[1.4rem] border-white/70 bg-white/90"><CardHeader><CardTitle>Công việc hiện tại</CardTitle></CardHeader><CardContent className="grid gap-3 text-sm"><div className="flex justify-between"><span>Mục tiêu đã giao</span><b>{report.summary.assignedTarget}</b></div><div className="flex justify-between"><span>Đang giữ/chưa hoàn tất</span><b>{report.summary.inProgress}</b></div><div className="flex justify-between"><span>Bản nháp</span><b>{report.summary.drafts}</b></div><div className="flex justify-between"><span>Cần chú ý</span><b className="text-amber-700">{report.summary.issues}</b></div><div className="flex flex-wrap gap-2 pt-2">{report.statusBreakdown.map((item) => <Badge key={item.status} variant="secondary">{item.status}: {item.count}</Badge>)}</div></CardContent></Card>
    </section> : null}
    {report ? <Card className="rounded-[1.4rem] border-white/70 bg-white/90"><CardHeader><CardTitle>Lịch sử KPI 7 ngày</CardTitle><p className="text-xs font-semibold text-slate-500">Mục tiêu được so theo vai trò, dữ liệu tự reset theo ngày Việt Nam.</p></CardHeader><CardContent><div className="grid gap-2">{report.daily.map((item) => <div key={item.date} className="flex items-center gap-3 text-sm"><span className="w-12 text-xs font-bold text-slate-500">{item.date.slice(5)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className={item.status === "ACHIEVED" ? "h-full rounded-full bg-emerald-500" : item.status === "ON_TRACK" ? "h-full rounded-full bg-amber-400" : "h-full rounded-full bg-blue-500"} style={{ width: Math.min(100, item.percent) + "%" }} /></div><b className="w-20 text-right text-xs text-slate-700">{item.completed}/{item.target}</b></div>)}</div></CardContent></Card> : null}
    <Card className="overflow-hidden rounded-[1.4rem] border-white/70 bg-white/90"><CardHeader><CardTitle>Lịch sử sản phẩm của tôi</CardTitle></CardHeader><CardContent className="p-0"><div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Raw/Sample</th><th className="px-4 py-3">Batch</th><th className="px-4 py-3">Nguồn · Category</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Thời gian</th></tr></thead><tbody>{report?.history.map((item) => <tr key={`${item.id}-${item.secondaryId}`} className="border-t border-slate-100"><td className="px-4 py-3"><b className="block text-slate-900">{item.id}</b><small className="text-slate-400">{item.secondaryId ?? item.note}</small></td><td className="px-4 py-3 text-xs font-semibold text-slate-600">{item.batchCode ?? "--"}</td><td className="px-4 py-3 text-xs"><b>{item.sourceId ?? "--"}</b><span className="block text-slate-400">{item.category ?? "--"}</span></td><td className="px-4 py-3"><Badge className={item.status.includes("REVIEW") || item.status.includes("Cần") ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}>{item.status}</Badge></td><td className="px-4 py-3 text-xs font-semibold text-slate-500">{formatDate(item.completedAt)}</td></tr>)}{!loading && !report?.history.length ? <tr><td colSpan={5} className="px-4 py-10 text-center text-sm font-semibold text-slate-400">Chưa có sản phẩm hoàn thành.</td></tr> : null}</tbody></table></div><div className="flex items-center justify-between border-t border-slate-100 px-4 py-3"><span className="text-xs font-semibold text-slate-500">{report ? `${report.pagination.total} sản phẩm · trang ${report.pagination.page}/${report.pagination.totalPages}` : "Đang tải"}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={!report || page <= 1 || loading} onClick={() => { const next = page - 1; setPage(next); void load(next); }}><ChevronLeft className="h-4 w-4" /></Button><Button size="sm" variant="outline" disabled={!report || page >= report.pagination.totalPages || loading} onClick={() => { const next = page + 1; setPage(next); void load(next); }}><ChevronRight className="h-4 w-4" /></Button></div></div></CardContent></Card>
  </div>;
}
