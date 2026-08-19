-- ViClickStance foundation schema
-- Source of truth: Proposal.docx + 01 Data Collection Guideline + 02 Data Processing Guideline + 03 Annotation Guideline.
-- Dataset fields keep original names; app/system fields are separated.

create extension if not exists pgcrypto;

do $$ begin
  create type app_role as enum ('PROJECT_MANAGER', 'STUDENT_LEADER', 'COLLECTION_MEMBER', 'PROCESSING_MEMBER', 'ANNOTATION_MEMBER', 'QC_MEMBER');
exception when duplicate_object then null;
end $$;

alter type app_role add value if not exists 'QC_MEMBER';

do $$ begin
  create type processing_status as enum ('PASS', 'REVIEW', 'REJECT');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type overall_status as enum ('VALID', 'REVIEW', 'REJECTED');
exception when duplicate_object then null;
end $$;

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role app_role not null,
  team_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists official_sources (
  source_id text primary key,
  source_name text not null,
  source_domain text not null unique,
  final_target integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint official_sources_source_id_format check (source_id ~ '^SRC(0[1-9]|10)$'),
  constraint official_sources_final_target_positive check (final_target > 0),
  unique (source_id, source_domain)
);

alter table if exists official_sources drop column if exists source_group;

create table if not exists project_categories (
  project_category text primary key,
  category_name text not null,
  category_note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_categories_code_check check (project_category in (
    'NEWS_SOCIETY', 'WORLD', 'BUSINESS', 'LAW', 'EDUCATION',
    'HEALTH', 'TECH_SCIENCE', 'SPORTS', 'ENTERTAINMENT', 'LIFESTYLE'
  ))
);

create table if not exists category_targets (
  project_category text primary key references project_categories(project_category),
  target integer not null check (target = 800),
  accepted_min integer not null check (accepted_min = 720),
  accepted_max integer not null check (accepted_max = 880),
  constraint category_targets_range_check check (accepted_min <= target and target <= accepted_max)
);

create table if not exists source_category_mappings (
  source_name text not null,
  category_raw text not null,
  project_category text not null references project_categories(project_category),
  primary key (source_name, category_raw, project_category)
);

create table if not exists monthly_collection_plan (
  source_id text not null references official_sources(source_id),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  project_category text not null references project_categories(project_category),
  raw_target integer not null default 0 check (raw_target >= 0),
  collected integer not null default 0 check (collected >= 0),
  valid_image integer not null default 0 check (valid_image >= 0),
  remaining integer generated always as (greatest(raw_target - collected, 0)) stored,
  primary key (source_id, month, project_category)
);

create table if not exists guideline_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  document_type text not null,
  version text not null,
  storage_path text not null unique,
  summary text,
  status text not null default 'active',
  uploaded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  effective_from date not null default current_date
);

create table if not exists schema_dictionary (
  id uuid primary key default gen_random_uuid(),
  source_document text not null,
  source_table text not null,
  table_name text not null,
  field_name text not null,
  data_type text not null,
  is_required boolean not null default true,
  description text,
  example_value text,
  visible_to_roles app_role[] not null default array['PROJECT_MANAGER'::app_role, 'STUDENT_LEADER'::app_role],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (table_name, field_name)
);

create table if not exists member_assignments (
  member_id text primary key,
  name text not null,
  role text not null check (role in ('Group Leader', 'Collector', 'Processor', 'Annotator', 'QC', 'Secretary')),
  team text not null check (team in ('Management', 'Collection', 'Processing', 'Annotation', 'QC')),
  responsibility text not null,
  assigned_sources text,
  assigned_batches text,
  note text
);

create table if not exists project_tracker (
  date date not null,
  week text not null,
  team text not null check (team in ('Management', 'Collection', 'Processing', 'Annotation', 'QC')),
  task text not null,
  owner text not null,
  target text not null,
  completed text not null,
  status text not null check (status in ('Todo', 'Doing', 'Review', 'Done', 'Blocked')),
  issue text not null default 'Không',
  next_action text not null,
  primary key (date, team, task, owner)
);

