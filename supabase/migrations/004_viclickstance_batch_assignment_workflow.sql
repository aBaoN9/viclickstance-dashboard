-- ViClickStance batch assignment workflow.
-- Adds a management layer above collection_batches without changing guide-owned dataset fields.

begin;

create table if not exists public.project_batches (
  id uuid primary key default gen_random_uuid(),
  project_batch_code text not null unique,
  batch_title text not null,
  target_count integer not null check (target_count > 0),
  source_ids text[] not null,
  category_codes text[] not null,
  month_start text not null check (month_start ~ '^\d{4}-\d{2}$'),
  month_end text not null check (month_end ~ '^\d{4}-\d{2}$'),
  deadline date not null,
  status text not null default 'ASSIGNED' check (status in ('DRAFT', 'ASSIGNED', 'COLLECTING', 'PROCESSING', 'ANNOTATING', 'QC', 'DONE', 'CANCELLED')),
  created_by uuid references public.profiles(id),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.batch_stage_assignments (
  id uuid primary key default gen_random_uuid(),
  project_batch_id uuid not null references public.project_batches(id) on delete cascade,
  stage text not null check (stage in ('COLLECTION', 'PROCESSING', 'ANNOTATION')),
  member_code text not null,
  member_profile_id uuid references public.profiles(id),
  range_start integer not null check (range_start > 0),
  range_end integer not null check (range_end >= range_start),
  target_count integer generated always as (range_end - range_start + 1) stored,
  status text not null default 'ASSIGNED' check (status in ('ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'DONE', 'BLOCKED', 'CANCELLED')),
  due_date date not null,
  folder_path text not null,
  file_manifest jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_batch_id, stage, member_code)
);

alter table if exists public.collection_batches
  add column if not exists project_batch_id uuid references public.project_batches(id) on delete set null,
  add column if not exists range_start integer,
  add column if not exists range_end integer;

create index if not exists project_batches_created_at_idx on public.project_batches(created_at desc);
create index if not exists batch_stage_assignments_project_stage_idx on public.batch_stage_assignments(project_batch_id, stage);
create index if not exists batch_stage_assignments_member_idx on public.batch_stage_assignments(member_code, stage, status);
create index if not exists collection_batches_project_batch_idx on public.collection_batches(project_batch_id);

alter table public.project_batches enable row level security;
alter table public.batch_stage_assignments enable row level security;

grant select on public.project_batches to authenticated;
grant select on public.batch_stage_assignments to authenticated;
grant all privileges on public.project_batches to service_role;
grant all privileges on public.batch_stage_assignments to service_role;

do $$ begin
  create policy "authenticated_read_project_batches"
  on public.project_batches for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "authenticated_read_batch_stage_assignments"
  on public.batch_stage_assignments for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

commit;
