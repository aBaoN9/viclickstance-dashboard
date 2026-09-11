"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Clock3, Loader2, LogIn, PanelRight, Search, ShieldCheck, UserRound, Wrench, X } from "lucide-react";
import { type Session } from "@supabase/supabase-js";
import { AppSidebar } from "@/components/app-sidebar";
import { DashboardHeader } from "@/components/dashboard-header";
import { WorkspaceFooter, WorkspacePanel } from "@/components/workspace-panels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { appRoleLabels, getAllowedWorkspaceSections, type AuthProfile } from "@/lib/auth-roles";
import { getProjectMember, projectMembers } from "@/lib/project-personnel";
import { supabase } from "@/lib/supabase";
import { defaultWorkspaceSection, workspaceTabs, type WorkspaceSection, type WorkspaceTab } from "@/lib/workspace-tabs";
import { cn } from "@/lib/utils";

type AuthUser = { id: string; email: string | null };
type AuthStatus = "booting" | "checking" | "ready";
type AuthProfilePayload = { user: AuthUser; profile: AuthProfile };
type MaintenanceState = { active: boolean; startedAt: string | null; endsAt: string | null; reason: string; startedBy: string | null };
type MaintenanceAction = "start" | "extend" | "stop";

const AUTH_TIMEOUT_MS = 8000;
const SESSION_CHECK_INTERVAL_MS = 20_000;
const MEMBER_MODE_STORAGE_KEY = "viclickstance_active_member_code";
const ACTIVE_SECTION_STORAGE_KEY = "viclickstance_active_workspace_section";
const SCROLL_STORAGE_KEY = "viclickstance_workspace_scroll";
const COLLECTION_ACTIVE_STATE_KEY = "viclickstance_collection_active_state";

function getCollectionActiveStateKey(memberCode: string | null | undefined) {
  return `${COLLECTION_ACTIVE_STATE_KEY}:${memberCode || "manager"}`;
}

function clearCollectionActiveStates() {
  if (typeof window === "undefined") return;
  Object.keys(window.localStorage)
    .filter((key) => key.startsWith(`${COLLECTION_ACTIVE_STATE_KEY}:`))
    .forEach((key) => window.localStorage.removeItem(key));
}

function getStoredMemberMode(): string {
  if (typeof window === "undefined") return "MANAGER";
  const savedCode = window.localStorage.getItem(MEMBER_MODE_STORAGE_KEY);
  if (savedCode === "MANAGER") return savedCode;
  if (savedCode && getProjectMember(savedCode)) return savedCode;
  return "MANAGER";
}

function getStoredWorkspaceSection(): WorkspaceSection {
  if (typeof window === "undefined") return defaultWorkspaceSection;
  const savedSection = window.localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY);
  if (workspaceTabs.some((tab) => tab.id === savedSection)) return savedSection as WorkspaceSection;
  return defaultWorkspaceSection;
}

function withTimeout<T>(promise: Promise<T>, message: string, timeoutMs = AUTH_TIMEOUT_MS) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

class AuthProfileError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = "") {
    super(message);
    this.name = "AuthProfileError";
    this.status = status;
    this.code = code;
  }
}

async function fetchAuthProfile(session: Session): Promise<AuthProfilePayload> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  try {
    const response = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
      signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) {
      throw new AuthProfileError(payload?.message || "Không đọc được profile/role.", response.status, String(payload?.code ?? ""));
    }
    return payload as AuthProfilePayload;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Kiểm tra phiên đăng nhập quá lâu. Hãy tải lại trang hoặc đăng nhập lại.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function registerActiveSession(session: Session) {
  const response = await fetch("/api/auth/session/register", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.success) {
    throw new AuthProfileError(payload?.message || "Không đăng ký được phiên đăng nhập.", response.status, String(payload?.code ?? ""));
  }
  return payload as { success: true; exempt: boolean; message: string };
}

