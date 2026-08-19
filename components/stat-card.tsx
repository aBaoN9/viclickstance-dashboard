import { BadgeCheck, ClipboardCheck, Database, PieChart } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const icons = { database: Database, clipboard: ClipboardCheck, badge: BadgeCheck, pie: PieChart } as const;
const tones = {
  cyan: "from-sky-500 to-cyan-400",
  blue: "from-sky-500 to-blue-400",
  green: "from-emerald-500 to-teal-400",
  emerald: "from-emerald-500 to-teal-400",
  violet: "from-violet-500 to-fuchsia-400",
  amber: "from-amber-500 to-orange-400"
};

type StatCardData = {
  title: string;
  value: string;
  note: string;
  percent?: string;
  tone: keyof typeof tones;
  icon?: keyof typeof icons;
};

export function StatCard({ stat }: { stat: StatCardData }) {
  const Icon = icons[stat.icon ?? "database"];
  return (
    <Card className="stat-card group relative grid min-h-[8.4rem] grid-cols-[3.25rem_minmax(0,1fr)] gap-4 overflow-hidden p-5 hover:-translate-y-1">
      <div className="absolute -right-8 -top-10 h-28 w-28 rounded-full bg-rose-50 transition group-hover:scale-110" />
      <div className={cn("relative z-10 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-[0_12px_28px_rgba(229,9,20,.16)]", tones[stat.tone])}><Icon className="h-6 w-6" /></div>
      <div className="relative z-10 min-w-0">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <p className="min-w-0 flex-1 overflow-hidden break-words text-[clamp(0.78rem,2.6vw,0.9rem)] font-bold leading-snug text-slate-600">{stat.title}</p>
          {stat.percent ? <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.68rem] font-black leading-none text-emerald-500">{stat.percent}</span> : null}
        </div>
        <strong className="mt-2 block max-w-full overflow-hidden break-all text-[clamp(1.38rem,5.2vw,1.95rem)] font-black leading-none tracking-[-0.06em] text-slate-950">{stat.value}</strong>
        <p className="mt-4 text-xs font-medium leading-snug text-slate-500">{stat.note}</p>
      </div>
    </Card>
  );
}