create table if not exists source_plan (
  source_id text primary key,
  source_name text not null,
  domain text not null,
  target_samples integer not null check (target_samples > 0),
  collected_raw integer not null default 0 check (collected_raw >= 0),
  valid_after_qc integer not null default 0 check (valid_after_qc >= 0),
  remaining integer generated always as (greatest(target_samples - valid_after_qc, 0)) stored,
  owner text not null,
  status text not null check (status in ('Todo', 'Collecting', 'Processing', 'Need More', 'Done', 'Blocked')),
  foreign key (source_id, domain) references official_sources(source_id, source_domain)
);

create table if not exists issue_logs (
  issue_id text primary key,
  date date not null,
  reported_by text not null,
  team text not null check (team in ('Collection', 'Processing', 'Annotation', 'QC', 'Management')),
  issue_type text not null,
  description text not null,
  affected_file text,
  priority text not null check (priority in ('Low', 'Medium', 'High', 'Critical')),
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Resolved', 'Closed')),
  owner text not null,
  resolution text not null default 'Chưa có',
  constraint issue_logs_issue_id_format check (issue_id ~ '^ISS\d{3,}$')
);

create table if not exists category_mapping_logs (
  id uuid primary key default gen_random_uuid(),
  source_id text references official_sources(source_id),
  category_raw text not null,
  subcategory_raw text,
  project_category text not null references project_categories(project_category),
  decision_reason text not null,
  decided_by uuid references profiles(id),
  decision_date date not null default current_date,
  created_at timestamptz not null default now(),
  unique (source_id, category_raw, subcategory_raw, project_category)
);

