import { Card } from "@/components/ui/card";
import { notifications } from "@/lib/dashboard-data";

const dots = ["bg-slate-500", "bg-green-500", "bg-amber-500", "bg-sky-500"];
export function NotificationCard() {
  return <Card className="p-5"><div className="flex items-center justify-between"><h3 className="text-base font-bold text-slate-900">Thông báo mới</h3><a className="text-xs font-semibold text-blue-600">Xem tất cả</a></div><div className="mt-4 grid gap-4">{notifications.map(([title, time], i) => <div key={title} className="grid grid-cols-[0.5rem_minmax(0,1fr)_auto] items-start gap-3 text-xs"><span className={`mt-1.5 h-2 w-2 rounded-full ${dots[i]}`} /><span className="font-medium text-slate-700">{title}</span><span className="text-slate-400">{time}</span></div>)}</div></Card>;
}
