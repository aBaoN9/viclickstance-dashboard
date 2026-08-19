import { DATASET_SCHEMA, OFFICIAL_CATEGORIES, OFFICIAL_SOURCES, SOURCE_OF_TRUTH } from "@/lib/viclickstance-schema";

export const dataFoundationPrinciples = [
  "4 file docx/proposal là source of truth; app chỉ hiện thực hóa, không đổi schema deliverable.",
  "Google Drive 5TB là raw data lake và deliverable store chính thức.",
  "Supabase PostgreSQL là warehouse/app backend để query, validate, phân quyền và audit.",
  "Supabase Storage chỉ dùng cho runtime preview, draft upload và export tạm; không thay cấu trúc Drive.",
  "Raw data append-only: processing không sửa 02_Raw_Data, mọi thay đổi phải đi qua decision log."
] as const;

export const driveLakeZones = [
  { path: "00_Management/", layer: "Project control", owner: "PROJECT_MANAGER", contents: "Project_Tracker.xlsx, Member_Assignment.xlsx, Source_Plan.xlsx, weekly progress" },
  { path: "01_Documents/", layer: "Source of truth", owner: "PROJECT_MANAGER", contents: SOURCE_OF_TRUTH.join(", ") },
  { path: "02_Raw_Data/", layer: "Raw data lake", owner: "COLLECTION_MEMBER", contents: "articles_raw.csv, image_manifest.csv, crawl_log.csv, ảnh gốc, HTML .gz" },
  { path: "03_Processed_Data/", layer: "Processed warehouse export", owner: "PROCESSING_MEMBER", contents: "master_processed_v1.0.csv, image_manifest_processed.csv, processing decisions" },
  { path: "04_Annotation/", layer: "Annotation datamart export", owner: "ANNOTATION_MEMBER", contents: "annotation batches, draft/submitted annotations" },
  { path: "05_Quality_Control/", layer: "QC datamart export", owner: "STUDENT_LEADER", contents: "conflict cases, adjudication logs, final QC checklist" },
  { path: "06_Final_Dataset/", layer: "Frozen final mart", owner: "PROJECT_MANAGER", contents: "ViClickStance_v1.0.csv, Images, statistics, dictionary, datasheet, changelog" },
  { path: "07_Archive/", layer: "Archive", owner: "PROJECT_MANAGER", contents: "old guidelines, old processed data, old annotations" }
] as const;

export const supabaseStorageBuckets = [
  { bucket: "runtime-previews", driveMapping: "derived from 02_Raw_Data and 03_Processed_Data", use: "Ảnh preview/thumbnail để UI tải nhanh", retention: "Có thể regenerate từ Drive" },
  { bucket: "draft-uploads", driveMapping: "pending sync to 02_Raw_Data", use: "Ảnh/HTML người thu thập upload tạm trước khi chốt", retention: "Xóa sau khi ghi chính thức" },
  { bucket: "exports", driveMapping: "03_Processed_Data, 05_Quality_Control, 06_Final_Dataset", use: "CSV/XLSX/PDF app tạo ra trước khi đẩy Drive", retention: "Giữ theo dataset_versions" },
  { bucket: "guideline-cache", driveMapping: "01_Documents", use: "Cache guideline để app đọc nhanh", retention: "Refresh khi guideline version đổi" }
] as const;

export const warehouseTableGroups = [
  {
    group: "Foundation",
    purpose: "Danh mục chuẩn, phân quyền và version tài liệu.",
    tables: ["profiles", "official_sources", "project_categories", "guideline_documents", "schema_dictionary"]
  },
  {
    group: "Raw Collection",
    purpose: "Phản ánh đúng 3 file collection và đường dẫn raw trong Drive.",
    tables: ["collection_batches", "raw_articles", "image_manifest", "crawl_logs"]
  },
  {
    group: "Processing Warehouse",
    purpose: "Chuẩn hóa, QC ảnh, duplicate, event clustering và decision log.",
    tables: ["processing_runs", "processed_samples", "processing_decisions", "event_clusters"]
  },
  {
    group: "Annotation Datamart",
    purpose: "Assignment, autosave draft, submit và đóng băng annotation-ready.",
    tables: ["annotation_batches", "annotation_assignments", "annotation_drafts", "annotation_submissions"]
  },
  {
    group: "QC & Final Mart",
    purpose: "Conflict, adjudication, dataset version và export cuối.",
    tables: ["qc_reviews", "conflict_cases", "adjudication_decisions", "dataset_versions", "export_jobs"]
  }
] as const;

export const canonicalDatasetTables = [
  { table: "raw_articles", file: "articles_raw.csv", layer: "Raw", fields: DATASET_SCHEMA.articlesRaw.length, rule: "Không chứa field annotation." },
  { table: "image_manifest", file: "image_manifest.csv", layer: "Raw", fields: DATASET_SCHEMA.imageManifest.length, rule: "Một hoặc nhiều ảnh map về raw_id." },
  { table: "crawl_logs", file: "crawl_log.csv", layer: "Raw", fields: DATASET_SCHEMA.crawlLog.length, rule: "Audit từng request/crawl/save." },
  { table: "processed_samples", file: "master_processed_v1.0.csv", layer: "Warehouse", fields: DATASET_SCHEMA.processedSamples.length, rule: "Không chứa nhãn clickbait/strategy." },
  { table: "annotation_submissions", file: "annotation output", layer: "Datamart", fields: DATASET_SCHEMA.annotationOutput.length, rule: "Chỉ sinh sau annotation assignment." },
  { table: "dataset_versions", file: "ViClickStance_v1.0.csv", layer: "Final", fields: DATASET_SCHEMA.finalDataset.length, rule: "Đóng băng final export theo version." }
] as const;

export const scaleStorageEstimates = [
  { articles: "1,000", db: "100–250 MB", drive: "1.5–3 GB", runtime: "0.5–2 GB", cost: "0–25 USD/tháng" },
  { articles: "5,000", db: "500 MB–1.2 GB", drive: "8–15 GB", runtime: "2–8 GB", cost: "~25 USD/tháng" },
  { articles: "10,000", db: "1–2.5 GB", drive: "16–30 GB", runtime: "5–15 GB", cost: "25–45 USD/tháng" },
  { articles: "15,000", db: "1.5–4 GB", drive: "24–45 GB", runtime: "8–25 GB", cost: "25–45 USD/tháng" }
] as const;

export const storageImplementationSteps = [
  "Tạo Supabase project Pro và bật Auth cho nhóm.",
  "Chạy migration 001_viclickstance_foundation.sql để tạo bảng nền.",
  "Tạo 4 bucket runtime trong Supabase Storage với mapping rõ sang Google Drive.",
  "Seed 10 official sources và 10 project categories từ guideline.",
  "Kết nối tab Thu thập để ghi raw_articles, image_manifest, crawl_logs và path Drive.",
  "Chỉ sau đó mới nâng cấp tab Xử lý dữ liệu đọc từ warehouse thật."
] as const;

export const sourceSeedRows = OFFICIAL_SOURCES.map((source) => ({
  id: source.id,
  name: source.name,
  domain: source.domain,
  group: source.group,
  finalTarget: source.finalTarget
}));

export const categorySeedRows = OFFICIAL_CATEGORIES.map((category) => ({
  code: category.code,
  name: category.name,
  note: category.note
}));