create table if not exists collection_batches (
  crawl_batch_id text primary key,
  source_id text not null references official_sources(source_id),
  batch_month text not null check (batch_month ~ '^\d{4}-\d{2}$'),
  project_category text not null references project_categories(project_category),
  target_count integer not null check (target_count > 0),
  next_sequence integer not null default 1 check (next_sequence > 0),
  assignee_code text not null,
  status text not null default 'OPEN',
  batch_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists raw_articles (
  raw_id text primary key,
  source_id text not null references official_sources(source_id),
  source_name text not null,
  source_domain text not null,
  article_url text not null,
  canonical_url text not null,
  headline_raw text not null,
  lead_raw text not null,
  body_excerpt_raw text not null,
  body_word_count integer,
  category_raw text not null,
  subcategory_raw text,
  project_category text not null references project_categories(project_category),
  publish_datetime_raw text not null,
  publish_datetime_iso timestamptz not null,
  updated_datetime_iso timestamptz,
  timezone text not null default 'Asia/Ho_Chi_Minh',
  crawl_datetime_iso timestamptz not null,
  author_raw text,
  article_type text not null default 'News' check (article_type in ('News', 'analysis', 'interview', 'opinion', 'other')),
  language text not null default 'vi',
  thumbnail_url text not null,
  image_file_name text not null,
  image_alt text,
  image_caption text,
  image_credit text,
  html_file_name text not null,
  http_status integer,
  page_status text not null default 'valid' check (page_status in ('valid', 'rejected', 'error', 'review')),
  paywall_flag integer not null default 0 check (paywall_flag in (0, 1)),
  sponsored_flag integer not null default 0 check (sponsored_flag in (0, 1)),
  collector_id text not null,
  crawl_batch_id text not null references collection_batches(crawl_batch_id),
  collection_note text,
  drive_html_path text not null,
  drive_metadata_path text not null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint raw_articles_raw_id_format check (raw_id ~ '^VCS_SRC(0[1-9]|10)_\d{6}_\d{5}$'),
  constraint raw_articles_publish_window check (publish_datetime_iso >= timestamptz '2025-08-01 00:00:00+07' and publish_datetime_iso <= timestamptz '2026-07-31 23:59:59+07')
);

alter table if exists raw_articles drop column if exists id;

do $$ begin
  alter table raw_articles
    add constraint raw_articles_source_domain_fk
    foreign key (source_id, source_domain) references official_sources(source_id, source_domain);
exception when duplicate_object then null;
end $$;

create unique index if not exists raw_articles_batch_canonical_unique on raw_articles(crawl_batch_id, canonical_url);

create table if not exists image_manifest (
  raw_id text not null references raw_articles(raw_id) on delete cascade,
  image_url text not null,
  local_image_path text not null,
  image_extension text not null check (image_extension in ('jpg', 'jpeg', 'png', 'webp')),
  mime_type text,
  image_width integer,
  image_height integer,
  file_size_bytes bigint,
  sha256 text,
  download_status text not null check (download_status in ('success', 'review', 'failed')),
  is_main_image integer not null default 1 check (is_main_image in (0, 1)),
  is_placeholder integer not null default 0 check (is_placeholder in (0, 1)),
  image_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (raw_id, image_url)
);

alter table if exists image_manifest drop column if exists id;
alter table if exists image_manifest drop column if exists raw_article_id;

create table if not exists crawl_logs (
  request_id text primary key,
  raw_id text references raw_articles(raw_id) on delete set null,
  requested_url text not null,
  final_url text,
  request_datetime timestamptz not null,
  http_status integer,
  retry_count integer not null default 0,
  content_type text,
  elapsed_ms integer,
  error_type text,
  error_message text,
  crawler_version text not null,
  created_at timestamptz not null default now()
);

alter table if exists crawl_logs drop column if exists id;

create table if not exists raw_snapshots (
  id uuid primary key default gen_random_uuid(),
  snapshot_name text not null unique,
  raw_manifest_path text not null,
  image_manifest_path text,
  crawl_log_path text,
  article_count integer not null check (article_count >= 0),
  image_count integer not null default 0 check (image_count >= 0),
  source_count integer not null default 0 check (source_count >= 0),
  publish_datetime_min timestamptz,
  publish_datetime_max timestamptz,
  manifest_sha256 text,
  crawler_version text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint raw_snapshots_name_format check (snapshot_name ~ '^raw_snapshot_v\d+\.\d+_\d{8}$')
);

create table if not exists processing_runs (
  id uuid primary key default gen_random_uuid(),
  processing_version text not null,
  status text not null default 'RUNNING',
  started_by uuid references profiles(id),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  output_drive_path text,
  run_note text
);

create table if not exists processed_samples (
  sample_id text primary key,
  raw_id text not null references raw_articles(raw_id),
  processing_run_id uuid references processing_runs(id),
  raw_snapshot_id uuid references raw_snapshots(id),
  processing_version text not null,
  processing_datetime timestamptz not null,
  source_id text not null,
  source_name text not null,
  source_domain text not null,
  article_url text not null,
  final_url text,
  canonical_url_clean text not null,
  headline_raw text not null,
  headline_annotation text not null,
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
  project_category text not null references project_categories(project_category),
  project_category_status processing_status not null default 'PASS',
  publish_datetime_iso timestamptz not null,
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
  duplicate_status text check (duplicate_status in ('UNIQUE', 'REVIEW', 'DUPLICATE')),
  duplicate_type text,
  duplicate_cluster_id text,
  suspected_republication boolean not null default false,
  event_cluster_id text check (event_cluster_id is null or event_cluster_id ~ '^EVT_\d{6}_\d{5}$'),
  text_quality_status processing_status not null default 'REVIEW',
  image_quality_status processing_status not null default 'REVIEW',
  metadata_quality_status processing_status not null default 'REVIEW',
  overall_status overall_status not null default 'REVIEW',
  rejection_reason text check (rejection_reason is null or rejection_reason in (
    'R01_MISSING_HEADLINE', 'R02_INVALID_LANGUAGE', 'R03_INVALID_DATE',
    'R04_OUTSIDE_DATE_RANGE', 'R05_INVALID_PAGE', 'R06_SPONSORED_CONTENT',
    'R07_EXACT_DUPLICATE', 'R08_NEAR_DUPLICATE', 'R09_INVALID_IMAGE',
    'R10_IMAGE_ARTICLE_MISMATCH', 'R11_PAYWALL_OR_LOGIN',
    'R12_CRAWLER_EXTRACTION_ERROR', 'R13_MISSING_REQUIRED_METADATA', 'R14_OTHER'
  )),
  reviewer_id uuid references profiles(id),
  processing_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint processed_samples_sample_id_format check (sample_id ~ '^VCS\d{7}$'),
  constraint processed_samples_publish_month_format check (publish_month is null or publish_month ~ '^\d{4}-\d{2}$')
);

alter table if exists processed_samples drop column if exists id;

create unique index if not exists processed_samples_valid_canonical_unique
  on processed_samples(canonical_url_clean)
  where overall_status = 'VALID';

do $$ begin
  alter table processed_samples
    add constraint processed_samples_source_domain_fk
    foreign key (source_id, source_domain) references official_sources(source_id, source_domain);
exception when duplicate_object then null;
end $$;

create table if not exists event_clusters (
  id uuid primary key default gen_random_uuid(),
  event_cluster_id text not null unique,
  project_category text references project_categories(project_category),
  cluster_title text,
  sample_count integer not null default 0,
  leakage_risk text not null default 'unchecked',
  cluster_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ begin
  alter table processed_samples
    add constraint processed_samples_event_cluster_fk
    foreign key (event_cluster_id) references event_clusters(event_cluster_id);
exception when duplicate_object then null;
end $$;

create table if not exists annotation_batches (
  annotation_batch_id text primary key,
  processing_run_id uuid references processing_runs(id),
  raw_snapshot_id uuid references raw_snapshots(id),
  batch_status text not null default 'DRAFT' check (batch_status in ('DRAFT', 'READY', 'ASSIGNED', 'CLOSED')),
  sample_count integer not null default 0,
  drive_export_path text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_clusters_event_cluster_id_format check (event_cluster_id ~ '^EVT_\d{6}_\d{5}$')
);

create table if not exists annotation_assignments (
  id uuid primary key default gen_random_uuid(),
  annotation_batch_id text not null references annotation_batches(annotation_batch_id),
  sample_id text not null references processed_samples(sample_id),
  annotator_id uuid references profiles(id),
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'REVIEWED')),
  assigned_at timestamptz not null default now(),
  due_at timestamptz,
  submitted_at timestamptz,
  assignment_note text,
  unique (annotation_batch_id, sample_id, annotator_id)
);

