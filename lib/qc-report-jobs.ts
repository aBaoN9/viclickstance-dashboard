import "server-only";
import { syncQualityControlReports } from "@/lib/qc-drive-sync";
import { supabaseAdmin } from "@/lib/supabase-admin";

type QcReportSyncState = {
  revision: number;
  synced_revision: number;
  pending_count: number;
  status: "PENDING" | "RUNNING" | "SUCCESS" | "FAILED";
  last_synced_at: string | null;
};

export async function processQcReportSync(force = false) {
  if (!supabaseAdmin) throw new Error("Thiếu cấu hình Supabase trên server.");
  const { data: claim, error: claimError } = await supabaseAdmin.rpc("viclick_claim_qc_report_sync", { p_force: force });
  if (claimError) throw claimError;
  if (!claim) return { attempted: false, message: "Không có báo cáo QC đến hạn hoặc đang có lượt đồng bộ khác." };

  const claimedState = claim as QcReportSyncState;
  try {
    const result = await syncQualityControlReports();
    if ("skipped" in result) throw new Error(result.reason);
    const { data: completed, error: completeError } = await supabaseAdmin.rpc("viclick_complete_qc_report_sync", { p_revision: claimedState.revision });
    if (completeError) throw completeError;
    if (!completed) throw new Error("Lượt đồng bộ QC đã hết hạn; trạng thái mới vẫn được giữ để chạy lại.");
    const state = completed as QcReportSyncState;
    return { attempted: true, success: true, pendingCount: state.pending_count, syncedAt: state.last_synced_at, fileCount: result.files.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Không đồng bộ được báo cáo QC.";
    const { error: failError } = await supabaseAdmin.rpc("viclick_fail_qc_report_sync", { p_revision: claimedState.revision, p_error: message });
    if (failError) throw new Error(`${message}; không cập nhật được trạng thái retry: ${failError.message}`);
    throw new Error(message);
  }
}
