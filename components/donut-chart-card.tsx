"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function DonutChartCard({ title, data, centerValue, centerLabel, compact = false }: { title: string; data: { name: string; value: number; color: string; percent?: string }[]; centerValue: string; centerLabel: string; compact?: boolean }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  return (
    <Card className="dashboard-chart-card min-h-0">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      {!total ? <CardContent><div className="grid min-h-[10rem] place-items-center rounded-2xl bg-slate-50 p-5 text-center"><div><strong className="text-sm text-slate-700">Chưa có dữ liệu</strong><p className="mt-1 text-xs text-slate-500">Biểu đồ đang trống.</p></div></div></CardContent> :
      <CardContent className={cn("grid items-center gap-3 max-[640px]:grid-cols-1", compact ? "grid-cols-[minmax(6rem,.75fr)_minmax(0,1fr)]" : "grid-cols-[minmax(7rem,.82fr)_minmax(0,1fr)]")}>
        <div className={cn("relative mx-auto aspect-square w-full shrink-0", compact ? "max-w-[7.3rem]" : "max-w-[8.2rem]")}>
          <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} innerRadius="58%" outerRadius="82%" paddingAngle={1} dataKey="value" stroke="none" isAnimationActive={false}>
              {data.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
            </Pie>
            <Tooltip formatter={(value) => [`${Number(value ?? 0).toLocaleString("vi-VN")} mẫu`, "Số mẫu"]} />
          </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div><strong className="block text-[clamp(1rem,1.5vw,1.25rem)] font-extrabold text-slate-950">{centerValue}</strong><span className="text-[0.68rem] text-slate-500">{centerLabel}</span></div>
          </div>
        </div>
        <div className="grid gap-1.5 text-[0.78rem] leading-snug">
          {data.map((item) => <div key={item.name} className="grid grid-cols-[0.75rem_minmax(0,1fr)_auto] items-start gap-2"><span className="mt-1.5 h-3 w-3 rounded" style={{ backgroundColor: item.color }} /><span className="min-w-0 truncate font-medium text-slate-700">{item.name}</span><span className="shrink-0 text-right text-slate-600">{item.value.toLocaleString("vi-VN")} {item.percent ? `(${item.percent})` : compact ? "" : ""}</span></div>)}
          {!compact && total ? <p className="pt-1 text-xs text-slate-400">{"Tổng: "}{total.toLocaleString("vi-VN")}{" mẫu"}</p> : null}
        </div>
      </CardContent>}
    </Card>
  );
}
