import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { loadQcWorkspaceData } from "@/lib/qc-data";
import { isGoogleDriveConfigured, uploadFinalDatasetToDrive } from "@/lib/google-drive";
import { QC_STRATEGY_KEYS } from "@/lib/qc-workflow";
import { supabaseAdmin } from "@/lib/supabase-admin";

const schema = z.object({ version: z.string().regex(/^v[0-9A-Za-z._-]+$/).min(3).max(40).default("v1.0-draft"), freeze: z.boolean().default(false) });

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER"]);
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ success: false, message: "Version final không hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  try {
    const { data: existingVersion, error: existingError } = await supabaseAdmin!.from("dataset_versions").select("id,status").eq("version", parsed.data.version).maybeSingle();
    if (existingError) throw new Error(existingError.message);
    if (existingVersion?.status === "FROZEN") return Response.json({ success: false, message: "Version này đã FROZEN và không thể ghi đè." }, { status: 409 });
    const workspace = await loadQcWorkspaceData();
    const eligible = workspace.rows.filter((row) => row.finalReady);
    const records = eligible.map((row) => {
      const decision = row.decision;
      const consensus = row.submissions[0];
      const strategyLabels = decision?.final_strategy_labels as Record<string, number | boolean> | null;
      const evidence = decision?.final_evidence as { clickbaitEvidence?: string; strategyEvidence?: string } | null;
      return {
        version: parsed.data.version,
        sample_id: row.sampleId,
        source: row.sourceName || row.sourceId,
        category: row.category,
        url: row.articleUrl,
        publish_datetime: row.publishDatetime,
        headline_raw: row.headlineRaw,
        headline_clean: row.headline,
        lead: row.lead,
        thumbnail_url: row.thumbnailUrl,
        image_path: row.imagePath || "",
        crawl_datetime: row.crawlDatetime || new Date().toISOString(),
        image_status: row.imageStatus,
        duplicate_status: row.duplicateStatus,
        clickbait_label: decision?.final_clickbait_label ?? consensus?.clickbaitLabel ?? 0,
        ...Object.fromEntries(QC_STRATEGY_KEYS.map((key) => [key, strategyLabels ? Number(strategyLabels[key] ?? 0) : consensus?.strategies[key] ?? 0])),
        evidence_spans: evidence ? [evidence.clickbaitEvidence, evidence.strategyEvidence].filter(Boolean).join(" | ") : [consensus?.clickbaitEvidence, consensus?.strategyEvidence].filter(Boolean).join(" | "),
        annotator_id: decision?.decision_id ?? row.submissions.map((item: any) => item.annotatorCode || item.annotatorId).join("+"),
        annotation_note: decision?.decision_note ?? row.submissions.map((item) => item.annotationNote).filter(Boolean).join(" | ")
      };
    });
    const datasetPath = "06_Final_Dataset/ViClickStance_" + parsed.data.version + ".csv";
    const versionPayload = {
      version: parsed.data.version,
      status: parsed.data.freeze ? "FROZEN" : "DRAFT",
      frozen_by: parsed.data.freeze ? auth.profile.id : null,
      frozen_at: parsed.data.freeze ? new Date().toISOString() : null,
      dataset_path: datasetPath,
      data_dictionary_path: "06_Final_Dataset/Data_Dictionary.xlsx",
      datasheet_path: "06_Final_Dataset/Datasheet.docx",
      statistics_path: "06_Final_Dataset/Dataset_Statistics.xlsx",
      changelog_path: "06_Final_Dataset/Changelog.md",
      note: "Chỉ materialize mẫu đủ annotator, QC PASS, không còn conflict mở và có adjudication khi cần.",
      updated_at: new Date().toISOString()
    };
    const { data: versionRow, error: versionError } = await supabaseAdmin!.from("dataset_versions").upsert(versionPayload, { onConflict: "version" }).select("id").single();
    if (versionError) throw new Error(versionError.message);
    const { error: clearError } = await supabaseAdmin!.from("final_dataset_records").delete().eq("version", parsed.data.version);
    if (clearError) throw new Error(clearError.message);
    for (let index = 0; index < records.length; index += 500) {
      const { error } = await supabaseAdmin!.from("final_dataset_records").insert(records.slice(index, index + 500));
      if (error) throw new Error(error.message);
    }
    let driveResult: Awaited<ReturnType<typeof uploadFinalDatasetToDrive>> | null = null;
    let driveWarning = "";
    if (isGoogleDriveConfigured()) {
      try { driveResult = await uploadFinalDatasetToDrive({ version: parsed.data.version, records, generatedBy: auth.profile.id }); }
      catch (driveError) { driveWarning = driveError instanceof Error ? driveError.message : "Không tạo được final dataset trên Drive."; }
    }
    await supabaseAdmin!.from("export_jobs").insert({ dataset_version_id: versionRow.id, export_type: parsed.data.freeze ? "FINAL_DATASET_FREEZE" : "FINAL_DATASET_MATERIALIZE", status: driveWarning ? "FAILED" : "COMPLETED", runtime_storage_path: datasetPath, drive_storage_path: driveResult?.basePath ?? null, started_at: new Date().toISOString(), completed_at: new Date().toISOString(), job_note: "Materialized " + records.length + " final-ready records." + (driveWarning ? " Drive warning: " + driveWarning : "") });
    return Response.json({ success: true, version: parsed.data.version, recordCount: records.length, datasetPath, drive: driveResult, driveWarning });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tạo được final dataset." }, { status: 500 });
  }
}

