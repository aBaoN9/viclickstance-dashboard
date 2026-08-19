-- ViClickStance ERD import SQL for dbdiagram.io
-- Chỉ dùng để vẽ sơ đồ bảng và quan hệ khóa chính/khóa phụ.
-- Không dùng file này để migrate Supabase thật.
-- Bản này đã bỏ auth.users, bảng profiles/user, RLS, policy, enum, view, seed data, CHECK và

create table official_sources (
  source_id text primary key,
  source_name text,
  source_domain text unique,
  final_target integer,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
);

create table project_categories (
  project_category text primary key,
  category_name text,
  category_note text,
  created_at timestamptz,
  updated_at timestamptz
);

create table category_targets (
  project_category text primary key references project_categories(project_category),
  target integer,
  accepted_min integer,
  accepted_max integer
);

create table source_category_mappings (
  source_name text,
  category_raw text,
  project_category text references project_categories(project_category),
  primary key (source_name, category_raw, project_category)
);

create table monthly_collection_plan (
  source_id text references official_sources(source_id),
  month text,
  project_category text references project_categories(project_category),
  raw_target integer,
  collected integer,
  valid_image integer,
  remaining integer,
  primary key (source_id, month, project_category)
);

create table guideline_documents (
  id uuid primary key,
  title text,
  document_type text,
  version text,
  storage_path text unique,
  summary text,
  status text,
  created_at timestamptz,
  effective_from date
);

create table schema_dictionary (
  id uuid primary key,
  source_document text,
  source_table text,
  table_name text,
  field_name text,
  data_type text,
  is_required boolean,
  description text,
  example_value text,
  created_at timestamptz,
  updated_at timestamptz
);

create table member_assignments (
  member_id text primary key,
  name text,
  role text,
  team text,
  responsibility text,
  assigned_sources text,
  assigned_batches text,
  note text
);

create table project_tracker (
  date date,
  week text,
  team text,
  task text,
  owner text,
  target text,
  completed text,
  status text,
  issue text,
  next_action text,
  primary key (date, team, task, owner)
);

create table source_plan (
  source_id text primary key,
  source_name text,
  domain text,
  target_samples integer,
  collected_raw integer,
  valid_after_qc integer,
  remaining integer,
  owner text,
  status text,
  foreign key (source_id, domain) references official_sources(source_id, source_domain)
);

create table issue_logs (
  issue_id text primary key,
  date date,
  reported_by text,
  team text,
  issue_type text,
  description text,
  affected_file text,
  priority text,
  status text,
  owner text,
  resolution text
);

create table category_mapping_logs (
  id uuid primary key,
  source_id text references official_sources(source_id),
  category_raw text,
  subcategory_raw text,
  project_category text references project_categories(project_category),
  decision_reason text,
  decision_date date,
  created_at timestamptz
);

create table collection_batches (
  crawl_batch_id text primary key,
  source_id text references official_sources(source_id),
  batch_month text,
  project_category text references project_categories(project_category),
  target_count integer,
  next_sequence integer,
  assignee_code text,
  status text,
  batch_note text,
  created_at timestamptz,
  updated_at timestamptz
);

create table raw_articles (
  raw_id text primary key,
  source_id text references official_sources(source_id),
  source_name text,
  source_domain text,
  article_url text,
  canonical_url text,
  headline_raw text,
  lead_raw text,
  body_excerpt_raw text,
  body_word_count integer,
  category_raw text,
  subcategory_raw text,
  project_category text references project_categories(project_category),
  publish_datetime_raw text,
  publish_datetime_iso timestamptz,
  updated_datetime_iso timestamptz,
  timezone text,
  crawl_datetime_iso timestamptz,
  author_raw text,
  article_type text,
  language text,
  thumbnail_url text,
  image_file_name text,
  image_alt text,
  image_caption text,
  image_credit text,
  html_file_name text,
  http_status integer,
  page_status text,
  paywall_flag integer,
  sponsored_flag integer,
  collector_id text,
  crawl_batch_id text references collection_batches(crawl_batch_id),
  collection_note text,
  drive_html_path text,
  drive_metadata_path text,
  created_at timestamptz,
  updated_at timestamptz
);

create table image_manifest (
  raw_id text references raw_articles(raw_id) on delete cascade,
  image_url text,
  local_image_path text,
  image_extension text,
  mime_type text,
  image_width integer,
  image_height integer,
  file_size_bytes bigint,
  sha256 text,
  download_status text,
  is_main_image integer,
  is_placeholder integer,
  image_note text,
  created_at timestamptz,
  updated_at timestamptz,
  primary key (raw_id, image_url)
);

create table crawl_logs (
  request_id text primary key,
  raw_id text references raw_articles(raw_id) on delete set null,
  requested_url text,
  final_url text,
  request_datetime timestamptz,
  http_status integer,
  retry_count integer,
  content_type text,
  elapsed_ms integer,
  error_type text,
  error_message text,
  crawler_version text,
  created_at timestamptz
);

create table raw_snapshots (
  id uuid primary key,
  snapshot_name text unique,
  raw_manifest_path text,
  image_manifest_path text,
  crawl_log_path text,
  article_count integer,
  image_count integer,
  source_count integer,
  publish_datetime_min timestamptz,
  publish_datetime_max timestamptz,
  manifest_sha256 text,
  crawler_version text,
  created_at timestamptz
);

create table processing_runs (
  id uuid primary key,
  processing_version text,
  status text,
  started_at timestamptz,
  completed_at timestamptz,
  output_drive_path text,
  run_note text
);

