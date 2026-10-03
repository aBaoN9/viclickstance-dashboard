"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clipboard, Clock3, Database, Download, HardDrive, RefreshCw, RotateCcw, Server, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type HealthStatus = "HEALTHY" | "WARNING" | "ERROR" | "NEEDS_ATTENTION";
type HealthPayload = {
  generatedAt: string;
  overallStatus: HealthStatus;
  services: Array<{ id: string; label: string; status: HealthStatus; detail: string; latencyMs?: number }>;
  counters: { errors24h: number; warnings24h: number; pendingRetries: number; terminalRetries: number; failedDriveRaw: number; pendingDriveRaw: number; validSamples: number; annotationSubmissions: number; annotationTarget: number; role3RemainingSlots: number };
  environment: { vercelEnvironment: string; region: string | null; commitSha: string | null };
  events: Array<{ id: string; request_id: string; severity: "INFO" | "WARNING" | "ERROR"; area: string; action: string; status: string; message: string; member_code: string | null; batch_id: string | null; raw_id: string | null; sample_id: string | null; duration_ms: number | null; created_at: string }>;
  activeEvents: Array<{ id: string; request_id: string; severity: "WARNING" | "ERROR"; area: string; action: string; status: string; message: string; member_code: string | null; batch_id: string | null; raw_id: string | null; sample_id: string | null; duration_ms: number | null; created_at: string }>;
  resolvedEvents: Array<{ id: string; request_id: string; severity: "WARNING" | "ERROR"; area: string; action: string; status: string; message: string; member_code: string | null; batch_id: string | null; raw_id: string | null; sample_id: string | null; duration_ms: number | null; created_at: string; resolved_at: string; resolved_by_request_id: string | null }>;
  retryJobs: Array<{ id: string; job_type: string; entity_id: string; status: string; attempts: number; max_attempts: number; next_attempt_at: string; last_error: string | null; updated_at: string }>;
  dailySnapshots: Array<{ snapshot_date: string; metrics: Record<string, unknown>; generated_at: string }>;
  driveSync: { verification: string; note: string; raw: { total: number; recordedSuccess: number; failed: number; pending: number }; processing: { readyOrCompleted: number; missingOutputPath: number }; annotation: { total: number; missingExportPath: number } };
  qcReportSync: { revision: number; synced_revision: number; pending_count: number; status: "PENDING" | "RUNNING" | "SUCCESS" | "FAILED"; due_at: string | null; attempts: number; last_error: string | null; last_synced_at: string | null };
};
type DriveAuditResult = { layer: string; entityId: string; path: string; exists: boolean; error?: string; fileName?: string };

