-- ViClickStance QC/final schema repair.
-- Run once in Supabase SQL Editor when final export reports missing final_dataset_records/dataset_versions/export_jobs.

begin;

create extension if not exists pgcrypto;

create table if not exists public.qc_reviews (
  id uuid primary key default gen_random_uuid(),
  sample_id text not null references public.processed_samples(sample_id),
  reviewer_id uuid references public.profiles(id),
  qc_status text not null check (qc_status in ('PASS', 'REVIEW', 'REJECT')),
  issue_type text,
  issue_note text,
  reviewed_at timestamptz not null default now()
);

create table if not exists public.conflict_cases (
  id uuid primary key default gen_random_uuid(),
  sample_id text not null references public.processed_samples(sample_id),
  conflict_type text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'RESOLVED', 'ARCHIVED')),
  case_note text,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.adjudication_decisions (
  id uuid primary key default gen_random_uuid(),
  conflict_case_id uuid not null references public.conflict_cases(id) on delete cascade,
  decision_id text not null unique,
  final_clickbait_label smallint check (final_clickbait_label in (0, 1)),
  final_strategy_labels jsonb,
  final_evidence jsonb,
  decision_note text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz not null default now()
);

create table if not exists public.dataset_versions (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'FROZEN', 'ARCHIVED')),
  frozen_by uuid references public.profiles(id),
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

create table if not exists public.final_dataset_records (
  version text not null references public.dataset_versions(version) on delete cascade,
  sample_id text not null references public.processed_samples(sample_id),
  source text not null,
  category text not null references public.project_categories(project_category),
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
  hed smallint not null default 0 check (hed in (0, 1)),
  bst smallint not null default 0 check (bst in (0, 1)),
  att smallint not null default 0 check (att in (0, 1)),
  slf smallint not null default 0 check (slf in (0, 1)),
  fsd smallint not null default 0 check (fsd in (0, 1)),
  cgb smallint not null default 0 check (cgb in (0, 1)),
  ei smallint not null default 0 check (ei in (0, 1)),
  evidence_spans text,
  annotator_id text,
  annotation_note text,
  primary key (version, sample_id)
);

create table if not exists public.export_jobs (
  id uuid primary key default gen_random_uuid(),
  dataset_version_id uuid references public.dataset_versions(id),
  export_type text not null,
  status text not null default 'QUEUED' check (status in ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
  runtime_storage_path text,
  drive_storage_path text,
  started_at timestamptz,
  completed_at timestamptz,
  job_note text,
  created_at timestamptz not null default now()
);

create index if not exists qc_reviews_sample_idx on public.qc_reviews(sample_id, reviewed_at desc);
create index if not exists conflict_cases_sample_status_idx on public.conflict_cases(sample_id, status);
create index if not exists final_dataset_records_version_idx on public.final_dataset_records(version);

grant all privileges on public.qc_reviews to authenticated, service_role;
grant all privileges on public.conflict_cases to authenticated, service_role;
grant all privileges on public.adjudication_decisions to authenticated, service_role;
grant all privileges on public.dataset_versions to authenticated, service_role;
grant all privileges on public.final_dataset_records to authenticated, service_role;
grant all privileges on public.export_jobs to authenticated, service_role;

commit;
