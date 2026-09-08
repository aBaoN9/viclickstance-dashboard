begin;

create table if not exists public.collection_correction_requests (
  id uuid primary key default gen_random_uuid(),
  raw_id text not null references public.raw_articles(raw_id) on delete restrict,
  processing_run_id uuid not null references public.processing_runs(id) on delete restrict,
  collection_batch_id text not null references public.collection_batches(crawl_batch_id) on delete restrict,
  sample_id text references public.processed_samples(sample_id) on delete set null,
  source_snapshot_id uuid references public.raw_snapshots(id) on delete set null,
  requested_by uuid references public.profiles(id) on delete set null,
  requested_by_code text,
  issue_type text not null default 'REVIEW_DATA' check (issue_type in ('REVIEW_DATA', 'ARTICLE', 'IMAGE', 'TEXT', 'METADATA', 'OTHER')),
  reason text not null check (char_length(trim(reason)) >= 3),
  status text not null default 'REQUESTED' check (status in ('REQUESTED', 'APPROVED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CANCELLED')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  replacement_collection_batch_id text references public.collection_batches(crawl_batch_id) on delete set null,
  replacement_raw_id text references public.raw_articles(raw_id) on delete set null,
  replacement_snapshot_id uuid references public.raw_snapshots(id) on delete set null,
  replacement_processing_run_id uuid references public.processing_runs(id) on delete set null,
  source_state jsonb not null default '{}'::jsonb,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collection_correction_replacement_diff check (replacement_raw_id is null or replacement_raw_id <> raw_id)
);

create unique index if not exists collection_correction_active_raw_uidx
  on public.collection_correction_requests(raw_id)
  where status in ('REQUESTED', 'APPROVED', 'IN_PROGRESS');

create index if not exists collection_correction_status_idx
  on public.collection_correction_requests(status, created_at desc);

create index if not exists collection_correction_batch_idx
  on public.collection_correction_requests(collection_batch_id, status, created_at desc);

create or replace function public.viclick_create_correction_batch(p_request_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  correction public.collection_correction_requests%rowtype;
  source_batch public.collection_batches%rowtype;
  assigned_max integer;
  raw_max integer;
  next_sequence integer;
  next_batch_id text;
begin
  select * into correction
  from public.collection_correction_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Correction request not found';
  end if;
  if correction.replacement_collection_batch_id is not null then
    return correction.replacement_collection_batch_id;
  end if;
  if correction.status <> 'REQUESTED' then
    raise exception 'Correction request is not waiting for approval';
  end if;

  select * into source_batch
  from public.collection_batches
  where crawl_batch_id = correction.collection_batch_id;
  if not found then
    raise exception 'Source collection batch not found';
  end if;

  perform pg_advisory_xact_lock(hashtext(source_batch.source_id || ':' || source_batch.batch_month));

  select coalesce(max(range_end), 0) into assigned_max
  from public.collection_batches
  where source_id = source_batch.source_id
    and batch_month = source_batch.batch_month;

  select coalesce(max(substring(raw_id from '(\d{5})$')::integer), 0) into raw_max
  from public.raw_articles
  where source_id = source_batch.source_id
    and raw_id like 'VCS_' || source_batch.source_id || '_' || replace(source_batch.batch_month, '-', '') || '_%';

  next_sequence := greatest(assigned_max, raw_max) + 1;
  next_batch_id := 'CORR_' || source_batch.source_id || '_' || replace(source_batch.batch_month, '-', '') || '_' || upper(substr(replace(p_request_id::text, '-', ''), 1, 8));

  insert into public.collection_batches (
    crawl_batch_id, project_batch_id, source_id, batch_month, project_category,
    target_count, next_sequence, assignee_code, status, range_start, range_end, batch_note
  ) values (
    next_batch_id, source_batch.project_batch_id, source_batch.source_id, source_batch.batch_month, source_batch.project_category,
    1, next_sequence, source_batch.assignee_code, 'OPEN', next_sequence, next_sequence,
    'correction_request=' || p_request_id || '; replaces_raw=' || correction.raw_id || '; source_batch=' || source_batch.crawl_batch_id
  );

  update public.collection_correction_requests
  set replacement_collection_batch_id = next_batch_id,
      updated_at = now()
  where id = p_request_id;

  return next_batch_id;
end;
$$;

alter table public.collection_correction_requests enable row level security;

revoke all on public.collection_correction_requests from public, anon, authenticated;
grant all privileges on public.collection_correction_requests to service_role;
revoke all on function public.viclick_create_correction_batch(uuid) from public, anon, authenticated;
grant execute on function public.viclick_create_correction_batch(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
