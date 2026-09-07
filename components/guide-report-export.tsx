"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ExternalLink, FileSpreadsheet, Sheet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Options = {
  projectBatches: Array<{ id: string; code: string; title: string; monthStart: string; monthEnd: string; status: string }>;
  months: string[];
  sources: Array<{ id: string; name: string; domain: string; active: boolean }>;
  categories: Array<{ code: string; name: string }>;
};

const initialFilters = { projectBatchId: "", month: "", sourceId: "", category: "", status: "VALID_ONLY" };

export function GuideReportExport({ accessToken }: { accessToken?: string }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [message, setMessage] = useState("");
  const [sheet, setSheet] = useState<{ url: string; folderPath: string | null; warning: string | null } | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    setLoadingOptions(true);
    fetch("/api/reports/guide-export?action=options", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" })
      .then(async (response) => ({ response, payload: await response.json().catch(() => ({})) }))
      .then(({ response, payload }) => { if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được bộ lọc."); setOptions(payload.options); })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Không tải được bộ lọc."))
      .finally(() => setLoadingOptions(false));
  }, [accessToken]);

  const query = useMemo(() => new URLSearchParams(Object.entries(filters).filter(([, value]) => value).map(([key, value]) => [key, value])).toString(), [filters]);
  const fieldClass = "h-10 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800";

  async function downloadExcel() {
    if (!accessToken) return;
    setMessage("Đang chuẩn bị Excel; phạm vi toàn dự án có thể mất một lúc…");
    try {
      const response = await fetch(`/api/reports/guide-export?${query}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      if (!response.ok) { const payload = await response.json().catch(() => ({})); throw new Error(payload?.message || "Không xuất được Excel."); }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const fileName = disposition.match(/filename="([^"]+)"/)?.[1] || "ViClickStance_Report.xlsx";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      setMessage("Đã tải Excel. Đây là bản báo cáo chỉ đọc, không đồng bộ ngược vào hệ thống.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không xuất được Excel.");
    }
  }

  async function createSheet() {
    if (!accessToken || creatingSheet) return;
    setCreatingSheet(true); setSheet(null); setMessage("Đang tạo Google Sheet và đưa vào folder báo cáo…");
    try {
      const response = await fetch("/api/reports/guide-export", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ filters }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tạo được Google Sheet.");
      setSheet(payload.sheet); setMessage(payload.sheet.warning || "Đã tạo Google Sheet. File này không có cơ chế ghi ngược vào dữ liệu gốc.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tạo được Google Sheet.");
    } finally {
      setCreatingSheet(false);
    }
  }

  return <Card className="rounded-[1.5rem] border-white/70 bg-white/90 shadow-[0_14px_40px_rgba(15,23,42,.08)]">
    <CardHeader className="gap-3 border-b border-slate-100"><div><Badge className="bg-blue-50 text-blue-700">PM · BÁO CÁO CHỈ ĐỌC</Badge><CardTitle className="mt-3 flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-primary" />Xuất dữ liệu theo guide</CardTitle><p className="mt-2 max-w-4xl text-sm font-semibold leading-6 text-slate-500">Excel và Google Sheet dùng chung một bộ dữ liệu, liên kết xuyên Role 1 → Role 2 → Role 3 → QC/final. Có thể lọc theo batch, tháng, nguồn, category và trạng thái.</p></div></CardHeader>
    <CardContent className="grid gap-4 pt-5">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-1 text-xs font-bold text-slate-500">Batch<select value={filters.projectBatchId} onChange={(event) => setFilters((current) => ({ ...current, projectBatchId: event.target.value }))} className={fieldClass} disabled={loadingOptions}><option value="">Toàn dự án</option>{options?.projectBatches.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.monthStart}{item.monthStart !== item.monthEnd ? `→${item.monthEnd}` : ""}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-500">Tháng<select value={filters.month} onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))} className={fieldClass}><option value="">Tất cả tháng</option>{options?.months.map((month) => <option key={month} value={month}>{month}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-500">Nguồn<select value={filters.sourceId} onChange={(event) => setFilters((current) => ({ ...current, sourceId: event.target.value }))} className={fieldClass}><option value="">Tất cả nguồn</option>{options?.sources.map((source) => <option key={source.id} value={source.id}>{source.id} · {source.name}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-500">Category<select value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))} className={fieldClass}><option value="">Tất cả category</option>{options?.categories.map((category) => <option key={category.code} value={category.code}>{category.name}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-500">Trạng thái<select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className={fieldClass}><option value="VALID_ONLY">Chỉ đạt / VALID</option><option value="ALL">Gồm cả review / rejected</option></select></label>
      </div>
      <div className="flex flex-wrap items-center gap-2"><Button onClick={() => void downloadExcel()} disabled={!accessToken || loadingOptions}><FileSpreadsheet className="mr-2 h-4 w-4" />Tải Excel</Button><Button variant="outline" onClick={() => void createSheet()} disabled={!accessToken || loadingOptions || creatingSheet}><Sheet className={`mr-2 h-4 w-4 ${creatingSheet ? "animate-pulse" : ""}`} />{creatingSheet ? "Đang tạo Sheet…" : "Tạo Google Sheet"}</Button>{sheet?.url ? <a href={sheet.url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-emerald-50 px-4 text-sm font-black text-emerald-700">Mở Google Sheet <ExternalLink className="h-4 w-4" /></a> : null}</div>
      {message ? <div className={`rounded-xl p-3 text-sm font-semibold ${message.includes("Không") || message.includes("lỗi") ? "bg-rose-50 text-rose-700" : "bg-slate-50 text-slate-700"}`}><AlertTriangle className="mr-2 inline h-4 w-4" />{message}{sheet?.folderPath ? <span className="ml-2 font-mono text-xs">{sheet.folderPath}</span> : null}</div> : null}
      <p className="text-xs font-semibold leading-5 text-slate-500">Các sheet gồm: README, tổng quan, tiến độ thành viên, phân bố nguồn-category, raw, processed, annotations, QC, final dataset, issues và data dictionary.</p>
    </CardContent>
  </Card>;
}