async function fetchMaintenanceState(session: Session) {
  const response = await fetch("/api/system/maintenance", {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không đọc được trạng thái bảo trì.");
  return payload.maintenance as MaintenanceState;
}

export function WorkspaceShell() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(() => getStoredWorkspaceSection());
  const [isUserPanelOpen, setIsUserPanelOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [themeMode, setThemeMode] = useState<"rose" | "tech">("rose");
  const [hasThemeLoaded, setHasThemeLoaded] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("booting");
  const [authMessage, setAuthMessage] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [activeMemberCode, setActiveMemberCode] = useState(() => getStoredMemberMode());
  const [maintenance, setMaintenance] = useState<MaintenanceState | null>(null);
  const [maintenanceNow, setMaintenanceNow] = useState(() => Date.now());
  const [maintenancePending, setMaintenancePending] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const mainRef = useRef<HTMLElement | null>(null);
  const authRequestRef = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  const profileRef = useRef<AuthProfile | null>(null);
  const explicitSignInRef = useRef(false);
  const forcedSignOutMessageRef = useRef("");
  const activeMember = useMemo(() => getProjectMember(activeMemberCode), [activeMemberCode]);
  const signedInMember = useMemo(() => getProjectMember(authUser?.email?.split("@")[0]?.toUpperCase()), [authUser?.email]);
  const workspaceMember = profile?.role === "PROJECT_MANAGER" ? activeMember : signedInMember;
  const effectiveProfile = useMemo<AuthProfile | null>(() => {
    if (!profile) return null;
    if (!activeMember || profile.role !== "PROJECT_MANAGER") return profile;
    return { ...profile, full_name: `${activeMember.code} · ${activeMember.name}`, role: activeMember.appRole, team_name: activeMember.team };
  }, [activeMember, profile]);

  const allowedSections = useMemo(() => getAllowedWorkspaceSections(effectiveProfile?.role), [effectiveProfile?.role]);
  const visibleTabs = useMemo(() => workspaceTabs.filter((tab) => allowedSections.includes(tab.id)), [allowedSections]);
  const activeTab = useMemo(() => visibleTabs.find((tab) => tab.id === activeSection) ?? visibleTabs[0] ?? workspaceTabs[0], [activeSection, visibleTabs]);
  const isFitSection = activeSection === "dashboard";
  const maintenanceEndsAtMs = maintenance?.endsAt ? Date.parse(maintenance.endsAt) : Number.NaN;
  const maintenanceActive = Boolean(maintenance?.active && Number.isFinite(maintenanceEndsAtMs) && maintenanceEndsAtMs > maintenanceNow);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    if (!session || !profile) {
      setMaintenance(null);
      return;
    }
    let isMounted = true;
    const refreshMaintenance = async () => {
      try {
        const state = await fetchMaintenanceState(session);
        if (isMounted) {
          setMaintenance(state);
          setMaintenanceNow(Date.now());
        }
      } catch (error) {
        if (isMounted && profile.role === "PROJECT_MANAGER") {
          setMaintenanceMessage(error instanceof Error ? error.message : "Không đọc được trạng thái bảo trì.");
        }
      }
    };
    void refreshMaintenance();
    const interval = window.setInterval(() => void refreshMaintenance(), 5_000);
    return () => {
      isMounted = false;
      window.clearInterval(interval);
    };
  }, [profile, session]);

  useEffect(() => {
    if (!maintenanceActive) return;
    const interval = window.setInterval(() => setMaintenanceNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [maintenanceActive]);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("viclickstance_theme_mode");
    const nextTheme = savedTheme === "tech" || savedTheme === "rose" ? savedTheme : "rose";
    setThemeMode(nextTheme);
    document.documentElement.dataset.theme = nextTheme === "tech" ? "tech" : "rose";
    setHasThemeLoaded(true);
  }, []);

  useEffect(() => {
    if (!hasThemeLoaded) return;
    document.documentElement.dataset.theme = themeMode === "tech" ? "tech" : "rose";
    window.localStorage.setItem("viclickstance_theme_mode", themeMode);
  }, [hasThemeLoaded, themeMode]);

  useEffect(() => {
    window.localStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, activeSection);
  }, [activeSection]);

  useEffect(() => {
    if (profile?.role !== "PROJECT_MANAGER") return;
    window.localStorage.setItem(MEMBER_MODE_STORAGE_KEY, activeMemberCode);
  }, [activeMemberCode, profile?.role]);

  const clearAuthState = (message = "") => {
    setSession(null);
    setAuthUser(null);
    setProfile(null);
    setActiveMemberCode("MANAGER");
    setAuthMessage(message);
    setAuthStatus("ready");
  };

  const signOutReplacedSession = async (message: string) => {
    forcedSignOutMessageRef.current = message;
    authRequestRef.current += 1;
    clearCollectionActiveStates();
    await supabase?.auth.signOut({ scope: "local" });
    clearAuthState(message);
  };

  const readProfileWithRefresh = async (nextSession: Session) => {
    try {
      return { session: nextSession, payload: await fetchAuthProfile(nextSession) };
    } catch (error) {
      if (!(error instanceof AuthProfileError) || error.status !== 401 || !supabase) throw error;
      const { data, error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError || !data.session) throw error;
      return { session: data.session, payload: await fetchAuthProfile(data.session) };
    }
  };

  const applySession = async (nextSession: Session | null, requestId = ++authRequestRef.current) => {
    const isCurrentRequest = () => requestId === authRequestRef.current;
    if (!isCurrentRequest()) return;
    const hasLoadedProfile = Boolean(sessionRef.current && profileRef.current);
    setSession(nextSession);
    setAuthStatus(hasLoadedProfile ? "checking" : "booting");
    setAuthMessage("");
    if (!nextSession) {
      if (!isCurrentRequest()) return;
      clearAuthState(forcedSignOutMessageRef.current);
      return;
    }
    try {
      const result = await readProfileWithRefresh(nextSession);
      if (!isCurrentRequest()) return;
      setSession(result.session);
      setAuthUser(result.payload.user);
      setProfile(result.payload.profile);
      setActiveMemberCode(result.payload.profile.role === "PROJECT_MANAGER" ? getStoredMemberMode() : "MANAGER");
      setAuthStatus("ready");
    } catch (error) {
      if (!isCurrentRequest()) return;
      const message = error instanceof Error ? error.message : "Không đọc được role của tài khoản.";
      if (error instanceof AuthProfileError && error.code === "SESSION_REPLACED") {
        await signOutReplacedSession(message);
        return;
      }
      if (hasLoadedProfile && (!(error instanceof AuthProfileError) || error.status === 0 || error.status >= 500)) {
        setSession(sessionRef.current);
        setAuthMessage("");
        setAuthStatus("ready");
        return;
      }
      forcedSignOutMessageRef.current = message;
      clearAuthState(message);
      await supabase?.auth.signOut({ scope: "local" });
    }
  };

  useEffect(() => {
    if (!supabase) {
      setAuthStatus("ready");
      setAuthMessage("Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_ANON_KEY trong .env.local.");
      return;
    }

    let isMounted = true;
    const syncSession = async (nextSession: Session | null) => {
      if (!isMounted) return;
      const requestId = ++authRequestRef.current;
      await applySession(nextSession, requestId);
    };

    void withTimeout(supabase.auth.getSession(), "Không lấy được phiên đăng nhập. Hãy tải lại trang hoặc đăng nhập lại.").then(
      ({ data }) => syncSession(data.session),
      (error) => {
        if (!isMounted) return;
        setSession(null);
        setAuthUser(null);
        setProfile(null);
        setActiveMemberCode("MANAGER");
        setAuthMessage(error instanceof Error ? error.message : "Không lấy được phiên đăng nhập.");
        setAuthStatus("ready");
      }
    );
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "SIGNED_IN" && explicitSignInRef.current) return;
      void syncSession(nextSession);
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session || !profile) return;
    let isChecking = false;
    const checkActiveSession = async () => {
      if (isChecking || !sessionRef.current || !profileRef.current) return;
      isChecking = true;
      try {
        const result = await readProfileWithRefresh(sessionRef.current);
        setSession(result.session);
        setAuthUser(result.payload.user);
        setProfile(result.payload.profile);
      } catch (error) {
        if (error instanceof AuthProfileError && error.code === "SESSION_REPLACED") {
          await signOutReplacedSession(error.message);
        } else if (error instanceof AuthProfileError && error.status === 401) {
          await signOutReplacedSession("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        }
      } finally {
        isChecking = false;
      }
    };
    const interval = window.setInterval(() => void checkActiveSession(), SESSION_CHECK_INTERVAL_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkActiveSession();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [profile?.id, session?.access_token]);

  useEffect(() => {
    if (!effectiveProfile || allowedSections.includes(activeSection)) return;
    setActiveSection(allowedSections[0] ?? "dashboard");
  }, [activeSection, allowedSections, effectiveProfile]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsSearchOpen(true);
      }
      if (event.key === "Escape") {
        setIsSearchOpen(false);
        setIsUserPanelOpen(false);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const handleToggleTheme = () => setThemeMode((current) => current === "tech" ? "rose" : "tech");

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      window.alert("Trình duyệt đang chặn chế độ toàn màn hình. Hãy thử lại sau khi click vào trang.");
    }
  };

  const handleMemberModeChange = (code: string) => {
    clearCollectionActiveStates();
    window.localStorage.setItem(MEMBER_MODE_STORAGE_KEY, code);
    setActiveMemberCode(code);
    const member = getProjectMember(code);
    setActiveSection(member ? member.defaultSection : "personnel");
  };

  const handleSectionChange = (section: WorkspaceSection) => {
    if (!allowedSections.includes(section)) return;
    if (section === "collection") {
      window.localStorage.removeItem(getCollectionActiveStateKey(workspaceMember?.code ?? effectiveProfile?.id));
      window.dispatchEvent(new CustomEvent("viclickstance:collection-section-open"));
    }
    setActiveSection(section);
    setIsSearchOpen(false);
    setSearchQuery("");
  };

  const handleSignIn = async (email: string, password: string) => {
    if (!supabase) return setAuthMessage("Supabase client chưa được cấu hình.");
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPassword = password.trim();
    if (!normalizedEmail || !normalizedPassword) {
      setAuthMessage("Vui lòng nhập email và mật khẩu.");
      return;
    }
    setAuthStatus("booting");
    setAuthMessage("Đang đăng nhập...");
    forcedSignOutMessageRef.current = "";
    explicitSignInRef.current = true;
    setSession(null);
    setProfile(null);
    try {
      const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({ email: normalizedEmail, password: normalizedPassword }),
        "Đăng nhập quá lâu. Hãy kiểm tra mạng hoặc tải lại trang."
      );
      if (error) {
        setAuthMessage(error.message);
        setAuthStatus("ready");
        return;
      }
      if (!data.session) throw new Error("Không nhận được phiên đăng nhập từ Supabase.");
      await registerActiveSession(data.session);
      const requestId = ++authRequestRef.current;
      await applySession(data.session, requestId);
    } catch (error) {
      await supabase.auth.signOut({ scope: "local" });
      clearAuthState(error instanceof Error ? error.message : "Không đăng nhập được.");
    } finally {
      explicitSignInRef.current = false;
    }
  };

  const handleSignOut = async () => {
    authRequestRef.current += 1;
    forcedSignOutMessageRef.current = "";
    clearCollectionActiveStates();
    await supabase?.auth.signOut();
    setSession(null);
    setAuthUser(null);
    setProfile(null);
    setActiveMemberCode("MANAGER");
    window.localStorage.removeItem(MEMBER_MODE_STORAGE_KEY);
    setIsUserPanelOpen(false);
    setAuthMessage("");
  };

  const handleMaintenanceAction = async (action: MaintenanceAction) => {
    if (!session || profile?.role !== "PROJECT_MANAGER" || maintenancePending) return;
    const prompt = action === "start"
      ? "Bật chế độ bảo trì trong 30 phút? Nhân sự sẽ chỉ xem dữ liệu và không thể lưu hoặc nộp."
      : action === "extend"
        ? "Gia hạn bảo trì thêm 30 phút?"
        : "Tắt bảo trì ngay để nhân sự tiếp tục làm việc?";
    if (!window.confirm(prompt)) return;
    setMaintenancePending(true);
    setMaintenanceMessage(action === "stop" ? "Đang tắt bảo trì..." : "Đang cập nhật thời gian bảo trì...");
    try {
      const response = await fetch("/api/system/maintenance", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify(action === "stop" ? { action } : { action, durationMinutes: 30, ...(action === "start" ? { reason: "Bảo trì và đồng bộ dữ liệu Drive/Supabase." } : {}) })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không cập nhật được trạng thái bảo trì.");
      setMaintenance(payload.maintenance as MaintenanceState);
      setMaintenanceNow(Date.now());
      setMaintenanceMessage(payload.message || "Đã cập nhật trạng thái bảo trì.");
    } catch (error) {
      setMaintenanceMessage(error instanceof Error ? error.message : "Không cập nhật được trạng thái bảo trì.");
    } finally {
      setMaintenancePending(false);
    }
  };

  if (authStatus === "booting" && session && !profile) return <AuthLoadingScreen />;
  if (!session || !profile || !effectiveProfile) return <AuthScreen message={authMessage} sessionEmail={authUser?.email} isLoading={authStatus === "booting"} onSignIn={handleSignIn} onSignOut={session ? handleSignOut : undefined} />;

  return (
    <div className={cn(
      "dashboard-shell",
      profile.role === "PROJECT_MANAGER" && activeSection === "quality-control" && "pm-quality-wide-shell",
      profile.role === "ANNOTATION_MEMBER" && activeSection === "annotation" && "annotation-member-compact-shell"
    )}>
      <AppSidebar activeSection={activeSection} onSectionChange={handleSectionChange} onOpenUserPanel={() => setIsUserPanelOpen(true)} onSignOut={handleSignOut} profile={{ ...effectiveProfile, email: authUser?.email }} tabs={visibleTabs} />
      <main ref={mainRef} className={cn("dashboard-main reference-scrollbar grid min-w-0 content-start gap-5", isFitSection && "fit-main", activeSection === "dashboard" && "dashboard-fit-main")}>
        <DashboardHeader
          activeTitle={activeTab.label}
          activeDescription={activeTab.description}
          sectionMode={activeSection !== "dashboard"}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenUserPanel={() => setIsUserPanelOpen(true)}
          themeMode={themeMode}
          profile={effectiveProfile}
          onToggleTheme={handleToggleTheme}
          onToggleFullscreen={handleToggleFullscreen}
        />
        {profile.role === "PROJECT_MANAGER" ? <MaintenanceControl state={maintenance} active={maintenanceActive} now={maintenanceNow} pending={maintenancePending} message={maintenanceMessage} onAction={handleMaintenanceAction} /> : null}
        <WorkspacePanel activeSection={activeSection} accessToken={session.access_token} profile={effectiveProfile} activeMember={workspaceMember} />
        <WorkspaceFooter />
      </main>


      <button data-action="open-user-panel" aria-label="Mở bảng thông tin" onClick={() => setIsUserPanelOpen(true)} className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-[0_18px_45px_rgba(15,42,89,.28)] transition hover:-translate-y-0.5 hover:bg-primary/95 lg:h-16 lg:w-16">
        <UserRound className="h-6 w-6" />
      </button>

      <UserFlyoutPanel profile={profile} effectiveProfile={effectiveProfile} email={authUser?.email} open={isUserPanelOpen} onClose={() => setIsUserPanelOpen(false)} onSignOut={handleSignOut} activeMemberCode={activeMemberCode} onMemberModeChange={handleMemberModeChange} />
      <SearchFlyout open={isSearchOpen} query={searchQuery} onQueryChange={setSearchQuery} onClose={() => setIsSearchOpen(false)} onSelect={handleSectionChange} activeSection={activeSection} tabs={visibleTabs} />
      {profile.role !== "PROJECT_MANAGER" && maintenanceActive && maintenance ? <MaintenanceOverlay state={maintenance} now={maintenanceNow} onSignOut={handleSignOut} /> : null}
    </div>
  );
}

