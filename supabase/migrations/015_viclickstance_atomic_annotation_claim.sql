begin;

create or replace function public.viclick_required_annotators(sample_id text)
returns integer
language plpgsql
immutable
strict
as $$
declare
  hash_value bigint := 2166136261;
  signed_hash bigint;
  char_index integer;
begin
  for char_index in 1..char_length(sample_id) loop
    hash_value := ((hash_value # ascii(substr(sample_id, char_index, 1))) * 16777619) % 4294967296;
  end loop;

  signed_hash := case
    when hash_value >= 2147483648 then hash_value - 4294967296
    else hash_value
  end;

  return case when abs(signed_hash) % 5 = 0 then 3 else 2 end;
end;
$$;

create or replace function public.viclick_claim_random_annotation(
  p_profile_id uuid,
  p_profile_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_assignment_id uuid;
  selected_sample_id text;
  selected_required integer;
  created_assignment_id uuid;
  current_batch_id text := 'ANN_RANDOM_' || to_char((now() at time zone 'UTC')::date, 'YYYYMMDD');
  annotator_code text := case
    when upper(left(coalesce(p_profile_name, ''), 3)) ~ '^A[0-9]{2}$' then upper(left(p_profile_name, 3))
    else 'Axx'
  end;
begin
  if not exists (
    select 1
    from public.profiles
    where id = p_profile_id
      and role = 'ANNOTATION_MEMBER'
      and is_active = true
  ) then
    return jsonb_build_object('success', false, 'message', 'Tài khoản gán nhãn chưa tồn tại hoặc đang bị khóa.');
  end if;

  perform pg_advisory_xact_lock(hashtext('viclickstance:annotation:claim-random'));

  select assignment.id
  into current_assignment_id
  from public.annotation_assignments assignment
  join public.processed_samples sample on sample.sample_id = assignment.sample_id
  where assignment.annotator_id = p_profile_id
    and assignment.status not in ('SUBMITTED', 'REVIEWED')
    and sample.overall_status = 'VALID'
  order by assignment.assigned_at desc, assignment.id desc
  limit 1;

  if current_assignment_id is not null then
    return jsonb_build_object('success', true, 'assignment_id', current_assignment_id, 'reused', true, 'message', 'Đã mở lại mẫu đang làm.');
  end if;

  select sample.sample_id, public.viclick_required_annotators(sample.sample_id)
  into selected_sample_id, selected_required
  from public.processed_samples sample
  where sample.overall_status = 'VALID'
    and not exists (
      select 1 from public.annotation_assignments own_assignment
      where own_assignment.sample_id = sample.sample_id and own_assignment.annotator_id = p_profile_id
    )
    and (
      select count(*) from public.annotation_assignments sample_assignment
      where sample_assignment.sample_id = sample.sample_id
    ) < public.viclick_required_annotators(sample.sample_id)
  order by
    (select count(*) from public.annotation_assignments sample_assignment where sample_assignment.sample_id = sample.sample_id) desc,
    random()
  limit 1;

  if selected_sample_id is null then
    return jsonb_build_object('success', false, 'message', 'Hiện chưa còn mẫu ngẫu nhiên cần thêm annotator.');
  end if;

  insert into public.annotation_batches (annotation_batch_id, batch_status, created_by, updated_at)
  values (current_batch_id, 'ASSIGNED', p_profile_id, now())
  on conflict (annotation_batch_id) do update
  set batch_status = 'ASSIGNED', updated_at = excluded.updated_at;

  insert into public.annotation_assignments (annotation_batch_id, sample_id, annotator_id, status, assignment_note)
  values (current_batch_id, selected_sample_id, p_profile_id, 'IN_PROGRESS', 'random_claim=' || annotator_code || '; required_annotators=' || selected_required)
  returning id into created_assignment_id;

  return jsonb_build_object('success', true, 'assignment_id', created_assignment_id, 'reused', false, 'message', 'Đã lấy một headline ngẫu nhiên.');
end;
$$;

revoke all on function public.viclick_required_annotators(text) from public;
revoke all on function public.viclick_claim_random_annotation(uuid, text) from public;
grant execute on function public.viclick_required_annotators(text) to service_role;
grant execute on function public.viclick_claim_random_annotation(uuid, text) to service_role;

commit;
