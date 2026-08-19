import { Archive, BookOpenCheck, Check, ClipboardCheck, Database, FileCheck2, GitCompareArrows, PenLine } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const icons = [BookOpenCheck, Database, ClipboardCheck, PenLine, Check, GitCompareArrows, FileCheck2, Archive];
const color = { done: "bg-success text-white border-success", active: "bg-blue-500 text-white border-blue-500", warning: "bg-warning text-white border-warning", todo: "bg-white text-slate-400 border-slate-300" };
const text = { done: "text-success", active: "text-blue-500", warning: "text-warning", todo: "text-slate-500" };
type PipelineStage = { name: string; value: number; status: "done" | "active" | "warning" | "todo" };

export function ProjectPipeline({ pipeline }: { pipeline: PipelineStage[] }) {
  return (
    <Card className="dashboard-pipeline-card min-h-0">
      <CardHeader><CardTitle>Tiến độ theo giai đoạn</CardTitle></CardHeader>
      <CardContent>
        <div className="grid grid-cols-[repeat(8,minmax(0,1fr))] items-start gap-0 overflow-x-auto pb-1">
          {pipeline.map((stage, index) => {
            const Icon = icons[index];
            return <div key={stage.name} className="grid min-w-[4.8rem] justify-items-stretch gap-2 text-center">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center">
                <span className={cn("h-0.5", index === 0 ? "bg-transparent" : stage.status === "todo" ? "bg-slate-200" : stage.status === "warning" ? "bg-warning/55" : "bg-success/70")} />
                <div className={cn("grid h-8 w-8 place-items-center rounded-full border-2", color[stage.status])}><Icon className="h-4 w-4" /></div>
                <span className={cn("h-0.5", index === pipeline.length - 1 ? "bg-transparent" : stage.status === "todo" ? "bg-slate-200" : stage.status === "warning" ? "bg-warning/55" : "bg-success/70")} />
              </div>
              <p className="two-line text-[0.68rem] font-semibold leading-4 text-slate-800">{stage.name}</p>
              <p className={cn("text-xs font-bold", text[stage.status])}>{stage.value}%</p>
            </div>;
          })}
        </div>
      </CardContent>
    </Card>
  );
}
