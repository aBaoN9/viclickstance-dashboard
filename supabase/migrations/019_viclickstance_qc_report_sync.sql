begin;

create table if not exists public.qc_report_sync_state (
  id boolean primary key default true check (id),
  revision bigint not null default 0,
  synced_revision bigint not null default 0,
  pending_count integer not null default 0,
  status text not null default 'SUCCESS' check (status in ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED')),
  due_at timestamptz,
  locked_at timestamptz,
  locked_revision bigint,
  attempts integer not null default 0,
  last_error text,
  last_synced_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.qc_report_sync_state (id, revision, pending_count, status, due_at)
values (true, 1, 1, 'PENDING', now())
on conflict (id) do nothing;

create or replace function public.viclick_mark_qc_reports_dirty()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.qc_report_sync_state
  set revision = revision + 1,
      pending_count = pending_count + 1,
      status = case when status = 'RUNNING' then status else 'PENDING' end,
      due_at = case
        when pending_count + 1 >= 20 then now()
        when revision = synced_revision then now() + interval '10 minutes'
        else least(coalesce(due_at, now() + interval '10 minutes'), now() + interval '10 minutes')
      end,
      attempts = case when status = 'RUNNING' then attempts else 0 end,
      last_error = case when status = 'RUNNING' then last_error else null end,
      updated_at = now()
  where id = true;
  return null;
end;
$$;

create trigger viclick_qc_decision_dirty
after insert on public.adjudication_decisions
for each row execute function public.viclick_mark_qc_reports_dirty();

create trigger viclick_qc_review_dirty
after insert on public.qc_reviews
for each row
execute function public.viclick_mark_qc_reports_dirty();

create or replace function public.viclick_claim_qc_report_sync(p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_state public.qc_report_sync_state;
begin
  select * into current_state from public.qc_report_sync_state where id = true for update;
  if current_state.status = 'RUNNING' and current_state.locked_at > now() - interval '10 minutes' then
    return null;
  end if;
  if not p_force and (
    current_state.revision <= current_state.synced_revision
    or current_state.due_at is null
    or current_state.due_at > now()
    or (current_state.status = 'FAILED' and current_state.attempts >= 6)
  ) then
    return null;
  end if;

  update public.qc_report_sync_state
  set status = 'RUNNING',
      locked_revision = revision,
      locked_at = now(),
      attempts = case when p_force then 1 else attempts + 1 end,
      updated_at = now()
  where id = true
  returning * into current_state;
  return to_jsonb(current_state);
end;
$$;

create or replace function public.viclick_complete_qc_report_sync(p_revision bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_state public.qc_report_sync_state;
begin
  update public.qc_report_sync_state
  set synced_revision = greatest(synced_revision, p_revision),
      pending_count = greatest(0, revision - p_revision)::integer,
      status = case when revision > p_revision then 'PENDING' else 'SUCCESS' end,
      due_at = case
        when revision = p_revision then null
        when revision - p_revision >= 20 then now()
        else now() + interval '10 minutes'
      end,
      locked_at = null,
      locked_revision = null,
      attempts = 0,
      last_error = null,
      last_synced_at = now(),
      updated_at = now()
  where id = true and status = 'RUNNING' and locked_revision = p_revision
  returning * into current_state;
  return to_jsonb(current_state);
end;
$$;

create or replace function public.viclick_fail_qc_report_sync(p_revision bigint, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_state public.qc_report_sync_state;
begin
  update public.qc_report_sync_state
  set status = case when revision > p_revision then 'PENDING' else 'FAILED' end,
      due_at = case
        when revision > p_revision then now() + interval '5 minutes'
        when attempts >= 6 then null
        else now() + make_interval(mins => least(60, power(2, attempts)::integer))
      end,
      locked_at = null,
      locked_revision = null,
      attempts = case when revision > p_revision then 0 else attempts end,
      last_error = left(p_error, 1200),
      updated_at = now()
  where id = true and status = 'RUNNING' and locked_revision = p_revision
  returning * into current_state;
  return to_jsonb(current_state);
end;
$$;

alter table public.qc_report_sync_state enable row level security;
revoke all on public.qc_report_sync_state from public, anon, authenticated;
revoke all on function public.viclick_mark_qc_reports_dirty() from public, anon, authenticated;
revoke all on function public.viclick_claim_qc_report_sync(boolean) from public, anon, authenticated;
revoke all on function public.viclick_complete_qc_report_sync(bigint) from public, anon, authenticated;
revoke all on function public.viclick_fail_qc_report_sync(bigint, text) from public, anon, authenticated;
grant all privileges on public.qc_report_sync_state to service_role;
grant execute on function public.viclick_claim_qc_report_sync(boolean) to service_role;
grant execute on function public.viclick_complete_qc_report_sync(bigint) to service_role;
grant execute on function public.viclick_fail_qc_report_sync(bigint, text) to service_role;

commit;