create or replace view annotation_ready_view as
select
  ps.sample_id,
  ps.headline_annotation,
  aa.annotation_batch_id as batch_id,
  aa.status as annotation_status
from annotation_assignments aa
join processed_samples ps on ps.sample_id = aa.sample_id
where ps.overall_status = 'VALID';

create table if not exists annotation_drafts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references annotation_assignments(id) on delete cascade,
  sample_id text not null references processed_samples(sample_id),
  clickbait_label smallint check (clickbait_label in (0, 1)),
  HED smallint check (HED in (0, 1)),
  BST smallint check (BST in (0, 1)),
  ATT smallint check (ATT in (0, 1)),
  SLF smallint check (SLF in (0, 1)),
  FSD smallint check (FSD in (0, 1)),
  CGB smallint check (CGB in (0, 1)),
  EI smallint check (EI in (0, 1)),
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint check (confidence in (1, 2, 3)),
  needs_review smallint not null default 0 check (needs_review in (0, 1)),
  annotation_note text,
  saved_at timestamptz not null default now(),
  unique (assignment_id),
  constraint annotation_drafts_confidence_review_check check (confidence is null or confidence <> 1 or needs_review = 1)
);

create table if not exists annotation_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references annotation_assignments(id) on delete cascade,
  sample_id text not null references processed_samples(sample_id),
  clickbait_label smallint not null check (clickbait_label in (0, 1)),
  HED smallint not null default 0 check (HED in (0, 1)),
  BST smallint not null default 0 check (BST in (0, 1)),
  ATT smallint not null default 0 check (ATT in (0, 1)),
  SLF smallint not null default 0 check (SLF in (0, 1)),
  FSD smallint not null default 0 check (FSD in (0, 1)),
  CGB smallint not null default 0 check (CGB in (0, 1)),
  EI smallint not null default 0 check (EI in (0, 1)),
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint not null check (confidence in (1, 2, 3)),
  needs_review smallint not null default 0 check (needs_review in (0, 1)),
  annotation_note text,
  submitted_at timestamptz not null default now(),
  unique (assignment_id),
  constraint annotation_submissions_clickbait_evidence_check check (clickbait_label = 0 or nullif(btrim(clickbait_evidence), '') is not null),
  constraint annotation_submissions_strategy_evidence_check check (
    (HED + BST + ATT + SLF + FSD + CGB + EI) = 0
    or nullif(btrim(strategy_evidence), '') is not null
  ),
  constraint annotation_submissions_confidence_review_check check (confidence <> 1 or needs_review = 1)
);

