import { after } from "next/server";
import { requireApiProfile } from "@/lib/api-auth";
import { loadQcWorkspaceData } from "@/lib/qc-data";
import { syncQualityControlReports } from "@/lib/qc-drive-sync";
import { isManualQcOverridableIssue } from "@/lib/qc-workflow";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "QC_MEMBER"]);
  if ("response" in auth) return auth.response;
  try {
    const workspace = await loadQcWorkspaceData();
    let pass = 0;
    let review = 0;
    let skipped = 0;
    let opened = 0;
    for (const sample of workspace.rows) {
      if (!sample.hasEnoughSubmissions || sample.state === "WAITING_REANNOTATION") {
        skipped += 1;
        continue;
      }
      if (sample.qcStatus === "REJECT" || sample.qcStatus === "PASS") {
        skipped += 1;
        continue;
      }
      const issueCodes = [...sample.disagreements, ...sample.validationIssues.map((item) => item.code)];
      const requiresReview = issueCodes.length > 0;
      const requiresConflict = sample.disagreements.length > 0 || sample.validationIssues.some((item) => !isManualQcOverridableIssue(item.code));
      const nextStatus = requiresReview ? "REVIEW" : "PASS";
      const issueType = requiresReview ? [...new Set(issueCodes)].join("+") : null;
      const issueNote = requiresReview
        ? requiresConflict
          ? "Hệ thống phát hiện bất đồng, evidence không hợp lệ hoặc cờ review; PM phải phân xử theo Guide 03 §24–25."
          : "Hệ thống phát hiện cảnh báo thời gian thao tác; PM được PASS sau khi kiểm tra thủ công nội dung và nhãn."
        : "Đủ annotator độc lập, nhãn và evidence đồng thuận; kiểm tra tự động đạt Guide 03 §25.";
      if (sample.qcStatus !== nextStatus || sample.issueType !== issueType) {
        const { error: reviewError } = await supabaseAdmin!.from("qc_reviews").insert({
          sample_id: sample.sampleId,
          reviewer_id: auth.profile.id,
          qc_status: nextStatus,
          issue_type: issueType,
          issue_note: issueNote,
          reviewed_at: new Date().toISOString()
        });
        if (reviewError) throw new Error(reviewError.message);
      }
      if (requiresReview) {
        if (requiresConflict && sample.conflictStatus !== "OPEN") {
          const { error: conflictError } = await supabaseAdmin!.from("conflict_cases").insert({
            sample_id: sample.sampleId,
            conflict_type: issueType || "MANUAL_REVIEW",
            status: "OPEN",
            case_note: "Mở tự động từ QC nhãn; không được chốt chỉ bằng majority vote."
          });
          if (conflictError) throw new Error(conflictError.message);
          opened += 1;
        }
        review += 1;
      } else {
        await supabaseAdmin!.from("annotation_assignments").update({ status: "REVIEWED" }).eq("sample_id", sample.sampleId).eq("status", "SUBMITTED");
        pass += 1;
      }
    }
    after(async () => { try { await syncQualityControlReports(); } catch (error) { console.error("QC Drive sync failed:", error); } });
    return Response.json({ success: true, pass, review, skipped, opened, message: "Đã chạy QC theo Guide 03 §24–25; báo cáo Drive được đồng bộ nền." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không chạy được QC." }, { status: 500 });
  }
}
