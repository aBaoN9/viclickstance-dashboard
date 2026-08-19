# ViClickStance Data Foundation

## Nguyên tắc
- 4 file docx gốc là source of truth.
- Google Drive 5TB là raw data lake và archive chính.
- Supabase Pro là warehouse/app backend.
- Supabase Storage chỉ dùng cho runtime preview, draft upload, export tạm.
- Raw data append-only; processing không sửa raw.

## Tầng lưu trữ
| Tầng | Nơi lưu | Vai trò |
|---|---|---|
| 00_Management | Google Drive | tracker, assignment, source plan |
| 01_Documents | Google Drive | 4 file docx và guideline |
| 02_Raw_Data | Google Drive | articles_raw.csv, image_manifest.csv, crawl_log.csv, HTML, ảnh gốc |
| 03_Processed_Data | Drive + Supabase | master_processed, image QC, decision log |
| 04_Annotation | Drive + Supabase | annotation batches, draft/submitted |
| 05_Quality_Control | Drive + Supabase | conflict, adjudication, QC checklist |
| 06_Final_Dataset | Google Drive | ViClickStance v1.0, images, stats, dictionary, datasheet |
| 07_Archive | Google Drive | version cũ, backup, changelog |

## Supabase tables nền
- `profiles`
- `official_sources`
- `project_categories`
- `guideline_documents`
- `schema_dictionary`
- `collection_batches`
- `raw_articles`
- `image_manifest`
- `crawl_logs`
- `processing_runs`
- `processed_samples`
- `event_clusters`
- `annotation_batches`
- `annotation_assignments`
- `annotation_drafts`
- `annotation_submissions`
- `qc_reviews`
- `conflict_cases`
- `adjudication_decisions`
- `dataset_versions`
- `export_jobs`

## Mapping file
- `articles_raw.csv` → `raw_articles`
- `image_manifest.csv` → `image_manifest`
- `crawl_log.csv` → `crawl_logs`
- `master_processed_v1.0.csv` → `processed_samples`
- `ViClickStance_v1.0.csv` → `dataset_versions`

## Storage buckets runtime
- `runtime-previews`
- `draft-uploads`
- `exports`
- `guideline-cache`

## Quy mô ước tính
| Bài | DB | Drive | Runtime |
|---:|---|---|---|
| 1,000 | 100–250 MB | 1.5–3 GB | 0.5–2 GB |
| 5,000 | 500 MB–1.2 GB | 8–15 GB | 2–8 GB |
| 10,000 | 1–2.5 GB | 16–30 GB | 5–15 GB |
| 15,000 | 1.5–4 GB | 24–45 GB | 8–25 GB |

## Trình tự triển khai
1. Tạo Supabase Pro project.
2. Chạy migration nền.
3. Seed nguồn báo và category chuẩn.
4. Map tab Thu thập vào `raw_articles`.
5. Map tab Xử lý vào `processed_samples` và `event_clusters`.
6. Map Annotation/QC/Final theo version.
