-- ViClickStance partial handoff and annotation-ready pool.
-- Self-contained patch: creates missing processing foundation objects when the live DB is behind local migrations.

begin;

create extension if not exists pgcrypto;

create table if not exists public.raw_snapshots (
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
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.processing_runs (
  id uuid primary key default gen_random_uuid(),
  processing_version text not null,
  status text not null default 'RUNNING',
  started_by uuid references public.profiles(id),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  output_drive_path text,
  run_note text
);

alter table if exists public.raw_snapshots
  drop constraint if exists raw_snapshots_name_format;

alter table if exists public.raw_snapshots
  add constraint raw_snapshots_name_format
  check (snapshot_name ~ '^raw_snapshot_v\d+\.\d+_\d{8}(_R\d{2,4})?$');

alter table if exists public.processing_runs
  add column if not exists run_code text,
  add column if not exists collection_batch_id text references public.collection_batches(crawl_batch_id) on delete set null,
  add column if not exists raw_snapshot_id uuid references public.raw_snapshots(id) on delete set null,
  add column if not exists handoff_type text check (handoff_type in ('PARTIAL', 'FINAL')),
  add column if not exists run_sequence integer check (run_sequence > 0),
  add column if not exists input_count integer not null default 0 check (input_count >= 0),
  add column if not exists assigned_processor_code text,
  add column if not exists submitted_by uuid references public.profiles(id),
  add column if not exists submitted_at timestamptz;

alter table if exists public.processed_samples
  add column if not exists processing_run_id uuid references public.processing_runs(id),
  add column if not exists raw_snapshot_id uuid references public.raw_snapshots(id);

create unique index if not exists processing_runs_run_code_uidx
  on public.processing_runs(run_code)
  where run_code is not null;

create index if not exists processing_runs_collection_batch_idx
  on public.processing_runs(collection_batch_id, run_sequence);

create index if not exists processing_runs_assignee_idx
  on public.processing_runs(assigned_processor_code, status);

create table if not exists public.processing_run_raw_items (
  processing_run_id uuid not null references public.processing_runs(id) on delete cascade,
  raw_id text not null references public.raw_articles(raw_id) on delete restrict,
  collection_batch_id text not null references public.collection_batches(crawl_batch_id) on delete restrict,
  ordinal integer not null check (ordinal > 0),
  item_status text not null default 'READY' check (item_status in ('READY', 'PROCESSING', 'PROCESSED', 'REVIEW', 'REJECTED')),
  created_at timestamptz not null default now(),
  primary key (processing_run_id, raw_id),
  unique (raw_id)
);

create index if not exists processing_run_raw_items_batch_idx
  on public.processing_run_raw_items(collection_batch_id);

create index if not exists processing_run_raw_items_status_idx
  on public.processing_run_raw_items(processing_run_id, item_status);

create or replace view public.annotation_ready_pool as
select
  ps.sample_id,
  ps.raw_id,
  ps.processing_run_id,
  pr.run_code,
  pr.collection_batch_id,
  ps.source_id,
  ps.project_category,
  ps.publish_month,
  ps.event_cluster_id,
  ps.headline_annotation,
  ps.overall_status,
  ps.updated_at
from public.processed_samples ps
left join public.processing_runs pr on pr.id = ps.processing_run_id
where ps.overall_status = 'VALID';

alter table public.raw_snapshots enable row level security;
alter table public.processing_runs enable row level security;
alter table public.processing_run_raw_items enable row level security;

grant select on public.raw_snapshots to authenticated;
grant select on public.processing_runs to authenticated;
grant select on public.processing_run_raw_items to authenticated;
grant select on public.annotation_ready_pool to authenticated;
grant all privileges on public.raw_snapshots to service_role;
grant all privileges on public.processing_runs to service_role;
grant all privileges on public.processing_run_raw_items to service_role;
grant all privileges on public.annotation_ready_pool to service_role;

do $$ begin
  create policy "authenticated_read_raw_snapshots"
  on public.raw_snapshots
  for select to authenticated
  using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_processing_runs"
  on public.processing_runs
  for select to authenticated
  using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_processing_run_raw_items"
  on public.processing_run_raw_items
  for select to authenticated
  using (true);
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';

commit;
