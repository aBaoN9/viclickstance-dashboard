import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("h-10 rounded-lg border border-input bg-white px-3 text-sm shadow-sm outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-ring/30", className)} {...props} />;
}
