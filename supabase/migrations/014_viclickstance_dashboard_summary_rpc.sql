-- Aggregate dashboard metrics inside Postgres so Vercel does not download and
-- regroup the full workflow tables for every dashboard refresh.

begin;

create index if not exists dashboard_raw_articles_batch_idx
  on public.raw_articles(crawl_batch_id);

create index if not exists dashboard_processed_samples_raw_idx
  on public.processed_samples(raw_id);

create index if not exists dashboard_processing_runs_batch_idx
  on public.processing_runs(collection_batch_id);

create or replace function public.viclick_required_annotators(sample_id text)
returns integer
language plpgsql
immutable
strict
set search_path = public
as $$
declare
  hash_value bigint := 2166136261;
  character_index integer;
begin
  for character_index in 1..length(sample_id) loop
    hash_value := ((hash_value # ascii(substr(sample_id, character_index, 1))) * 16777619) & 4294967295;
    if hash_value >= 2147483648 then
      hash_value := hash_value - 4294967296;
    end if;
  end loop;

  return case when abs(hash_value) % 5 = 0 then 3 else 2 end;
end;
$$;

create or replace function public.viclick_dashboard_summary(p_scope text default 'latest')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with
scope_input as (
  select coalesce(nullif(p_scope, ''), 'latest') as requested_scope
),
latest_batch as (
  select pb.*
  from public.project_batches pb
  order by pb.created_at desc
  limit 1
),
selected_batch as (
  select pb.*
  from public.project_batches pb, scope_input si
  where si.requested_scope <> 'overall'
    and pb.id = case
      when si.requested_scope = 'latest' then (select id from latest_batch)
      when exists (select 1 from public.project_batches candidate where candidate.id::text = si.requested_scope)
        then si.requested_scope::uuid
      else (select id from latest_batch)
    end
  limit 1
),
scoped_collection_batches as materialized (
  select cb.*
  from public.collection_batches cb, scope_input si
  where si.requested_scope = 'overall'
     or cb.project_batch_id = (select id from selected_batch)
),
scoped_raw as materialized (
  select ra.*
  from public.raw_articles ra, scope_input si
  where si.requested_scope = 'overall'
     or exists (select 1 from scoped_collection_batches cb where cb.crawl_batch_id = ra.crawl_batch_id)
),
eligible_raw as materialized (
  select ra.*
  from scoped_raw ra
  where ra.page_status = 'valid'
    and position('DQ_EXCLUDED:OUT_OF_SCOPE_MONTH' in coalesce(ra.collection_note, '')) = 0
),
scoped_processing_runs as materialized (
  select pr.*
  from public.processing_runs pr, scope_input si
  where si.requested_scope = 'overall'
     or exists (select 1 from scoped_collection_batches cb where cb.crawl_batch_id = pr.collection_batch_id)
),
scoped_processed as materialized (
  select ps.*
  from public.processed_samples ps, scope_input si
  where si.requested_scope = 'overall'
     or exists (select 1 from scoped_processing_runs pr where pr.id = ps.processing_run_id)
     or exists (select 1 from scoped_raw ra where ra.raw_id = ps.raw_id)
),
valid_processed as materialized (
  select ps.*
  from scoped_processed ps
  where ps.overall_status::text = 'VALID'
    and exists (select 1 from eligible_raw ra where ra.raw_id = ps.raw_id)
),
eligible_assignments as materialized (
  select aa.* from public.annotation_assignments aa
  where exists (select 1 from valid_processed ps where ps.sample_id = aa.sample_id)
),
eligible_submissions as materialized (
  select submission.* from public.annotation_submissions submission
  where exists (select 1 from valid_processed ps where ps.sample_id = submission.sample_id)
),
eligible_qc as materialized (
  select review.* from public.qc_reviews review
  where exists (select 1 from valid_processed ps where ps.sample_id = review.sample_id)
),
eligible_conflicts as materialized (
  select conflict.* from public.conflict_cases conflict
  where exists (select 1 from valid_processed ps where ps.sample_id = conflict.sample_id)
),
eligible_final as materialized (
  select record.* from public.final_dataset_records record
  where exists (select 1 from valid_processed ps where ps.sample_id = record.sample_id)
),
role_counts as (
  select
    count(*) filter (where role::text = 'COLLECTION_MEMBER')::integer as collection_total,
    count(*) filter (where role::text = 'COLLECTION_MEMBER' and is_active is not false)::integer as collection_active,
    count(*) filter (where role::text = 'PROCESSING_MEMBER')::integer as processing_total,
    count(*) filter (where role::text = 'PROCESSING_MEMBER' and is_active is not false)::integer as processing_active,
    count(*) filter (where role::text = 'ANNOTATION_MEMBER')::integer as annotation_total,
    count(*) filter (where role::text = 'ANNOTATION_MEMBER' and is_active is not false)::integer as annotation_active
  from public.profiles
),
raw_batch_counts as (
  select
    crawl_batch_id,
    count(*)::integer as saved,
    count(*) filter (where drive_upload_status = 'SUCCESS')::integer as drive_success
  from scoped_raw
  group by crawl_batch_id
),
dashboard_counts as (
  select
    case when si.requested_scope = 'overall'
      then coalesce((select sum(target_count) from public.project_batches), 0)
      else coalesce((select target_count from selected_batch), 0)
    end::integer as target,
    case when si.requested_scope = 'overall'
      then (select count(*) from public.project_batches)
      else case when exists (select 1 from selected_batch) then 1 else 0 end
    end::integer as project_batches,
    (select count(*) from scoped_collection_batches)::integer as collection_batches,
    (select count(*) from scoped_raw)::integer as raw_articles,
    (select count(*) from eligible_raw)::integer as eligible_raw_articles,
    ((select count(*) from scoped_raw) - (select count(*) from eligible_raw))::integer as excluded_raw_articles,
    (select count(*) from scoped_raw where drive_upload_status = 'SUCCESS')::integer as drive_success,
    (select count(*) from scoped_processing_runs)::integer as processing_runs,
    (select count(*) from scoped_processed)::integer as processed_samples,
    (select count(*) from valid_processed)::integer as valid_processed_samples,
    (select count(*) from eligible_assignments)::integer as annotation_assignments,
    (select count(*) from eligible_submissions)::integer as annotation_submissions,
    (select count(distinct sample_id) from eligible_submissions)::integer as annotated_samples,
    coalesce((select sum(public.viclick_required_annotators(sample_id)) from valid_processed), 0)::integer as annotation_target,
    (select count(distinct sample_id) from eligible_qc)::integer as qc_reviews,
    (select count(*) from eligible_conflicts)::integer as conflicts,
    (select count(*) from eligible_conflicts where status = 'RESOLVED')::integer as resolved_conflicts,
    (select count(distinct sample_id) from eligible_final)::integer as final_dataset_records,
    (select count(*) from public.batch_stage_assignments assignment
      where si.requested_scope = 'overall'
         or assignment.project_batch_id = (select id from selected_batch))::integer as stage_assignments,
    (select count(*) from public.official_sources)::integer as source_count,
    (select count(*) from public.project_categories)::integer as category_count,
    (select count(*) from public.export_jobs)::integer as export_count,
    (select count(*) from public.image_manifest image
      where exists (select 1 from eligible_raw ra where ra.raw_id = image.raw_id))::integer as eligible_images,
    (select count(*) from public.image_manifest image
      where lower(coalesce(image.download_status, '')) = 'success'
        and exists (select 1 from eligible_raw ra where ra.raw_id = image.raw_id))::integer as valid_images
  from scope_input si
)
select jsonb_build_object(
  'latestBatchId', (select id from latest_batch),
  'overall', (select requested_scope = 'overall' from scope_input),
  'selectedBatch', (
    select to_jsonb(batch_row)
    from (
      select id, project_batch_code, batch_title, target_count, source_ids, category_codes,
        month_start, month_end, deadline, status, created_at
      from selected_batch
    ) batch_row
  ),
  'batchOptions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', pb.id,
      'code', pb.project_batch_code,
      'title', pb.batch_title,
      'target', pb.target_count,
      'createdAt', pb.created_at,
      'status', pb.status
    ) order by pb.created_at desc)
    from public.project_batches pb
  ), '[]'::jsonb),
  'roles', jsonb_build_object(
    'collection', jsonb_build_object('total', rc.collection_total, 'active', rc.collection_active),
    'processing', jsonb_build_object('total', rc.processing_total, 'active', rc.processing_active),
    'annotation', jsonb_build_object('total', rc.annotation_total, 'active', rc.annotation_active)
  ),
  'counts', to_jsonb(dc) - 'source_count' - 'category_count' - 'export_count' - 'eligible_images' - 'valid_images',
  'sourceCount', dc.source_count,
  'categoryCount', dc.category_count,
  'exportCount', dc.export_count,
  'imageQuality', jsonb_build_object('valid', dc.valid_images, 'total', dc.eligible_images),
  'sourceDistribution', coalesce((
    select jsonb_agg(jsonb_build_object('name', grouped.source_name, 'value', grouped.value) order by grouped.value desc, grouped.source_name)
    from (
      select coalesce(source_name, 'Unknown') as source_name, count(*)::integer as value
      from eligible_raw
      group by coalesce(source_name, 'Unknown')
      order by value desc
      limit 10
    ) grouped
  ), '[]'::jsonb),
  'categoryDistribution', coalesce((
    select jsonb_agg(jsonb_build_object('name', grouped.project_category, 'value', grouped.value) order by grouped.value desc, grouped.project_category)
    from (
      select coalesce(project_category, 'Unknown') as project_category, count(*)::integer as value
      from eligible_raw
      group by coalesce(project_category, 'Unknown')
      order by value desc
      limit 10
    ) grouped
  ), '[]'::jsonb),
  'labelDistribution', coalesce((
    select jsonb_agg(jsonb_build_object('label', grouped.clickbait_label, 'value', grouped.value) order by grouped.clickbait_label desc)
    from (
      select clickbait_label, count(*)::integer as value
      from eligible_submissions
      group by clickbait_label
    ) grouped
  ), '[]'::jsonb),
  'driveAudit', coalesce((
    select jsonb_object_agg(grouped.status, grouped.value)
    from (
      select coalesce(drive_upload_status, 'Unknown') as status, count(*)::integer as value
      from scoped_raw
      group by coalesce(drive_upload_status, 'Unknown')
    ) grouped
  ), '{}'::jsonb),
  'recentSamples', coalesce((
    select jsonb_agg(to_jsonb(recent_row) order by recent_row.created_at desc)
    from (
      select sample_id, raw_id, headline_annotation, source_name, project_category, overall_status, created_at
      from scoped_processed
      order by created_at desc
      limit 10
    ) recent_row
  ), '[]'::jsonb),
  'collectionBatches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'batchCode', cb.crawl_batch_id,
      'sourceId', cb.source_id,
      'category', cb.project_category,
      'assignee', coalesce(cb.assignee_code, '--'),
      'status', cb.status,
      'target', cb.target_count,
      'saved', coalesce(rbc.saved, 0),
      'driveSuccess', coalesce(rbc.drive_success, 0)
    ) order by cb.crawl_batch_id)
    from scoped_collection_batches cb
    left join raw_batch_counts rbc on rbc.crawl_batch_id = cb.crawl_batch_id
  ), '[]'::jsonb)
)
from dashboard_counts dc
cross join role_counts rc;
$$;

revoke all on function public.viclick_dashboard_summary(text) from public, anon, authenticated;
grant execute on function public.viclick_dashboard_summary(text) to service_role;
grant execute on function public.viclick_required_annotators(text) to service_role;

commit;
