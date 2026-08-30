import type { AppRole } from "@/lib/auth-roles";
import { supabaseAdmin } from "@/lib/supabase-admin";

const maintenanceStoragePath = "_system/maintenance";
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export type MaintenanceState = {
  active: boolean;
  startedAt: string | null;
  endsAt: string | null;
  reason: string;
  startedBy: string | null;
};

const inactiveMaintenanceState: MaintenanceState = {
  active: false,
  startedAt: null,
  endsAt: null,
  reason: "",
  startedBy: null
};

function parseSummary(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return {} as Partial<MaintenanceState>;
  try {
    return JSON.parse(value) as Partial<MaintenanceState>;
  } catch {
    return {} as Partial<MaintenanceState>;
  }
}

export async function readMaintenanceState(): Promise<MaintenanceState> {
  if (!supabaseAdmin) return inactiveMaintenanceState;
  const { data, error } = await supabaseAdmin.from("guideline_documents").select("status, summary").eq("storage_path", maintenanceStoragePath).maybeSingle();
  if (error) throw error;
  if (!data) return inactiveMaintenanceState;
  const summary = parseSummary(data.summary);
  const endsAt = typeof summary.endsAt === "string" ? summary.endsAt : null;
  const endsAtMs = endsAt ? Date.parse(endsAt) : Number.NaN;
  return {
    active: data.status === "active" && Number.isFinite(endsAtMs) && endsAtMs > Date.now(),
    startedAt: typeof summary.startedAt === "string" ? summary.startedAt : null,
    endsAt,
    reason: typeof summary.reason === "string" ? summary.reason : "",
    startedBy: typeof summary.startedBy === "string" ? summary.startedBy : null
  };
}

export async function startMaintenance(input: { durationMinutes: number; reason: string; startedBy: string }) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const startedAt = new Date();
  const endsAt = new Date(startedAt.getTime() + input.durationMinutes * 60_000);
  const state: MaintenanceState = { active: true, startedAt: startedAt.toISOString(), endsAt: endsAt.toISOString(), reason: input.reason.trim() || "Bảo trì và đồng bộ dữ liệu hệ thống.", startedBy: input.startedBy };
  const { error } = await supabaseAdmin.from("guideline_documents").upsert({
    title: "System maintenance mode",
    document_type: "system_maintenance",
    version: endsAt.toISOString(),
    storage_path: maintenanceStoragePath,
    summary: JSON.stringify(state),
    status: "active",
    uploaded_by: input.startedBy
  }, { onConflict: "storage_path" });
  if (error) throw error;
  return state;
}

export async function extendMaintenance(input: { durationMinutes: number; extendedBy: string }) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const current = await readMaintenanceState();
  const now = new Date();
  const currentEndsAtMs = current.endsAt ? Date.parse(current.endsAt) : Number.NaN;
  const baseTimeMs = current.active && Number.isFinite(currentEndsAtMs) ? currentEndsAtMs : now.getTime();
  const endsAt = new Date(baseTimeMs + input.durationMinutes * 60_000);
  const state: MaintenanceState = {
    active: true,
    startedAt: current.startedAt ?? now.toISOString(),
    endsAt: endsAt.toISOString(),
    reason: current.reason || "Bảo trì và đồng bộ dữ liệu hệ thống.",
    startedBy: current.startedBy ?? input.extendedBy
  };
  const { error } = await supabaseAdmin.from("guideline_documents").upsert({
    title: "System maintenance mode",
    document_type: "system_maintenance",
    version: endsAt.toISOString(),
    storage_path: maintenanceStoragePath,
    summary: JSON.stringify({ ...state, extendedAt: now.toISOString(), extendedBy: input.extendedBy }),
    status: "active",
    uploaded_by: input.extendedBy
  }, { onConflict: "storage_path" });
  if (error) throw error;
  return state;
}

export async function stopMaintenance(stoppedBy: string) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const current = await readMaintenanceState();
  const state: MaintenanceState = { ...current, active: false };
  const { error } = await supabaseAdmin.from("guideline_documents").update({ status: "inactive", version: new Date().toISOString(), summary: JSON.stringify({ ...state, stoppedAt: new Date().toISOString(), stoppedBy }) }).eq("storage_path", maintenanceStoragePath);
  if (error) throw error;
  return state;
}

export async function maintenanceResponseForRole(request: Request, role: AppRole | null | undefined) {
  if (safeMethods.has(request.method.toUpperCase()) || role === "PROJECT_MANAGER") return null;
  const state = await readMaintenanceState();
  if (!state.active) return null;
  return Response.json({ success: false, code: "MAINTENANCE_MODE", message: "Hệ thống đang bảo trì. Dữ liệu của bạn chưa bị mất; vui lòng chờ hết thời gian bảo trì rồi tải lại trang.", maintenance: state }, { status: 503, headers: { "Retry-After": "30" } });
}
