-- ViClickStance annotation workflow repair.
-- Creates annotation tables used by the web annotation workspace.

begin;

create extension if not exists pgcrypto;

create table if not exists public.annotation_batches (
  annotation_batch_id text primary key,
  processing_run_id uuid references public.processing_runs(id) on delete set null,
  raw_snapshot_id uuid references public.raw_snapshots(id) on delete set null,
  batch_status text not null default 'DRAFT' check (batch_status in ('DRAFT', 'READY', 'ASSIGNED', 'CLOSED')),
  sample_count integer not null default 0 check (sample_count >= 0),
  drive_export_path text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.annotation_batches
  drop constraint if exists event_clusters_event_cluster_id_format;

create table if not exists public.annotation_assignments (
  id uuid primary key default gen_random_uuid(),
  annotation_batch_id text not null references public.annotation_batches(annotation_batch_id) on delete cascade,
  sample_id text not null references public.processed_samples(sample_id) on delete cascade,
  annotator_id uuid references public.profiles(id) on delete set null,
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'REVIEWED')),
  assigned_at timestamptz not null default now(),
  due_at timestamptz,
  submitted_at timestamptz,
  assignment_note text,
  unique (annotation_batch_id, sample_id, annotator_id)
);

create table if not exists public.annotation_drafts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.annotation_assignments(id) on delete cascade,
  sample_id text not null references public.processed_samples(sample_id) on delete cascade,
  clickbait_label smallint check (clickbait_label in (0, 1)),
  hed smallint check (hed in (0, 1)),
  bst smallint check (bst in (0, 1)),
  att smallint check (att in (0, 1)),
  slf smallint check (slf in (0, 1)),
  fsd smallint check (fsd in (0, 1)),
  cgb smallint check (cgb in (0, 1)),
  ei smallint check (ei in (0, 1)),
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint check (confidence in (1, 2, 3)),
  needs_review smallint not null default 0 check (needs_review in (0, 1)),
  annotation_note text,
  saved_at timestamptz not null default now(),
  unique (assignment_id),
  constraint annotation_drafts_confidence_review_check check (confidence is null or confidence <> 1 or needs_review = 1)
);

create table if not exists public.annotation_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.annotation_assignments(id) on delete cascade,
  sample_id text not null references public.processed_samples(sample_id) on delete cascade,
  clickbait_label smallint not null check (clickbait_label in (0, 1)),
  hed smallint not null default 0 check (hed in (0, 1)),
  bst smallint not null default 0 check (bst in (0, 1)),
  att smallint not null default 0 check (att in (0, 1)),
  slf smallint not null default 0 check (slf in (0, 1)),
  fsd smallint not null default 0 check (fsd in (0, 1)),
  cgb smallint not null default 0 check (cgb in (0, 1)),
  ei smallint not null default 0 check (ei in (0, 1)),
  clickbait_evidence text,
  strategy_evidence text,
  confidence smallint not null check (confidence in (1, 2, 3)),
  needs_review smallint not null default 0 check (needs_review in (0, 1)),
  annotation_note text,
  submitted_at timestamptz not null default now(),
  unique (assignment_id),
  constraint annotation_submissions_clickbait_evidence_check check (clickbait_label = 0 or nullif(btrim(clickbait_evidence), '') is not null),
  constraint annotation_submissions_strategy_evidence_check check ((hed + bst + att + slf + fsd + cgb + ei) = 0 or nullif(btrim(strategy_evidence), '') is not null),
  constraint annotation_submissions_confidence_review_check check (confidence <> 1 or needs_review = 1)
);

create index if not exists annotation_assignments_annotator_status_idx on public.annotation_assignments(annotator_id, status);
create index if not exists annotation_assignments_sample_idx on public.annotation_assignments(sample_id);
create index if not exists annotation_submissions_sample_idx on public.annotation_submissions(sample_id);

create or replace view public.annotation_ready_view as
select
  ps.sample_id,
  ps.headline_annotation,
  aa.annotation_batch_id as batch_id,
  aa.status as annotation_status
from public.annotation_assignments aa
join public.processed_samples ps on ps.sample_id = aa.sample_id
where ps.overall_status = 'VALID';

alter table public.annotation_batches enable row level security;
alter table public.annotation_assignments enable row level security;
alter table public.annotation_drafts enable row level security;
alter table public.annotation_submissions enable row level security;

grant select on public.annotation_batches to authenticated;
grant select on public.annotation_assignments to authenticated;
grant select on public.annotation_drafts to authenticated;
grant select on public.annotation_submissions to authenticated;
grant select on public.annotation_ready_view to authenticated;
grant all privileges on public.annotation_batches to service_role;
grant all privileges on public.annotation_assignments to service_role;
grant all privileges on public.annotation_drafts to service_role;
grant all privileges on public.annotation_submissions to service_role;
grant all privileges on public.annotation_ready_view to service_role;

do $$ begin
  create policy "authenticated_read_annotation_batches" on public.annotation_batches for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_annotation_assignments" on public.annotation_assignments for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_annotation_drafts" on public.annotation_drafts for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_annotation_submissions" on public.annotation_submissions for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';

commit;