create table processed_samples (
  sample_id text primary key,
  raw_id text references raw_articles(raw_id),
  processing_run_id uuid references processing_runs(id),
  raw_snapshot_id uuid references raw_snapshots(id),
  processing_version text,
  processing_datetime timestamptz,
  source_id text,
  source_name text,
  source_domain text,
  article_url text,
  final_url text,
  canonical_url_clean text,
  headline_raw text,
  headline_annotation text,
  headline_model text,
  lead_raw text,
  lead_clean text,
  body_excerpt_clean text,
  headline_char_count integer,
  headline_word_count integer,
  language_detected text,
  language_confidence numeric(4,3),
  category_raw text,
  subcategory_raw text,
  project_category text references project_categories(project_category),
  project_category_status text,
  publish_datetime_iso timestamptz,
  updated_datetime_iso timestamptz,
  publish_month text,
  original_image_path text,
  standard_image_path text,
  thumbnail_image_path text,
  image_width integer,
  image_height integer,
  image_file_size bigint,
  image_sha256 text,
  image_phash text,
  image_status text,
  image_duplicate_cluster_id text,
  duplicate_status text,
  duplicate_type text,
  duplicate_cluster_id text,
  suspected_republication boolean,
  event_cluster_id text,
  text_quality_status text,
  image_quality_status text,
  metadata_quality_status text,
  overall_status text,
  rejection_reason text,
  processing_note text,
  created_at timestamptz,
  updated_at timestamptz
);

create table event_clusters (
  id uuid primary key,
  event_cluster_id text unique,
  project_category text references project_categories(project_category),
  cluster_title text,
  sample_count integer,
  leakage_risk text,
  cluster_note text,
  created_at timestamptz,
  updated_at timestamptz
);

create table annotation_batches (
  annotation_batch_id text primary key,
  processing_run_id uuid references processing_runs(id),
  raw_snapshot_id uuid references raw_snapshots(id),
  batch_status text,
  sample_count integer,
  drive_export_path text,
  created_at timestamptz,
  updated_at timestamptz
);

create table annotation_assignments (
  id uuid primary key,
  annotation_batch_id text references annotation_batches(annotation_batch_id),
  sample_id text references processed_samples(sample_id),
  status text,
  assigned_at timestamptz,
  due_at timestamptz,
  submitted_at timestamptz,
  assignment_note text
);

create table annotation_drafts (
  id uuid primary key,
  assignment_id uuid references annotation_assignments(id) on delete cascade,
  sample_id text references processed_samples(sample_id),
  clickbait_label smallint,
  HED smallint,
  BST smallint,
  ATT smallint,
  SLF smallint,
  FSD smallint,
  CGB smallint,
  EI smallint,
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint,
  needs_review smallint,
  annotation_note text,
  saved_at timestamptz
);

create table annotation_submissions (
  id uuid primary key,
  assignment_id uuid references annotation_assignments(id) on delete cascade,
  sample_id text references processed_samples(sample_id),
  clickbait_label smallint,
  HED smallint,
  BST smallint,
  ATT smallint,
  SLF smallint,
  FSD smallint,
  CGB smallint,
  EI smallint,
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint,
  needs_review smallint,
  annotation_note text,
  submitted_at timestamptz
);

create table qc_reviews (
  id uuid primary key,
  sample_id text references processed_samples(sample_id),
  qc_status text,
  issue_type text,
  issue_note text,
  reviewed_at timestamptz
);

create table conflict_cases (
  id uuid primary key,
  sample_id text references processed_samples(sample_id),
  conflict_type text,
  status text,
  case_note text,
  opened_at timestamptz,
  resolved_at timestamptz
);

create table adjudication_decisions (
  id uuid primary key,
  conflict_case_id uuid references conflict_cases(id) on delete cascade,
  decision_id text unique,
  final_clickbait_label smallint,
  final_strategy_labels jsonb,
  final_evidence jsonb,
  decision_note text,
  decided_at timestamptz
);

create table annotation_decision_logs (
  decision_id text primary key,
  headline_example text,
  disputed_labels text,
  final_decision text,
  reason text,
  guideline_section text,
  decision_date date,
  created_at timestamptz
);

create table dataset_versions (
  id uuid primary key,
  version text unique,
  status text,
  frozen_at timestamptz,
  dataset_path text,
  data_dictionary_path text,
  datasheet_path text,
  statistics_path text,
  changelog_path text,
  note text,
  created_at timestamptz,
  updated_at timestamptz
);

create table final_dataset_records (
  version text references dataset_versions(version) on delete cascade,
  sample_id text references processed_samples(sample_id),
  source text,
  category text references project_categories(project_category),
  url text,
  publish_datetime timestamptz,
  headline_raw text,
  headline_clean text,
  lead text,
  thumbnail_url text,
  image_path text,
  crawl_datetime timestamptz,
  image_status text,
  duplicate_status text,
  clickbait_label smallint,
  HED smallint,
  BST smallint,
  ATT smallint,
  SLF smallint,
  FSD smallint,
  CGB smallint,
  EI smallint,
  evidence_spans text,
  annotator_id text,
  annotation_note text,
  primary key (version, sample_id)
);

create table export_jobs (
  id uuid primary key,
  dataset_version_id uuid references dataset_versions(id),
  export_type text,
  status text,
  runtime_storage_path text,
  drive_storage_path text,
  started_at timestamptz,
  completed_at timestamptz,
  job_note text,
  created_at timestamptz
);
