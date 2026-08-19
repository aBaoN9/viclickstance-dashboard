"use client";

import { Maximize2, Palette, Search, Sparkles } from "lucide-react";
import { PROJECT_TITLE } from "@/lib/dashboard-data";
import { appRoleLabels, type AuthProfile } from "@/lib/auth-roles";

type DashboardHeaderProps = {
  activeTitle?: string;
  activeDescription?: string;
  sectionMode?: boolean;
  themeMode?: "rose" | "tech";
  profile?: AuthProfile | null;
  onOpenSearch?: () => void;
  onOpenUserPanel?: () => void;
  onToggleTheme?: () => void;
  onToggleFullscreen?: () => void;
};

function profileDisplayName(profile?: AuthProfile | null) {
  if (!profile?.full_name) return "thành viên";
  const codeMatch = profile.full_name.match(/^[A-Z]\d{2}/)?.[0];
  return codeMatch ?? profile.full_name;
}

export function DashboardHeader({ activeTitle = "Dashboard", activeDescription = "Tổng quan tiến độ dataset", sectionMode = false, themeMode = "rose", profile, onOpenSearch, onOpenUserPanel, onToggleTheme, onToggleFullscreen }: DashboardHeaderProps) {
  const greetingName = profileDisplayName(profile);
  const roleLabel = profile?.role ? appRoleLabels[profile.role] : "Tài khoản";

  return (
    <header className="flex flex-col gap-4 rounded-[1.75rem] border border-white/70 bg-white/55 p-4 shadow-[0_14px_45px_rgba(71,22,30,.07)] backdrop-blur-xl lg:flex-row lg:items-center lg:justify-between lg:px-5">
      <div className="min-w-0">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-rose-50 px-3 py-1 text-xs font-extrabold text-primary ring-1 ring-rose-100">
          <Sparkles className="h-3.5 w-3.5" /> ViClickStance Workspace
        </div>
        <h1 className="text-[clamp(1.65rem,3.2vw,2.65rem)] font-black leading-none tracking-[-0.075em] text-slate-950">{sectionMode ? activeTitle : `Xin chào, ${greetingName}!`}</h1>
        <p className="mt-2 max-w-[58rem] text-[0.94rem] leading-6 text-slate-600">{sectionMode ? activeDescription : `${roleLabel} · ${activeTitle} · ${activeDescription}`}</p>
        {!sectionMode ? <p className="mt-1 max-w-[58rem] text-[0.82rem] font-medium leading-5 text-slate-500">Dự án {PROJECT_TITLE}</p> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row lg:min-w-[min(32rem,42vw)] lg:items-center">
        <button data-action="open-search" onClick={onOpenSearch} className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-white/80 bg-white/82 px-4 text-left text-sm shadow-[0_12px_32px_rgba(71,22,30,.08)] transition hover:-translate-y-0.5 hover:border-rose-200 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Mở tìm kiếm">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1 truncate font-semibold text-slate-400">Tìm tab, batch, mẫu...</span>
          <kbd className="shrink-0 rounded-full bg-rose-50 px-2 py-1 text-[0.65rem] font-black leading-none text-primary">Ctrl K</kbd>
        </button>
        <div className="flex items-center gap-3">
          <button data-action="toggle-theme" onClick={onToggleTheme} className="inline-flex h-12 items-center gap-2 rounded-full border border-white/80 bg-white/80 px-4 text-xs font-black text-slate-600 shadow-[0_12px_32px_rgba(71,22,30,.08)] transition hover:-translate-y-0.5 hover:text-primary" aria-label="Đổi màu giao diện"><Palette className="h-4 w-4" />Đỏ/Xanh</button>
          <button data-action="toggle-fullscreen" onClick={onToggleFullscreen} className="grid h-12 w-12 place-items-center rounded-full border border-white/80 bg-white/80 text-slate-600 shadow-[0_12px_32px_rgba(71,22,30,.08)] transition hover:-translate-y-0.5 hover:text-primary" aria-label="Phóng to toàn màn hình"><Maximize2 className="h-5 w-5" /></button>
        </div>
      </div>
    </header>
  );
}
