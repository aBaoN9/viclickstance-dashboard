import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { personalProgress } from "@/lib/dashboard-data";

export function PersonalProgressCard() {
  return <Card className="p-5"><h3 className="text-base font-bold text-slate-900">Tiến độ cá nhân (tuần này)</h3><div className="mt-5 grid gap-5">{personalProgress.map(item => <div key={item.label}><div className="mb-2 flex items-center justify-between text-sm"><span className="font-semibold text-primary">{item.label}</span><b>{item.text}</b></div><Progress value={item.value} indicatorClassName={item.color} /></div>)}</div></Card>;
}