create table if not exists qc_reviews (
  id uuid primary key default gen_random_uuid(),
  sample_id text not null references processed_samples(sample_id),
  reviewer_id uuid references profiles(id),
  qc_status text not null check (qc_status in ('PASS', 'REVIEW', 'REJECT')),
  issue_type text,
  issue_note text,
  reviewed_at timestamptz not null default now()
);

create table if not exists conflict_cases (
  id uuid primary key default gen_random_uuid(),
  sample_id text not null references processed_samples(sample_id),
  conflict_type text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'RESOLVED', 'ARCHIVED')),
  case_note text,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists adjudication_decisions (
  id uuid primary key default gen_random_uuid(),
  conflict_case_id uuid not null references conflict_cases(id) on delete cascade,
  decision_id text not null unique,
  final_clickbait_label smallint check (final_clickbait_label in (0, 1)),
  final_strategy_labels jsonb,
  final_evidence jsonb,
  decision_note text,
  decided_by uuid references profiles(id),
  decided_at timestamptz not null default now()
);

create table if not exists annotation_decision_logs (
  decision_id text primary key,
  headline_example text not null,
  disputed_labels text not null,
  final_decision text not null,
  reason text not null,
  guideline_section text,
  decision_date date not null default current_date,
  approved_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists dataset_versions (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'FROZEN', 'ARCHIVED')),
  frozen_by uuid references profiles(id),
  frozen_at timestamptz,
  dataset_path text not null,
  data_dictionary_path text,
  datasheet_path text,
  statistics_path text,
  changelog_path text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists final_dataset_records (
  version text not null references dataset_versions(version) on delete cascade,
  sample_id text not null references processed_samples(sample_id),
  source text not null,
  category text not null references project_categories(project_category),
  url text not null,
  publish_datetime timestamptz not null,
  headline_raw text not null,
  headline_clean text not null,
  lead text,
  thumbnail_url text,
  image_path text,
  crawl_datetime timestamptz not null,
  image_status text,
  duplicate_status text,
  clickbait_label smallint not null check (clickbait_label in (0, 1)),
  HED smallint not null check (HED in (0, 1)),
  BST smallint not null check (BST in (0, 1)),
  ATT smallint not null check (ATT in (0, 1)),
  SLF smallint not null check (SLF in (0, 1)),
  FSD smallint not null check (FSD in (0, 1)),
  CGB smallint not null check (CGB in (0, 1)),
  EI smallint not null check (EI in (0, 1)),
  evidence_spans text,
  annotator_id text,
  annotation_note text,
  primary key (version, sample_id)
);