function maintenanceCountdown(endsAt: string | null, now: number) {
  const remainingSeconds = Math.max(0, Math.ceil(((endsAt ? Date.parse(endsAt) : now) - now) / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function MaintenanceControl({ state, active, now, pending, message, onAction }: { state: MaintenanceState | null; active: boolean; now: number; pending: boolean; message: string; onAction: (action: MaintenanceAction) => void }) {
  return <section className={cn("rounded-3xl border p-4 shadow-sm", active ? "border-amber-200 bg-amber-50" : "border-sky-100 bg-sky-50/70")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", active ? "bg-amber-500 text-white" : "bg-white text-sky-700")}><Wrench className="h-5 w-5" /></span>
        <div className="min-w-0">
          <p className={cn("text-sm font-black", active ? "text-amber-950" : "text-sky-950")}>{active ? "Hệ thống đang bảo trì" : "Chế độ bảo trì an toàn"}</p>
          <p className={cn("mt-1 text-xs font-semibold", active ? "text-amber-800" : "text-sky-700")}>{active ? `${state?.reason || "Đang đồng bộ dữ liệu."} Còn ${maintenanceCountdown(state?.endsAt ?? null, now)}.` : "Bật 30 phút trước khi sửa Drive/Supabase; nhân sự vẫn xem được nhưng không thể ghi dữ liệu."}</p>
          {message ? <p className="mt-1 text-xs font-bold text-slate-600">{message}</p> : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {active ? <Button disabled={pending} onClick={() => onAction("extend")} className="bg-white text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">Gia hạn 30 phút</Button> : null}
        <Button disabled={pending} onClick={() => onAction(active ? "stop" : "start")} className={active ? "bg-amber-600 hover:bg-amber-700" : "bg-sky-700 hover:bg-sky-800"}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{active ? "Tắt bảo trì" : "Bật bảo trì 30 phút"}</Button>
      </div>
    </div>
  </section>;
}

function MaintenanceOverlay({ state, now, onSignOut }: { state: MaintenanceState; now: number; onSignOut: () => void }) {
  return <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/75 p-5 backdrop-blur-md">
    <Card className="w-full max-w-xl border-amber-200 bg-white shadow-[0_30px_100px_rgba(15,23,42,.4)]">
      <CardContent className="grid gap-5 p-6 text-center sm:p-8">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-amber-100 text-amber-700"><Wrench className="h-8 w-8" /></span>
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-600">Chế độ chỉ đọc</p>
          <h1 className="mt-2 text-2xl font-black text-slate-950">Hệ thống đang bảo trì</h1>
          <p className="mt-3 text-sm font-semibold leading-6 text-slate-600">{state.reason || "Đang đồng bộ dữ liệu Drive và Supabase."} Bạn chưa bị mất dữ liệu đang nhập; vui lòng giữ trang này và chờ hệ thống mở lại.</p>
        </div>
        <div className="rounded-3xl bg-slate-950 px-5 py-6 text-white">
          <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300"><Clock3 className="h-4 w-4" /> Thời gian dự kiến còn lại</div>
          <p className="mt-2 text-4xl font-black tabular-nums">{maintenanceCountdown(state.endsAt, now)}</p>
        </div>
        <p className="text-xs font-semibold text-slate-500">Trang tự kiểm tra lại mỗi 5 giây. Khi bảo trì kết thúc, màn hình này sẽ tự đóng.</p>
        <Button onClick={onSignOut} className="mx-auto bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Đăng xuất</Button>
      </CardContent>
    </Card>
  </div>;
}

function AuthLoadingScreen() {
  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(circle_at_top_left,rgba(229,9,20,.16),transparent_34%),linear-gradient(135deg,#fff7f8,#eef6ff)] p-6">
      <Card className="w-full max-w-md border-white/80 bg-white/88 shadow-[0_24px_80px_rgba(71,22,30,.16)] backdrop-blur-xl">
        <CardContent className="grid gap-4 p-6 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
          <h1 className="text-xl font-black text-slate-950">Đang kiểm tra phiên đăng nhập</h1>
          <p className="text-sm text-slate-500">Vui lòng chờ trong giây lát.</p>
        </CardContent>
      </Card>
    </main>
  );
}

function AuthScreen({ message, sessionEmail, isLoading, onSignIn, onSignOut }: { message: string; sessionEmail?: string | null; isLoading: boolean; onSignIn: (email: string, password: string) => void; onSignOut?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSignIn(email.trim(), password);
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(circle_at_top_left,rgba(229,9,20,.16),transparent_34%),radial-gradient(circle_at_bottom_right,rgba(59,130,246,.14),transparent_30%),linear-gradient(135deg,#fff7f8,#eef6ff)] p-6">
      <Card className="w-full max-w-[64rem] overflow-hidden border-white/80 bg-white/88 shadow-[0_30px_90px_rgba(71,22,30,.18)] backdrop-blur-xl">
        <CardContent className="grid gap-0 p-0 lg:grid-cols-[1fr_0.85fr]">
          <section className="grid content-between gap-8 bg-[radial-gradient(circle_at_top_left,rgba(229,9,20,.18),transparent_38%),linear-gradient(135deg,#ffffff,#fff1f3)] p-8">
            <div>
              <Badge className="mb-4 bg-primary/10 text-primary">ViClickStance</Badge>
              <h1 className="max-w-xl text-[clamp(2rem,5vw,4.2rem)] font-black leading-[0.92] tracking-[-0.07em] text-slate-950">Đăng nhập</h1>
              <p className="mt-5 max-w-xl text-sm leading-6 text-slate-600">Truy cập workspace ViClickStance bằng tài khoản được cấp.</p>
            </div>
            <div className="grid gap-3 text-sm font-semibold text-slate-600 sm:grid-cols-3">
              {["Tài khoản", "Vai trò", "Bảo mật"].map((item) => <div key={item} className="rounded-2xl border border-white/80 bg-white/75 p-4 shadow-sm"><ShieldCheck className="mb-3 h-5 w-5 text-primary" />{item}</div>)}
            </div>
          </section>
          <form onSubmit={handleSubmit} className="grid content-center gap-4 p-8">
            <div>
              <h2 className="text-2xl font-black tracking-[-0.04em] text-slate-950">Đăng nhập</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">Nhập thông tin tài khoản của bạn.</p>
            </div>
            {sessionEmail ? <div className="rounded-2xl border border-amber-100 bg-amber-50 p-3 text-sm font-semibold text-amber-700">{sessionEmail} chưa được cấp quyền truy cập.</div> : null}
            {message ? <div className="rounded-2xl border border-rose-100 bg-rose-50 p-3 text-sm font-semibold text-primary">{message}</div> : null}
            <label className="grid gap-2 text-sm font-bold text-slate-700">Email<Input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="member@viclickstance.vn" required /></label>
            <label className="grid gap-2 text-sm font-bold text-slate-700">Mật khẩu<Input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="••••••••" required /></label>
            <Button type="submit" disabled={isLoading} className="h-11 w-full gap-2">{isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}Đăng nhập</Button>
            {onSignOut ? <button type="button" onClick={onSignOut} className="h-11 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm transition hover:border-primary/30 hover:text-primary">Đăng xuất phiên hiện tại</button> : null}
            <p className="text-xs leading-5 text-slate-400">Nếu chưa có tài khoản hoặc cần đổi quyền, liên hệ quản trị dự án.</p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

function UserFlyoutPanel({ profile, effectiveProfile, email, open, onClose, onSignOut, activeMemberCode, onMemberModeChange }: { profile: AuthProfile; effectiveProfile: AuthProfile; email?: string | null; open: boolean; onClose: () => void; onSignOut: () => void; activeMemberCode: string; onMemberModeChange: (code: string) => void }) {
  return (
    <div className={cn("fixed inset-0 z-50 transition", open ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!open}>
      <button data-action="close-user-panel-backdrop" aria-label="Đóng bảng thông tin" onClick={onClose} className={cn("absolute inset-0 bg-slate-950/28 backdrop-blur-[2px] transition-opacity", open ? "opacity-100" : "opacity-0")} />
      <aside className={cn("reference-scrollbar absolute bottom-0 right-0 top-0 grid w-[min(92vw,24rem)] content-start gap-4 overflow-y-auto border-l border-white/70 bg-slate-50/95 p-4 shadow-[0_24px_80px_rgba(15,42,89,.26)] backdrop-blur-xl transition-transform duration-300", open ? "translate-x-0" : "translate-x-full")}>
        <div className="sticky top-0 z-10 -mx-4 -mt-4 flex items-center justify-between border-b border-slate-200/70 bg-slate-50/95 px-4 py-3 backdrop-blur-xl">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Tài khoản</p>
            <h2 className="text-lg font-black text-slate-950">{effectiveProfile.full_name}</h2>
          </div>
          <button data-action="close-user-panel" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-600 shadow-sm transition hover:text-primary"><X className="h-4 w-4" /></button>
        </div>
        <Card className="border-white/80 bg-white/90">
          <CardContent className="grid gap-2 p-4 text-sm">
            <Badge className="w-fit bg-primary/10 text-primary">{appRoleLabels[effectiveProfile.role]}</Badge>
            <b className="text-slate-950">{email ?? "Chưa có email"}</b>
            <span className="text-xs font-semibold text-slate-500">Team: {effectiveProfile.team_name ?? "Chưa gán"}</span>
            {profile.role === "PROJECT_MANAGER" ? <label className="mt-2 grid gap-1 text-xs font-bold text-slate-500">Chế độ làm việc<select value={activeMemberCode} onChange={(event) => onMemberModeChange(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="MANAGER">Quản lý dự án</option>{projectMembers.map((member) => <option key={member.code} value={member.code}>{member.code} · {member.roleLabel}</option>)}</select></label> : null}
            <button onClick={onSignOut} className="mt-2 h-10 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm transition hover:border-primary/30 hover:text-primary">Đăng xuất</button>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function SearchFlyout({ open, query, onQueryChange, onClose, onSelect, activeSection, tabs }: { open: boolean; query: string; onQueryChange: (value: string) => void; onClose: () => void; onSelect: (section: WorkspaceSection) => void; activeSection: WorkspaceSection; tabs: readonly WorkspaceTab[] }) {
  const normalizedQuery = query.trim().toLowerCase();
  const results = tabs.filter((tab) => {
    const haystack = `${tab.label} ${tab.description} ${tab.id}`.toLowerCase();
    return !normalizedQuery || haystack.includes(normalizedQuery);
  });

  return (
    <div className={cn("fixed inset-0 z-50 transition", open ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!open}>
      <button data-action="close-search-backdrop" aria-label="Đóng tìm kiếm" onClick={onClose} className={cn("absolute inset-0 bg-slate-950/25 backdrop-blur-[2px] transition-opacity", open ? "opacity-100" : "opacity-0")} />
      <section className={cn("absolute left-1/2 top-6 w-[min(92vw,42rem)] -translate-x-1/2 rounded-3xl border border-white/80 bg-white/95 p-4 shadow-[0_24px_80px_rgba(15,42,89,.24)] backdrop-blur-xl transition-all duration-200", open ? "translate-y-0 opacity-100" : "-translate-y-4 opacity-0")}>
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
          <Search className="h-5 w-5 shrink-0 text-slate-400" />
          <input autoFocus={open} value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Tìm trong workspace..." className="h-10 min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none placeholder:text-slate-400" />
          <button data-action="close-search" onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-slate-500 shadow-sm"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid max-h-[60vh] gap-2 overflow-y-auto pr-1 reference-scrollbar">
          {results.map(({ id, icon: Icon, label, description }) => (
            <button key={id} onClick={() => onSelect(id)} className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition hover:border-blue-200 hover:bg-blue-50/60", activeSection === id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white")}>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
              <span className="min-w-0"><b className="block text-sm text-slate-950">{label}</b><small className="two-line text-xs leading-5 text-slate-500">{description}</small></span>
              <span className="rounded-full bg-slate-100 px-2 py-1 text-[0.65rem] font-bold uppercase text-slate-500">Mở</span>
            </button>
          ))}
          {!results.length ? <p className="rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">Không có kết quả phù hợp.</p> : null}
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs text-slate-400"><PanelRight className="h-3.5 w-3.5" /> Kết quả hiển thị theo quyền truy cập hiện tại.</p>
      </section>
    </div>
  );
}





