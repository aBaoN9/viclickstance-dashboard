begin;

create table if not exists public.system_events (
  id uuid primary key default gen_random_uuid(),
  request_id text not null,
  severity text not null check (severity in ('INFO', 'WARNING', 'ERROR')),
  area text not null,
  action text not null,
  status text not null,
  message text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  member_code text,
  batch_id text,
  raw_id text,
  sample_id text,
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists system_events_created_idx on public.system_events(created_at desc);
create index if not exists system_events_area_status_idx on public.system_events(area, status, created_at desc);
create index if not exists system_events_request_idx on public.system_events(request_id);

create table if not exists public.system_retry_jobs (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  job_type text not null check (job_type in ('COLLECTION_RAW_DRIVE', 'ANNOTATION_DRIVE')),
  entity_id text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING' check (status in ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
  revision integer not null default 1 check (revision >= 1),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 6 check (max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.system_retry_jobs
  add column if not exists revision integer not null default 1 check (revision >= 1);

create index if not exists system_retry_jobs_due_idx on public.system_retry_jobs(status, next_attempt_at);
create index if not exists system_retry_jobs_type_idx on public.system_retry_jobs(job_type, status, updated_at desc);

create table if not exists public.system_daily_snapshots (
  snapshot_date date primary key,
  metrics jsonb not null,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.viclick_enqueue_retry_job(
  p_job_type text,
  p_entity_id text,
  p_payload jsonb default '{}'::jsonb,
  p_error text default null
)
returns public.system_retry_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  queued_job public.system_retry_jobs;
begin
  if p_job_type not in ('COLLECTION_RAW_DRIVE', 'ANNOTATION_DRIVE') then
    raise exception 'Unsupported retry job type: %', p_job_type;
  end if;

  insert into public.system_retry_jobs as existing_job (
    dedupe_key,
    job_type,
    entity_id,
    payload,
    status,
    attempts,
    next_attempt_at,
    locked_at,
    last_error,
    completed_at,
    updated_at
  ) values (
    p_job_type || ':' || p_entity_id,
    p_job_type,
    p_entity_id,
    coalesce(p_payload, '{}'::jsonb),
    'PENDING',
    0,
    now(),
    null,
    left(p_error, 1200),
    null,
    now()
  )
  on conflict (dedupe_key) do update
  set payload = excluded.payload,
      status = case
        when existing_job.status in ('PENDING', 'RUNNING') then 'PENDING'
        else 'PENDING'
      end,
      revision = existing_job.revision + 1,
      attempts = case
        when existing_job.status in ('PENDING', 'RUNNING') then existing_job.attempts
        else 0
      end,
      next_attempt_at = case
        when existing_job.status in ('PENDING', 'RUNNING') then least(existing_job.next_attempt_at, now())
        else now()
      end,
      locked_at = null,
      last_error = excluded.last_error,
      completed_at = null,
      updated_at = now()
  returning * into queued_job;

  return queued_job;
end;
$$;

create or replace function public.viclick_claim_retry_jobs(p_limit integer default 5)
returns setof public.system_retry_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with due_jobs as (
    select job.id
    from public.system_retry_jobs job
    where job.attempts < job.max_attempts
      and (
        (job.status in ('PENDING', 'FAILED') and job.next_attempt_at <= now())
        or (job.status = 'RUNNING' and job.locked_at < now() - interval '15 minutes')
      )
    order by job.next_attempt_at, job.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 5), 20))
  )
  update public.system_retry_jobs job
  set status = 'RUNNING',
      attempts = job.attempts + 1,
      locked_at = now(),
      updated_at = now()
  from due_jobs
  where job.id = due_jobs.id
  returning job.*;
end;
$$;

alter table public.system_events enable row level security;
alter table public.system_retry_jobs enable row level security;
alter table public.system_daily_snapshots enable row level security;

revoke all on public.system_events from public, anon, authenticated;
revoke all on public.system_retry_jobs from public, anon, authenticated;
revoke all on public.system_daily_snapshots from public, anon, authenticated;
revoke all on function public.viclick_enqueue_retry_job(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.viclick_claim_retry_jobs(integer) from public, anon, authenticated;

grant all privileges on public.system_events to service_role;
grant all privileges on public.system_retry_jobs to service_role;
grant all privileges on public.system_daily_snapshots to service_role;
grant execute on function public.viclick_enqueue_retry_job(text, text, jsonb, text) to service_role;
grant execute on function public.viclick_claim_retry_jobs(integer) to service_role;

commit;
