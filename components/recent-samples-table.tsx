"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type RecentDashboardSample = {
  id: string;
  rawId: string;
  title: string;
  source: string;
  category: string;
  status: string;
  time: string;
};

export function RecentSamplesTable({ samples }: { samples: RecentDashboardSample[] }) {
  const [showAll, setShowAll] = useState(false);
  const visibleSamples = showAll ? samples : samples.slice(0, 3);
  const hasHiddenSamples = samples.length > visibleSamples.length;

  return (
    <Card className="dashboard-recent-card min-h-0">
      <CardHeader><CardTitle>Mẫu xử lý gần đây</CardTitle></CardHeader>
      <CardContent>
        {!samples.length ? <div className="grid min-h-[11rem] place-items-center rounded-2xl bg-slate-50 p-5 text-center"><div><strong className="text-sm text-slate-700">Chưa có mẫu xử lý</strong><p className="mt-1 text-xs text-slate-500">Danh sách đang trống.</p></div></div> : <>
          <div className="dashboard-table-wrap reference-scrollbar">
            <table className="w-full min-w-[56rem] table-fixed border-collapse text-sm">
              <thead><tr className="border-b text-left text-xs font-bold text-slate-500"><th className="w-32 py-3">sample_id</th><th className="w-[25rem] py-3">Tiêu đề</th><th className="w-32 py-3">Nguồn</th><th className="w-36 py-3">Danh mục</th><th className="w-28 py-3">Trạng thái</th><th className="w-40 py-3">raw_id</th></tr></thead>
              <tbody>
                {visibleSamples.map((sample) => <tr key={sample.id} className="border-b border-slate-100 last:border-0"><td className="py-3 font-mono text-xs font-semibold text-primary">{sample.id}</td><td className="py-3"><span title={sample.title} className="two-line max-w-[22rem] font-medium leading-5 text-slate-900">{sample.title}</span></td><td className="py-3 text-slate-700">{sample.source}</td><td className="py-3 text-slate-700">{sample.category}</td><td className="py-3"><Badge className={sample.status === "VALID" ? "bg-emerald-50 text-emerald-700" : sample.status === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}>{sample.status}</Badge></td><td className="py-3 font-mono text-xs text-slate-500">{sample.rawId}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <button onClick={() => setShowAll((current) => !current)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-blue-600 shadow-sm transition hover:border-blue-200 hover:bg-blue-50" aria-expanded={showAll}>{showAll ? "Thu gọn" : hasHiddenSamples ? `Xem tất cả ${samples.length} mẫu` : "Đã hiển thị tất cả"}</button>
          </div>
        </>}
      </CardContent>
    </Card>
  );
}