function formatDate(value: string | null | undefined) {
  if (!value) return "--";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function statusLabel(status: HealthStatus | string) {
  if (status === "HEALTHY" || status === "SUCCESS" || status === "COMPLETED") return "Ổn định";
  if (status === "WARNING" || status === "PENDING" || status === "RUNNING" || status === "RETRY_QUEUED") return "Cần theo dõi";
  return "Cần xử lý";
}

function statusClass(status: HealthStatus | string) {
  if (status === "HEALTHY" || status === "SUCCESS" || status === "COMPLETED") return "bg-emerald-50 text-emerald-700";
  if (status === "WARNING" || status === "PENDING" || status === "RUNNING" || status === "RETRY_QUEUED") return "bg-amber-50 text-amber-800";
  return "bg-rose-50 text-rose-700";
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

export function SystemHealthPanel({ accessToken }: { accessToken?: string }) {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [auditingDrive, setAuditingDrive] = useState(false);
  const [syncingQcReports, setSyncingQcReports] = useState(false);
  const [driveAudit, setDriveAudit] = useState<{ checked: number; exists: number; missing: number; unknown: number; results: DriveAuditResult[] } | null>(null);
  const [message, setMessage] = useState("");

  async function loadHealth() {
    if (!accessToken) return;
    setLoading(true);
    try {
      const response = await fetch("/api/system/health", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được tình trạng hệ thống.");
      setHealth(payload.health as HealthPayload);
      setMessage("Đã cập nhật dữ liệu vận hành mới nhất.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tải được tình trạng hệ thống.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadHealth(); }, [accessToken]);

  async function runRetries() {
    if (!accessToken) return;
    setRetrying(true);
    try {
      const response = await fetch("/api/system/retry-jobs", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ limit: 10 }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không chạy được hàng chờ retry.");
      const result = payload.result;
      setMessage(result?.retryJobs?.blocked ? payload.message : `Đã xử lý ${(result?.retryJobs?.claimed ?? 0) + (result?.assignmentBatches?.attempted ?? 0)} việc: ${(result?.retryJobs?.succeeded ?? 0) + (result?.assignmentBatches?.succeeded ?? 0)} thành công, ${(result?.retryJobs?.failed ?? 0) + (result?.assignmentBatches?.failed ?? 0)} còn lỗi; phục hồi ${result?.retryJobs?.recovery?.recovered ?? 0} job cũ.`);
      await loadHealth();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không chạy được hàng chờ retry.");
    } finally {
      setRetrying(false);
    }
  }

  async function runDriveAudit() {
    if (!accessToken) return;
    setAuditingDrive(true);
    try {
      const response = await fetch("/api/system/drive-audit", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không audit được Drive.");
      setDriveAudit({ ...payload.summary, unknown: payload.summary?.unknown ?? 0, results: payload.results ?? [] });
      setMessage(`Đã audit ${payload.summary?.checked ?? 0} đường dẫn Drive.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không audit được Drive.");
    } finally {
      setAuditingDrive(false);
    }
  }

  async function runQcReportSync() {
    if (!accessToken) return;
    setSyncingQcReports(true);
    try {
      const response = await fetch("/api/system/qc-report-sync", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không đồng bộ được báo cáo QC.");
      await loadHealth();
      setMessage(payload.result?.attempted ? "Đã cập nhật báo cáo QC trên Drive." : payload.result?.message || "Lượt đồng bộ QC khác đang chạy.");
    } catch (error) {
      await loadHealth();
      setMessage(error instanceof Error ? error.message : "Không đồng bộ được báo cáo QC.");
    } finally {
      setSyncingQcReports(false);
    }
  }

  function exportCsv() {
    if (!health) return;
    const snapshotRows = health.dailySnapshots.map((snapshot) => {
      const counts = snapshot.metrics?.counts && typeof snapshot.metrics.counts === "object" ? snapshot.metrics.counts as Record<string, unknown> : {};
      return [snapshot.snapshot_date, snapshot.generated_at, counts.target, counts.raw_articles, counts.valid_processed_samples, counts.annotation_submissions, counts.annotation_target, counts.qc_reviews, counts.final_dataset_records];
    });
    const rows = [
      ["generated_at", health.generatedAt],
      ["overall_status", health.overallStatus],
      ...Object.entries(health.counters),
      [],
      ["service", "status", "detail"],
      ...health.services.map((service) => [service.label, service.status, service.detail]),
      [],
      ["snapshot_date", "generated_at", "target", "raw_articles", "valid_processed_samples", "annotation_submissions", "annotation_target", "qc_reviews", "final_dataset_records"],
      ...snapshotRows,
      [],
      ["request_id", "severity", "area", "action", "status", "member", "entity", "duration_ms", "created_at", "message"],
      ...health.events.map((event) => [event.request_id, event.severity, event.area, event.action, event.status, event.member_code, event.raw_id || event.sample_id || event.batch_id, event.duration_ms, event.created_at, event.message])
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ViClickStance_Operations_${health.generatedAt.slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const recentEvents = useMemo(() => health?.activeEvents.slice(0, 30) ?? [], [health]);
  const resolvedEvents = useMemo(() => health?.resolvedEvents.slice(0, 10) ?? [], [health]);
  const activeRetries = useMemo(() => health?.retryJobs.filter((job) => job.status !== "COMPLETED").slice(0, 20) ?? [], [health]);
  const overallHealthy = health?.overallStatus === "HEALTHY";

  return (
    <section className="grid gap-5">
      <Card className="overflow-hidden border-sky-100 bg-[radial-gradient(circle_at_top_right,rgba(14,165,233,.15),transparent_32%),linear-gradient(135deg,#fff,#f8fbff)]">
        <CardContent className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex items-start gap-4"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-600 text-white"><Activity className="h-6 w-6" /></div><div><Badge className={health ? statusClass(health.overallStatus) : "bg-slate-100 text-slate-600"}>{health ? statusLabel(health.overallStatus) : "Đang kiểm tra"}</Badge><h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">Sức khỏe & vận hành hệ thống</h2><p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-slate-600">Theo dõi lỗi thật, hàng chờ đồng bộ Drive và khả năng cấp mẫu Role 3. Trang này chỉ đọc dữ liệu vận hành; nút retry chỉ chạy lại các việc đã thất bại.</p></div></div>
          <div className="flex flex-wrap gap-2"><Button onClick={loadHealth} disabled={loading} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />{loading ? "Đang tải" : "Làm mới"}</Button><Button onClick={runDriveAudit} disabled={auditingDrive} className="bg-sky-600 text-white hover:bg-sky-500"><HardDrive className={cn("mr-2 h-4 w-4", auditingDrive && "animate-pulse")} />{auditingDrive ? "Đang audit Drive" : "Audit Drive"}</Button><Button onClick={runRetries} disabled={retrying} className="bg-amber-500 text-white hover:bg-amber-400"><RotateCcw className={cn("mr-2 h-4 w-4", retrying && "animate-spin")} />{retrying ? "Đang retry" : "Chạy retry ngay"}</Button><Button onClick={exportCsv} disabled={!health} className="bg-slate-900 text-white hover:bg-slate-800"><Download className="mr-2 h-4 w-4" />Xuất CSV</Button></div>
        </CardContent>
      </Card>

      {message ? <p aria-live="polite" className="rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-600 ring-1 ring-slate-100">{message}</p> : null}

      {driveAudit ? <Card><CardHeader><CardTitle>Kết quả audit Drive</CardTitle><Badge className={driveAudit.missing || driveAudit.unknown ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}>{driveAudit.missing || driveAudit.unknown ? `${driveAudit.missing} thiếu · ${driveAudit.unknown} chưa xác minh` : "Không thiếu trong phạm vi kiểm tra"}</Badge></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-4"><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-500">Đã kiểm tra</p><p className="mt-1 text-xl font-black text-slate-950">{driveAudit.checked}</p></div><div className="rounded-2xl bg-emerald-50 p-4"><p className="text-xs font-bold uppercase text-emerald-700">Tồn tại</p><p className="mt-1 text-xl font-black text-emerald-800">{driveAudit.exists}</p></div><div className="rounded-2xl bg-rose-50 p-4"><p className="text-xs font-bold uppercase text-rose-700">Thiếu thật</p><p className="mt-1 text-xl font-black text-rose-800">{driveAudit.missing}</p></div><div className="rounded-2xl bg-amber-50 p-4"><p className="text-xs font-bold uppercase text-amber-700">Chưa xác minh</p><p className="mt-1 text-xl font-black text-amber-800">{driveAudit.unknown}</p></div></div>{driveAudit.missing || driveAudit.unknown ? <div className="mt-4 grid max-h-80 gap-2 overflow-auto">{driveAudit.results.filter((item) => !item.exists).map((item) => <div key={`${item.layer}:${item.entityId}:${item.path}`} className="rounded-xl bg-rose-50/70 p-3 text-sm"><b className="text-rose-900">{item.layer} · {item.entityId}</b><p className="mt-1 break-all font-mono text-xs text-rose-800">{item.path}</p>{item.error ? <p className="mt-1 text-xs font-semibold text-rose-700">{item.error}</p> : null}</div>)}</div> : null}</CardContent></Card> : null}

      <Card>
        <CardHeader><CardTitle>Báo cáo QC trên Drive</CardTitle><Badge className={statusClass(health?.qcReportSync.status ?? "PENDING")}>{health?.qcReportSync.status === "SUCCESS" ? "Đã ghi qua API Drive" : health?.qcReportSync.status === "RUNNING" ? "Đang đồng bộ" : health?.qcReportSync.status === "FAILED" ? "Lỗi đồng bộ" : "Chờ đồng bộ"}</Badge></CardHeader>
        <CardContent className="space-y-3 text-sm font-medium text-slate-600">
          <p>{health?.qcReportSync.pending_count ?? 0} thay đổi QC chưa xuất báo cáo · lần ghi thành công gần nhất: {formatDate(health?.qcReportSync.last_synced_at)}</p>
          <p>Đến hạn tự đồng bộ: {formatDate(health?.qcReportSync.due_at)} · lần thử {health?.qcReportSync.attempts ?? 0}/6</p>
          {health?.qcReportSync.last_error ? <p className="text-rose-700">{health.qcReportSync.last_error}</p> : null}
          <p className="text-xs">Trạng thái này xác nhận API Drive đã ghi báo cáo, không thay thế Audit Drive để kiểm tra file vật lý.</p>
          <Button onClick={runQcReportSync} disabled={syncingQcReports || !accessToken} className="bg-sky-600 text-white hover:bg-sky-500"><RefreshCw className={cn("mr-2 h-4 w-4", syncingQcReports && "animate-spin")} />{syncingQcReports ? "Đang đồng bộ" : "Đồng bộ báo cáo QC ngay"}</Button>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {(health?.services ?? []).map((service) => { const Icon = service.id === "supabase" ? Database : service.id === "drive" ? HardDrive : service.id === "role3" ? Activity : Server; return <Card key={service.id}><CardContent className="p-5"><div className="flex items-start justify-between gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><Icon className="h-5 w-5" /></div><Badge className={statusClass(service.status)}>{statusLabel(service.status)}</Badge></div><h3 className="mt-4 font-extrabold text-slate-950">{service.label}</h3><p className="mt-1 text-sm font-medium leading-5 text-slate-600">{service.detail}</p></CardContent></Card>; })}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[{ label: "Lỗi 24 giờ", value: health?.counters.errors24h ?? 0, icon: ShieldAlert, tone: "text-rose-600 bg-rose-50" }, { label: "Cảnh báo 24 giờ", value: health?.counters.warnings24h ?? 0, icon: AlertTriangle, tone: "text-amber-700 bg-amber-50" }, { label: "Đang chờ retry", value: health?.counters.pendingRetries ?? 0, icon: RotateCcw, tone: "text-sky-700 bg-sky-50" }, { label: "Lượt Role 3 còn lại", value: health?.counters.role3RemainingSlots ?? 0, icon: CheckCircle2, tone: "text-emerald-700 bg-emerald-50" }].map((item) => <Card key={item.label}><CardContent className="flex items-center gap-4 p-5"><div className={cn("grid h-11 w-11 place-items-center rounded-2xl", item.tone)}><item.icon className="h-5 w-5" /></div><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{item.label}</p><p className="mt-1 text-2xl font-black tabular-nums text-slate-950">{item.value.toLocaleString("vi-VN")}</p></div></CardContent></Card>)}</div>

        <Card><CardHeader><CardTitle>Đối soát lưu trữ Drive</CardTitle><Badge className="bg-amber-50 text-amber-800">Chưa xác minh vật lý</Badge></CardHeader><CardContent><p className="text-sm font-medium leading-6 text-slate-600">{health?.driveSync.note ?? "Chưa có dữ liệu đối soát."}</p><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-500">Raw · DB ghi nhận</p><p className="mt-1 text-xl font-black text-slate-950">{health?.driveSync.raw.recordedSuccess ?? 0}/{health?.driveSync.raw.total ?? 0}</p><p className="text-xs font-semibold text-slate-500">{health?.driveSync.raw.failed ?? 0} lỗi · {health?.driveSync.raw.pending ?? 0} chờ</p></div><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-500">Processing</p><p className="mt-1 text-xl font-black text-slate-950">{health?.driveSync.processing.readyOrCompleted ?? 0} hoàn tất</p><p className="text-xs font-semibold text-slate-500">{health?.driveSync.processing.missingOutputPath ?? 0} thiếu đường dẫn</p></div><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-500">Annotation</p><p className="mt-1 text-xl font-black text-slate-950">{health?.driveSync.annotation.total ?? 0} batch</p><p className="text-xs font-semibold text-slate-500">{health?.driveSync.annotation.missingExportPath ?? 0} thiếu đường dẫn</p></div></div></CardContent></Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.65fr)]">
        <Card><CardHeader><div><CardTitle>Đang cần xử lý</CardTitle><p className="mt-1 text-sm font-medium text-slate-500">Chỉ hiển thị lỗi chưa có lần chạy thành công sau đó.</p></div><Badge className={overallHealthy ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}>{recentEvents.length} sự kiện</Badge></CardHeader><CardContent><div className="grid max-h-[520px] gap-3 overflow-auto pr-1">{recentEvents.map((event) => <article key={event.id} className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="flex flex-wrap items-center gap-2"><Badge className={statusClass(event.severity === "ERROR" ? "ERROR" : "WARNING")}>{event.severity === "ERROR" ? "Lỗi" : "Cảnh báo"}</Badge><b className="text-sm text-slate-950">{event.area} · {event.action}</b></div><p className="mt-2 text-sm font-medium leading-5 text-slate-600">{event.message}</p></div><button aria-label={`Copy mã lỗi ${event.request_id}`} onClick={() => void navigator.clipboard.writeText(event.request_id)} className="flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"><Clipboard className="h-4 w-4" />{event.request_id.slice(0, 13)}</button></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-slate-500"><span>{formatDate(event.created_at)}</span>{event.member_code ? <span>{event.member_code}</span> : null}{event.raw_id || event.sample_id || event.batch_id ? <span>{event.raw_id || event.sample_id || event.batch_id}</span> : null}{event.duration_ms !== null ? <span>{event.duration_ms} ms</span> : null}</div></article>)}{!recentEvents.length ? <div className="grid min-h-40 place-items-center rounded-2xl bg-emerald-50 p-6 text-center text-sm font-semibold text-emerald-700"><div><CheckCircle2 className="mx-auto mb-2 h-8 w-8" />Không có lỗi đang chờ xử lý.</div></div> : null}</div>{resolvedEvents.length ? <div className="mt-5 border-t border-slate-100 pt-4"><div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="font-extrabold text-slate-900">Đã khắc phục gần đây</h3><p className="text-xs font-semibold text-slate-500">Giữ lại lịch sử để đối chiếu, không tính là lỗi hiện tại.</p></div><Badge className="bg-emerald-50 text-emerald-700">{resolvedEvents.length} sự kiện</Badge></div><div className="grid gap-2">{resolvedEvents.map((event) => <article key={event.id} className="rounded-xl bg-emerald-50/70 p-3 ring-1 ring-emerald-100"><div className="flex flex-wrap items-center gap-2"><Badge className="bg-emerald-100 text-emerald-700">Đã khắc phục</Badge><b className="text-sm text-slate-900">{event.area} · {event.action}</b></div><p className="mt-1 text-xs font-medium leading-5 text-slate-600">Lỗi lúc {formatDate(event.created_at)} · xác nhận ổn lúc {formatDate(event.resolved_at)}</p></article>)}</div></div> : null}</CardContent></Card>

        <div className="grid content-start gap-5"><Card><CardHeader><CardTitle>Hàng chờ Drive</CardTitle><Badge className={activeRetries.length ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"}>{activeRetries.length} việc</Badge></CardHeader><CardContent><div className="grid max-h-80 gap-2 overflow-auto">{activeRetries.map((job) => <div key={job.id} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100"><div className="flex items-center justify-between gap-2"><b className="text-xs text-slate-900">{job.job_type}</b><Badge className={statusClass(job.status)}>{statusLabel(job.status)}</Badge></div><p className="mt-2 break-all font-mono text-xs text-slate-600">{job.entity_id}</p><p className="mt-2 text-xs font-semibold text-slate-500">Lần {job.attempts}/{job.max_attempts} · tiếp theo {formatDate(job.next_attempt_at)}</p>{job.last_error ? <p className="mt-2 text-xs font-medium leading-5 text-rose-700">{job.last_error}</p> : null}</div>)}{!activeRetries.length ? <p className="rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-700">Không có việc đồng bộ tồn đọng.</p> : null}</div></CardContent></Card><Card><CardHeader><CardTitle>Snapshot tiến độ</CardTitle><Clock3 className="h-5 w-5 text-slate-400" /></CardHeader><CardContent><div className="grid gap-2">{(health?.dailySnapshots ?? []).slice(0, 7).map((snapshot) => <div key={snapshot.snapshot_date} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-3 text-sm"><b className="text-slate-900">{snapshot.snapshot_date}</b><span className="text-xs font-semibold text-slate-500">{formatDate(snapshot.generated_at)}</span></div>)}{!health?.dailySnapshots.length ? <p className="text-sm font-medium text-slate-500">Cron sẽ tạo snapshot đầu tiên lúc 18:00 mỗi ngày.</p> : null}</div><div className="mt-4 rounded-xl bg-slate-950 p-3 text-xs font-semibold text-slate-200"><p>Environment: {health?.environment.vercelEnvironment ?? "--"}</p><p className="mt-1">Region: {health?.environment.region ?? "auto"}</p><p className="mt-1 truncate">Commit: {health?.environment.commitSha?.slice(0, 12) ?? "local"}</p></div></CardContent></Card></div>
      </div>
    </section>
  );
}