create table if not exists export_jobs (
  id uuid primary key default gen_random_uuid(),
  dataset_version_id uuid references dataset_versions(id),
  export_type text not null,
  status text not null default 'QUEUED' check (status in ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
  runtime_storage_path text,
  drive_storage_path text,
  started_at timestamptz,
  completed_at timestamptz,
  job_note text,
  created_at timestamptz not null default now()
);

insert into official_sources (source_id, source_name, source_domain, final_target) values
  ('SRC01', 'VnExpress', 'vnexpress.net', 800),
  ('SRC02', 'Tuổi Trẻ Online', 'tuoitre.vn', 800),
  ('SRC03', 'Thanh Niên', 'thanhnien.vn', 800),
  ('SRC04', 'Dân Trí', 'dantri.com.vn', 800),
  ('SRC05', 'VietNamNet', 'vietnamnet.vn', 800),
  ('SRC06', 'Znews', 'znews.vn', 800),
  ('SRC07', 'Soha', 'soha.vn', 800),
  ('SRC08', '24h', '24h.com.vn', 800),
  ('SRC09', 'Kenh14', 'kenh14.vn', 800),
  ('SRC10', 'Nhân Dân', 'nhandan.vn', 800)
on conflict (source_id) do update set
  source_name = excluded.source_name,
  source_domain = excluded.source_domain,
  final_target = excluded.final_target,
  updated_at = now();

insert into project_categories (project_category, category_name, category_note) values
  ('NEWS_SOCIETY', 'Thời sự – Xã hội', 'Chính trị trong nước, xã hội, giao thông, dân sinh, địa phương'),
  ('WORLD', 'Thế giới', 'Chính trị quốc tế, xã hội quốc tế, quân sự, quan hệ quốc tế'),
  ('BUSINESS', 'Kinh doanh', 'Kinh tế, tài chính, doanh nghiệp, thị trường, chứng khoán, bất động sản'),
  ('LAW', 'Pháp luật', 'Vụ án, hình sự, tòa án, điều tra, an ninh, quy định pháp luật'),
  ('EDUCATION', 'Giáo dục', 'Trường học, tuyển sinh, thi cử, đào tạo, học sinh, sinh viên'),
  ('HEALTH', 'Sức khỏe', 'Y tế, bệnh tật, điều trị, dinh dưỡng, chăm sóc sức khỏe'),
  ('TECH_SCIENCE', 'Công nghệ – Khoa học', 'Công nghệ, AI, thiết bị số, khoa học, môi trường, khám phá'),
  ('SPORTS', 'Thể thao', 'Bóng đá và các môn thể thao khác'),
  ('ENTERTAINMENT', 'Giải trí', 'Người nổi tiếng, phim ảnh, âm nhạc, truyền hình, showbiz'),
  ('LIFESTYLE', 'Đời sống – Lifestyle', 'Giới trẻ, gia đình, du lịch, ẩm thực, thời trang, làm đẹp, quan hệ')
on conflict (project_category) do update set
  category_name = excluded.category_name,
  category_note = excluded.category_note,
  updated_at = now();

insert into category_targets (project_category, target, accepted_min, accepted_max) values
  ('NEWS_SOCIETY', 800, 720, 880),
  ('WORLD', 800, 720, 880),
  ('BUSINESS', 800, 720, 880),
  ('LAW', 800, 720, 880),
  ('EDUCATION', 800, 720, 880),
  ('HEALTH', 800, 720, 880),
  ('TECH_SCIENCE', 800, 720, 880),
  ('SPORTS', 800, 720, 880),
  ('ENTERTAINMENT', 800, 720, 880),
  ('LIFESTYLE', 800, 720, 880)
on conflict (project_category) do update set
  target = excluded.target,
  accepted_min = excluded.accepted_min,
  accepted_max = excluded.accepted_max;

insert into source_category_mappings (source_name, category_raw, project_category) values
  ('VnExpress', 'Thời sự', 'NEWS_SOCIETY'),
  ('VnExpress', 'Khoa học công nghệ', 'TECH_SCIENCE'),
  ('Tuổi Trẻ', 'Nhịp sống trẻ', 'LIFESTYLE'),
  ('Thanh Niên', 'Giới trẻ', 'LIFESTYLE'),
  ('Dân Trí', 'Xã hội', 'NEWS_SOCIETY'),
  ('VietNamNet', 'Văn hóa – Giải trí', 'ENTERTAINMENT'),
  ('Znews', 'Lifestyle', 'LIFESTYLE'),
  ('Soha', 'Sống khỏe', 'HEALTH'),
  ('24h', 'Hi-tech', 'TECH_SCIENCE'),
  ('Kenh14', 'Tek-Life', 'TECH_SCIENCE'),
  ('Kenh14', 'Học đường', 'EDUCATION'),
  ('Kenh14', 'Money.14', 'BUSINESS'),
  ('Nhân Dân', 'Y tế', 'HEALTH'),
  ('Nhân Dân', 'Khoa học – Công nghệ', 'TECH_SCIENCE')
on conflict (source_name, category_raw, project_category) do nothing;

insert into source_plan (source_id, source_name, domain, target_samples, collected_raw, valid_after_qc, owner, status) values
  ('SRC01', 'VnExpress', 'vnexpress.net', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC02', 'Tuổi Trẻ Online', 'tuoitre.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC03', 'Thanh Niên', 'thanhnien.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC04', 'Dân Trí', 'dantri.com.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC05', 'VietNamNet', 'vietnamnet.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC06', 'Znews', 'znews.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC07', 'Soha', 'soha.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC08', '24h', '24h.com.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC09', 'Kenh14', 'kenh14.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo'),
  ('SRC10', 'Nhân Dân', 'nhandan.vn', 800, 0, 0, 'Nhóm trưởng', 'Todo')
on conflict (source_id) do update set
  source_name = excluded.source_name,
  domain = excluded.domain,
  target_samples = excluded.target_samples,
  owner = excluded.owner,
  status = excluded.status;

-- Security baseline: enable RLS on every app table.
alter table profiles enable row level security;
alter table official_sources enable row level security;
alter table project_categories enable row level security;
alter table category_targets enable row level security;
alter table source_category_mappings enable row level security;
alter table monthly_collection_plan enable row level security;
alter table guideline_documents enable row level security;
alter table schema_dictionary enable row level security;
alter table member_assignments enable row level security;
alter table project_tracker enable row level security;
alter table source_plan enable row level security;
alter table issue_logs enable row level security;
alter table category_mapping_logs enable row level security;
alter table collection_batches enable row level security;
alter table raw_articles enable row level security;
alter table image_manifest enable row level security;
alter table crawl_logs enable row level security;
alter table raw_snapshots enable row level security;
alter table processing_runs enable row level security;
alter table processed_samples enable row level security;
alter table event_clusters enable row level security;
alter table annotation_batches enable row level security;
alter table annotation_assignments enable row level security;
alter table annotation_drafts enable row level security;
alter table annotation_submissions enable row level security;
alter table qc_reviews enable row level security;
alter table conflict_cases enable row level security;
alter table adjudication_decisions enable row level security;
alter table annotation_decision_logs enable row level security;
alter table dataset_versions enable row level security;
alter table final_dataset_records enable row level security;
alter table export_jobs enable row level security;

-- Public-safe reference reads. Workflow tables need stricter role policies before app writes.
do $$ begin
  create policy "anon_read_official_sources" on official_sources for select to anon using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "anon_read_project_categories" on project_categories for select to anon using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "anon_read_category_targets" on category_targets for select to anon using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "anon_read_source_category_mappings" on source_category_mappings for select to anon using (true);
exception when duplicate_object then null;
end $$;
