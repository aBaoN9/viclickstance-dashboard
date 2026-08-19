"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ImageQuality = { valid: number; total: number; percent: number };

export function CircularProgressCard({ imageQuality }: { imageQuality: ImageQuality }) {
  const data = imageQuality.total ? [{ name: "Đạt", value: imageQuality.percent, color: "#43c477" }, { name: "Còn lại", value: Math.max(0, 100 - imageQuality.percent), color: "#edf1f5" }] : [];

  return (
    <Card className="dashboard-chart-card min-h-0">
      <CardHeader><CardTitle>Chất lượng ảnh thumbnail</CardTitle></CardHeader>
      <CardContent className="grid place-items-center text-center">
        {!imageQuality.total ? <div className="grid min-h-[10rem] place-items-center rounded-2xl bg-slate-50 p-5"><div><strong className="text-sm text-slate-700">Chưa có ảnh raw</strong><p className="mt-1 text-xs text-slate-500">Biểu đồ đang trống.</p></div></div> : <>
          <div className="relative aspect-square w-full max-w-[7.4rem]">
            <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data} dataKey="value" innerRadius="76%" outerRadius="96%" startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>{data.map(item => <Cell key={item.name} fill={item.color} />)}</Pie></PieChart></ResponsiveContainer>
            <div className="absolute inset-0 grid place-items-center text-[clamp(1.15rem,1.8vw,1.45rem)] font-extrabold text-slate-950">{imageQuality.percent}%</div>
          </div>
          <strong className="mt-2 text-sm text-slate-900">Mẫu có ảnh hợp lệ</strong>
          <p className="mt-1 text-xs text-slate-600">{imageQuality.valid.toLocaleString("vi-VN")} / {imageQuality.total.toLocaleString("vi-VN")} ảnh</p>
          <p className="mt-2 text-[0.68rem] text-slate-400">Mục tiêu tối thiểu 85%</p>
        </>}
      </CardContent>
    </Card>
  );
}
