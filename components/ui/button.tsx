import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" | "secondary"; size?: "default" | "sm" };

export function Button({ className, variant = "default", size = "default", ...props }: ButtonProps) {
  return <button className={cn("inline-flex items-center justify-center rounded-full px-5 py-2 text-sm font-extrabold transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", size === "sm" ? "min-h-9 px-3" : "min-h-11", variant === "default" && "bg-primary text-primary-foreground shadow-[0_14px_30px_rgba(229,9,20,.22)] hover:bg-primary/92", variant === "outline" && "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50", variant === "secondary" && "bg-slate-100 text-slate-800 hover:bg-slate-200", className)} {...props} />;
}
