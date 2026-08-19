"use client";

import { useState } from "react";
import { Database, LogOut, Menu, X } from "lucide-react";
import { appRoleLabels, type AuthProfile } from "@/lib/auth-roles";
import { cn } from "@/lib/utils";
import { workspaceTabs, type WorkspaceSection, type WorkspaceTab } from "@/lib/workspace-tabs";

type SidebarAuthProfile = AuthProfile & { email?: string | null };

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = parts.length > 1 ? `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}` : name.slice(0, 2);
  return initials.toUpperCase();
}

export function AppSidebar({ activeSection, onSectionChange, onOpenUserPanel, onSignOut, profile, tabs = workspaceTabs }: { activeSection: WorkspaceSection; onSectionChange: (section: WorkspaceSection) => void; onOpenUserPanel?: () => void; onSignOut?: () => void; profile?: SidebarAuthProfile | null; tabs?: readonly WorkspaceTab[] }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const displayName = profile?.full_name ?? "Chưa đăng nhập";
  const roleLabel = profile?.role ? appRoleLabels[profile.role] : "Chưa có role";
  const initials = profile ? getInitials(profile.full_name) : "VC";

  const handleSectionChange = (section: WorkspaceSection) => {
    onSectionChange(section);
    setIsMenuOpen(false);
  };

  return (
    <>
      <aside className="premium-sidebar sidebar-mobile sidebar-rail sticky top-5 z-30 flex h-[calc(100vh-2.5rem)] min-h-0 flex-col overflow-visible rounded-[2rem] p-4 text-slate-700">
        <div className="mb-5 flex items-center gap-3 px-1 lg:justify-start">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[1.05rem] bg-gradient-to-br from-primary to-rose-400 text-white shadow-[0_16px_34px_rgba(229,9,20,.28)]"><Database className="h-5 w-5" /></div>
          <div className="sidebar-brand-text min-w-0">
            <strong className="block truncate text-xl font-black tracking-[-0.055em] text-slate-950">ViClickStance</strong>
            <p className="truncate text-xs font-semibold text-slate-500">Không gian làm việc</p>
          </div>
        </div>

        <button onClick={onOpenUserPanel} className="sidebar-profile mb-5 flex items-center gap-3 rounded-[1.6rem] border border-rose-100/80 bg-gradient-to-br from-white to-rose-50 p-3 text-left shadow-[0_14px_35px_rgba(71,22,30,.08)] transition hover:-translate-y-0.5" aria-label="Mở thông tin tài khoản">
          <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-slate-900 to-primary text-lg font-black text-white ring-2 ring-white">
            {initials}
            <span className="absolute bottom-1.5 right-1.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" />
          </span>
          <span className="min-w-0">
            <b className="block truncate text-sm font-black text-slate-950">{displayName}</b>
            <small className="block truncate text-xs font-semibold text-slate-500">{roleLabel}</small>
          </span>
        </button>

        <nav className="sidebar-icon-stack reference-scrollbar grid min-h-0 gap-1.5 overflow-y-auto pr-1">
          {tabs.map(({ id, icon: Icon, label }) => (
            <button key={id} title={label} data-section={id} onClick={() => handleSectionChange(id)} className={cn("group relative flex min-h-11 items-center gap-3 rounded-2xl px-3 text-left text-[0.92rem] font-bold text-slate-600 transition hover:-translate-y-0.5 hover:bg-rose-50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", activeSection === id && "bg-gradient-to-r from-rose-50 to-white text-primary shadow-[inset_3px_0_0_hsl(var(--primary)),0_12px_28px_rgba(229,9,20,.09)]")}>
              <Icon className="h-5 w-5 shrink-0" />
              <span className="sidebar-label min-w-0 truncate">{label}</span>
              <span className="sidebar-hover-label pointer-events-none absolute left-[calc(100%+.75rem)] top-1/2 z-50 hidden -translate-y-1/2 -translate-x-2 whitespace-nowrap rounded-xl bg-slate-950/95 px-3 py-2 text-xs font-bold text-white opacity-0 shadow-[0_18px_45px_rgba(15,23,42,.22)] ring-1 ring-white/10 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 xl:hidden">{label}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto grid gap-2 border-t border-rose-100 pt-3">
          <button onClick={() => setIsMenuOpen(true)} className="group relative flex min-h-11 items-center gap-3 rounded-2xl px-3 text-left text-slate-600 transition hover:bg-rose-50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Hiển thị menu">
            <Menu className="h-5 w-5 shrink-0" />
            <span className="sidebar-label min-w-0 truncate text-sm font-extrabold">Menu</span>
          </button>
          {onSignOut ? <button onClick={onSignOut} className="group relative flex min-h-11 items-center gap-3 rounded-2xl px-3 text-left text-slate-600 transition hover:bg-rose-50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><LogOut className="h-5 w-5 shrink-0" /><span className="sidebar-label min-w-0 truncate text-sm font-extrabold">Đăng xuất</span></button> : null}
          <div className="sidebar-note rounded-[1.35rem] border border-white/80 bg-white/70 p-3 text-xs leading-5 text-slate-500">
            <b className="block text-slate-950">Truy cập</b>
            Workspace được cá nhân hóa theo vai trò của bạn.
          </div>
        </div>
      </aside>

      <FullMenuFlyout open={isMenuOpen} activeSection={activeSection} onClose={() => setIsMenuOpen(false)} onSectionChange={handleSectionChange} tabs={tabs} />
    </>
  );
}

function FullMenuFlyout({ open, activeSection, onClose, onSectionChange, tabs }: { open: boolean; activeSection: WorkspaceSection; onClose: () => void; onSectionChange: (section: WorkspaceSection) => void; tabs: readonly WorkspaceTab[] }) {
  return (
    <div className={cn("fixed inset-0 z-50 transition lg:block", open ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!open}>
      <button aria-label="Đóng toàn bộ menu" onClick={onClose} className={cn("absolute inset-0 bg-slate-950/25 backdrop-blur-[2px] transition-opacity", open ? "opacity-100" : "opacity-0")} />
      <aside className={cn("absolute bottom-4 left-4 top-4 grid w-[min(86vw,22rem)] content-start overflow-hidden rounded-[2rem] border border-white/70 bg-white/88 p-4 text-slate-800 shadow-[0_24px_80px_rgba(71,22,30,.22)] backdrop-blur-xl transition-transform duration-300", open ? "translate-x-0" : "-translate-x-[calc(100%+2rem)]")}>
        <div className="flex items-center justify-between gap-3 border-b border-rose-100 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-rose-400 text-white shadow-[0_14px_30px_rgba(229,9,20,.24)]"><Database className="h-5 w-5" /></div>
            <div className="min-w-0">
              <strong className="block truncate text-lg font-black tracking-[-0.04em] text-slate-950">ViClickStance</strong>
              <p className="truncate text-xs font-semibold text-slate-500">Điều hướng workspace</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Đóng menu" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-primary transition hover:bg-rose-100"><X className="h-4 w-4" /></button>
        </div>
        <nav className="reference-scrollbar mt-4 grid max-h-[calc(100dvh-10rem)] gap-1.5 overflow-y-auto pr-1">
          {tabs.map(({ id, icon: Icon, label, description }) => (
            <button key={id} onClick={() => onSectionChange(id)} className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-rose-50 hover:text-primary", activeSection === id && "bg-rose-50 text-primary shadow-[inset_3px_0_0_hsl(var(--primary))]")}>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-primary shadow-sm"><Icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <b className="block truncate text-sm">{label}</b>
                <small className="two-line text-[0.7rem] leading-4 text-slate-500">{description}</small>
              </span>
            </button>
          ))}
        </nav>
      </aside>
    </div>
  );
}
