import { Card } from "@/components/ui/card";
import { rightPanelTasks } from "@/lib/dashboard-data";
import { AlertCircle, CalendarCheck, FileText, GitCompareArrows } from "lucide-react";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { violet: "bg-violet-50 text-violet-600", amber: "bg-amber-50 text-amber-600", red: "bg-red-50 text-red-500", blue: "bg-blue-50 text-blue-600" };
const icons = [GitCompareArrows, CalendarCheck, AlertCircle, FileText];

export function TaskSummaryCard() {
  return <Card className="p-5"><div className="flex items-center justify-between"><h3 className="text-base font-bold text-slate-900">Nhiệm vụ của tôi</h3><a className="text-xs font-semibold text-blue-600">Xem tất cả</a></div><div className="mt-4 grid gap-3">{rightPanelTasks.map((task, i) => { const Icon = icons[i]; return <div key={task.title} className={cn("flex items-center justify-between rounded-lg px-3 py-3 text-sm font-semibold", tone[task.tone])}><span className="flex items-center gap-2"><Icon className="h-4 w-4" />{task.title}</span><b className="text-slate-900">{task.count}</b></div>; })}</div></Card>;
}
