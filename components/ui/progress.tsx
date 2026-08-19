import { cn } from "@/lib/utils";

export function Progress({ value, className, indicatorClassName }: { value: number; className?: string; indicatorClassName?: string }) {
  return <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)}><div className={cn("h-full rounded-full bg-primary", indicatorClassName)} style={{ width: `${value}%` }} /></div>;
}
