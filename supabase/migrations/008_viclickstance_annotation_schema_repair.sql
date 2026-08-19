-- ViClickStance annotation schema repair.
-- Run once in Supabase SQL Editor when annotation_submissions reports missing ATT/SLF/FSD/CGB/EI columns.

begin;

create extension if not exists pgcrypto;

create table if not exists public.annotation_batches (
  annotation_batch_id text primary key,
  processing_run_id uuid references public.processing_runs(id) on delete set null,
  batch_status text not null default 'DRAFT' check (batch_status in ('DRAFT', 'READY', 'ASSIGNED', 'CLOSED')),
  sample_count integer not null default 0 check (sample_count >= 0),
  drive_export_path text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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
  saved_at timestamptz not null default now(),
  unique (assignment_id)
);

alter table public.annotation_drafts
  add column if not exists clickbait_label smallint,
  add column if not exists hed smallint default 0,
  add column if not exists bst smallint default 0,
  add column if not exists att smallint default 0,
  add column if not exists slf smallint default 0,
  add column if not exists fsd smallint default 0,
  add column if not exists cgb smallint default 0,
  add column if not exists ei smallint default 0,
  add column if not exists clickbait_evidence text,
  add column if not exists strategy_evidence text,
  add column if not exists confidence smallint,
  add column if not exists needs_review smallint not null default 0,
  add column if not exists annotation_note text;

create table if not exists public.annotation_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.annotation_assignments(id) on delete cascade,
  sample_id text not null references public.processed_samples(sample_id) on delete cascade,
  submitted_at timestamptz not null default now(),
  unique (assignment_id)
);

alter table public.annotation_submissions
  add column if not exists clickbait_label smallint,
  add column if not exists hed smallint not null default 0,
  add column if not exists bst smallint not null default 0,
  add column if not exists att smallint not null default 0,
  add column if not exists slf smallint not null default 0,
  add column if not exists fsd smallint not null default 0,
  add column if not exists cgb smallint not null default 0,
  add column if not exists ei smallint not null default 0,
  add column if not exists clickbait_evidence text,
  add column if not exists strategy_evidence text,
  add column if not exists confidence smallint,
  add column if not exists needs_review smallint not null default 0,
  add column if not exists annotation_note text;

alter table public.annotation_drafts
  drop constraint if exists annotation_drafts_clickbait_label_check,
  drop constraint if exists annotation_drafts_confidence_check,
  drop constraint if exists annotation_drafts_needs_review_check,
  drop constraint if exists annotation_drafts_confidence_review_check;

alter table public.annotation_drafts
  add constraint annotation_drafts_clickbait_label_check check (clickbait_label is null or clickbait_label in (0, 1)),
  add constraint annotation_drafts_confidence_check check (confidence is null or confidence in (1, 2, 3)),
  add constraint annotation_drafts_needs_review_check check (needs_review in (0, 1)),
  add constraint annotation_drafts_confidence_review_check check (confidence is null or confidence <> 1 or needs_review = 1);

alter table public.annotation_submissions
  drop constraint if exists annotation_submissions_clickbait_label_check,
  drop constraint if exists annotation_submissions_confidence_check,
  drop constraint if exists annotation_submissions_needs_review_check,
  drop constraint if exists annotation_submissions_clickbait_evidence_check,
  drop constraint if exists annotation_submissions_strategy_evidence_check,
  drop constraint if exists annotation_submissions_confidence_review_check;

alter table public.annotation_submissions
  alter column clickbait_label set not null,
  alter column confidence set not null,
  add constraint annotation_submissions_clickbait_label_check check (clickbait_label in (0, 1)),
  add constraint annotation_submissions_confidence_check check (confidence in (1, 2, 3)),
  add constraint annotation_submissions_needs_review_check check (needs_review in (0, 1)),
  add constraint annotation_submissions_clickbait_evidence_check check (clickbait_label = 0 or nullif(btrim(clickbait_evidence), '') is not null),
  add constraint annotation_submissions_strategy_evidence_check check ((hed + bst + att + slf + fsd + cgb + ei) = 0 or nullif(btrim(strategy_evidence), '') is not null),
  add constraint annotation_submissions_confidence_review_check check (confidence <> 1 or needs_review = 1);

create index if not exists annotation_assignments_annotator_status_idx on public.annotation_assignments(annotator_id, status);
create index if not exists annotation_assignments_sample_idx on public.annotation_assignments(sample_id);
create index if not exists annotation_submissions_sample_idx on public.annotation_submissions(sample_id);

create or replace view public.annotation_ready_view as
select
  ps.sample_id,
  ps.headline_annotation,
  aa.annotation_batch_id as batch_id,
  aa.annotator_id,
  aa.status as assignment_status
from public.processed_samples ps
left join public.annotation_assignments aa on aa.sample_id = ps.sample_id
where ps.overall_status = 'VALID';

grant all privileges on public.annotation_batches to authenticated, service_role;
grant all privileges on public.annotation_assignments to authenticated, service_role;
grant all privileges on public.annotation_drafts to authenticated, service_role;
grant all privileges on public.annotation_submissions to authenticated, service_role;
grant select on public.annotation_ready_view to authenticated, service_role;

commit;
