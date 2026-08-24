begin;

set local lock_timeout = '10s';
set local statement_timeout = '10min';
select pg_advisory_xact_lock(hashtext('viclickstance_source_identity_20260823'));

lock table public.official_sources, public.collection_batches, public.raw_articles, public.image_manifest, public.crawl_logs, public.raw_snapshots, public.processing_runs, public.processing_run_raw_items, public.processed_samples, public.annotation_batches, public.annotation_assignments, public.annotation_drafts, public.annotation_submissions, public.qc_reviews, public.conflict_cases, public.final_dataset_records in access exclusive mode;

do $$
declare
  actual_ids text[];
  actual_total integer;
begin
  if (select jsonb_agg(jsonb_build_object('source_id', source_id, 'source_name', source_name, 'source_domain', source_domain) order by source_id) from public.official_sources where source_id in ('SRC07','SRC08','SRC09','SRC10'))
     <> '[{"source_id":"SRC07","source_name":"Kênh14","source_domain":"kenh14.vn"},{"source_id":"SRC08","source_name":"24h","source_domain":"24h.com.vn"},{"source_id":"SRC09","source_name":"CafeF","source_domain":"cafef.vn"},{"source_id":"SRC10","source_name":"Sức khỏe & Đời sống","source_domain":"suckhoedoisong.vn"}]'::jsonb then
    raise exception 'PRECONDITION_FAILED: official_sources changed after audit';
  end if;

  select array_agg(raw_id order by raw_id) into actual_ids
  from public.raw_articles
  where source_id in ('SRC07','SRC08','SRC09','SRC10');
  if actual_ids is distinct from array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150', 'VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[] then
    raise exception 'PRECONDITION_FAILED: affected raw_id set changed after audit';
  end if;

  if (select count(*) from public.processed_samples where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[])) <> 10 then
    raise exception 'PRECONDITION_FAILED: processed sample count is no longer 10';
  end if;
  if exists (select 1 from public.processed_samples where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[])) then
    raise exception 'PRECONDITION_FAILED: SKDS raw has downstream processed data';
  end if;
  if exists (select 1 from public.annotation_assignments where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.annotation_drafts where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.annotation_submissions where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.qc_reviews where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.conflict_cases where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.final_dataset_records where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[])) then
    raise exception 'PRECONDITION_FAILED: annotation/QC/final data appeared after audit';
  end if;

  if (select count(*) from public.collection_batches where source_id in ('SRC07','SRC08','SRC09','SRC10')) <> 120 then
    raise exception 'PRECONDITION_FAILED: affected collection batch count is no longer 120';
  end if;
  if exists (select 1 from public.collection_batches where crawl_batch_id in ('COL_SRC07_202508_BUSINESS_B04', 'COL_SRC07_202508_EDUCATION_B04', 'COL_SRC07_202508_ENTERTAINMENT_B04', 'COL_SRC07_202508_HEALTH_B04', 'COL_SRC07_202508_LAW_B04', 'COL_SRC07_202508_LIFESTYLE_B04', 'COL_SRC07_202508_NEWS_SOCIETY_B04', 'COL_SRC07_202508_SPORTS_B04', 'COL_SRC07_202508_TECH_SCIENCE_B04', 'COL_SRC07_202508_WORLD_B04')) then
    raise exception 'PRECONDITION_FAILED: one or more Soha replacement batch IDs already exist';
  end if;
  if exists (
    select 1
    from public.raw_articles raw
    join (values
      ('COL_SRC09_202508_BUSINESS_B03', 'COL_SRC07_202508_BUSINESS_B04'),
      ('COL_SRC09_202508_EDUCATION_B03', 'COL_SRC07_202508_EDUCATION_B04'),
      ('COL_SRC09_202508_ENTERTAINMENT_B03', 'COL_SRC07_202508_ENTERTAINMENT_B04'),
      ('COL_SRC09_202508_HEALTH_B03', 'COL_SRC07_202508_HEALTH_B04'),
      ('COL_SRC09_202508_LAW_B03', 'COL_SRC07_202508_LAW_B04'),
      ('COL_SRC09_202508_LIFESTYLE_B03', 'COL_SRC07_202508_LIFESTYLE_B04'),
      ('COL_SRC09_202508_NEWS_SOCIETY_B03', 'COL_SRC07_202508_NEWS_SOCIETY_B04'),
      ('COL_SRC09_202508_SPORTS_B03', 'COL_SRC07_202508_SPORTS_B04'),
      ('COL_SRC09_202508_TECH_SCIENCE_B03', 'COL_SRC07_202508_TECH_SCIENCE_B04'),
      ('COL_SRC09_202508_WORLD_B03', 'COL_SRC07_202508_WORLD_B04')
    ) rename(old_batch_id, new_batch_id) on raw.crawl_batch_id = rename.old_batch_id
  ) then
    raise exception 'PRECONDITION_FAILED: an SRC09 counterpart batch is no longer empty';
  end if;
  if exists (select 1 from public.raw_articles where raw_id = any(array['VCS_SRC07_202508_00151', 'VCS_SRC07_202508_00152', 'VCS_SRC07_202508_00153', 'VCS_SRC07_202508_00154', 'VCS_SRC07_202508_00155', 'VCS_SRC07_202508_00156', 'VCS_SRC07_202508_00157', 'VCS_SRC07_202508_00158', 'VCS_SRC07_202508_00159', 'VCS_SRC07_202508_00160', 'VCS_SRC07_202508_00161', 'VCS_SRC07_202508_00162', 'VCS_SRC07_202508_00163', 'VCS_SRC07_202508_00164', 'VCS_SRC07_202508_00165', 'VCS_SRC07_202508_00166', 'VCS_SRC07_202508_00167', 'VCS_SRC07_202508_00168', 'VCS_SRC07_202508_00169', 'VCS_SRC07_202508_00170', 'VCS_SRC07_202508_00171', 'VCS_SRC07_202508_00172', 'VCS_SRC07_202508_00173', 'VCS_SRC07_202508_00174', 'VCS_SRC07_202508_00175', 'VCS_SRC07_202508_00176', 'VCS_SRC07_202508_00177', 'VCS_SRC07_202508_00178', 'VCS_SRC07_202508_00179', 'VCS_SRC07_202508_00180', 'VCS_SRC07_202508_00181', 'VCS_SRC07_202508_00182', 'VCS_SRC07_202508_00183', 'VCS_SRC07_202508_00184', 'VCS_SRC07_202508_00185', 'VCS_SRC07_202508_00186', 'VCS_SRC07_202508_00187', 'VCS_SRC07_202508_00188', 'VCS_SRC07_202508_00189', 'VCS_SRC07_202508_00190', 'VCS_SRC07_202508_00191', 'VCS_SRC07_202508_00192', 'VCS_SRC07_202508_00193', 'VCS_SRC07_202508_00194', 'VCS_SRC07_202508_00195', 'VCS_SRC07_202508_00196', 'VCS_SRC07_202508_00197', 'VCS_SRC07_202508_00198', 'VCS_SRC07_202508_00199', 'VCS_SRC07_202508_00200']::text[])) then
    raise exception 'PRECONDITION_FAILED: proposed Soha raw_id range is already in use';
  end if;
  if exists (
    select 1
    from public.collection_batches existing
    join (values
      ('COL_SRC09_202508_BUSINESS_B03', 'COL_SRC07_202508_BUSINESS_B04', 151, 155, 151),
      ('COL_SRC09_202508_EDUCATION_B03', 'COL_SRC07_202508_EDUCATION_B04', 156, 160, 156),
      ('COL_SRC09_202508_ENTERTAINMENT_B03', 'COL_SRC07_202508_ENTERTAINMENT_B04', 161, 165, 161),
      ('COL_SRC09_202508_HEALTH_B03', 'COL_SRC07_202508_HEALTH_B04', 166, 170, 166),
      ('COL_SRC09_202508_LAW_B03', 'COL_SRC07_202508_LAW_B04', 171, 175, 171),
      ('COL_SRC09_202508_LIFESTYLE_B03', 'COL_SRC07_202508_LIFESTYLE_B04', 176, 180, 176),
      ('COL_SRC09_202508_NEWS_SOCIETY_B03', 'COL_SRC07_202508_NEWS_SOCIETY_B04', 181, 185, 181),
      ('COL_SRC09_202508_SPORTS_B03', 'COL_SRC07_202508_SPORTS_B04', 186, 190, 186),
      ('COL_SRC09_202508_TECH_SCIENCE_B03', 'COL_SRC07_202508_TECH_SCIENCE_B04', 191, 195, 191),
      ('COL_SRC09_202508_WORLD_B03', 'COL_SRC07_202508_WORLD_B04', 196, 200, 196)
    ) proposed(old_batch_id, new_batch_id, range_start, range_end, next_sequence)
      on existing.source_id = 'SRC07'
     and existing.batch_month = '2025-08'
     and int4range(existing.range_start, existing.range_end, '[]') && int4range(proposed.range_start, proposed.range_end, '[]')
  ) then
    raise exception 'PRECONDITION_FAILED: proposed Soha batch range overlaps an existing SRC07 range';
  end if;

  select coalesce(sum(target_count), 0) into actual_total
  from public.collection_batches
  where project_batch_id = 'bcdc5136-6477-4ffb-a2c1-1c17db2a8471'::uuid;
  if actual_total <> 1500 then
    raise exception 'PRECONDITION_FAILED: project child target total is no longer 1500';
  end if;
end $$;

create schema if not exists vcs_backup_source_20260823;

do $$
begin
  if to_regclass('vcs_backup_source_20260823.official_sources') is not null then
    raise exception 'BACKUP_EXISTS: vcs_backup_source_20260823 already contains migration tables';
  end if;
end $$;

create table vcs_backup_source_20260823.official_sources as select * from public.official_sources where source_id in ('SRC07','SRC08','SRC09','SRC10');
create table vcs_backup_source_20260823.collection_batches as select * from public.collection_batches where source_id in ('SRC07','SRC08','SRC09','SRC10');
create table vcs_backup_source_20260823.raw_articles as select * from public.raw_articles where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150', 'VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
create table vcs_backup_source_20260823.image_manifest as select * from public.image_manifest where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150', 'VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
create table vcs_backup_source_20260823.crawl_logs as select * from public.crawl_logs where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150', 'VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
create table vcs_backup_source_20260823.raw_snapshots as select * from public.raw_snapshots where id = any(array['405e1464-b2b6-4b98-9a01-a496c9c0489e', '4c780f0e-acc4-4bc0-bd6e-ec62dbfd1e08', '8a8c7d7b-cae7-49f5-b971-80941ecf2a64', '9c820ef1-a94b-4868-aa2c-f983f6b2de6f', 'a8663dfd-3957-46ca-94ac-122e7a14ac22', 'c285ee23-d670-4744-a794-88d48bea809c', 'c72728c2-80a7-4b44-a445-0587e987855e', 'df345df2-6df3-47e4-b4e2-9d2035b973a7', 'f61bffd2-2efb-4a8e-bf9a-e8164f2966de', 'fe0dfd7c-7a70-4d3a-ab0c-3ca2d0d3963c']::text[]::uuid[]);
create table vcs_backup_source_20260823.processing_runs as select * from public.processing_runs where id = any(array['06df4434-cbff-4058-b569-400bb2dfeb4b', '1cb5464f-a5e6-4f23-973e-f765c29298bd', '49bd9f7b-c53f-48b9-a55f-bdf51aa19680', '5049b908-2b67-4dca-a2df-695e6dab626d', '85550f55-4183-44f1-b04e-824871deb440', '876c575a-f97d-4ea3-b555-183c8ff80951', '9911c6cd-d95f-4cea-bbd4-c08b0e0117d1', 'a92b3b21-aba2-4c9e-906e-3e78a9353e94', 'b9f14ca6-acd8-4abe-9971-423a6dcaaac5', 'd4f0a6b5-fe62-4bdb-8cba-876c17861e0c']::text[]::uuid[]);
create table vcs_backup_source_20260823.processing_run_raw_items as select * from public.processing_run_raw_items where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);
create table vcs_backup_source_20260823.processed_samples as select * from public.processed_samples where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);
create table vcs_backup_source_20260823.project_batches as select * from public.project_batches where id = any(array['bcdc5136-6477-4ffb-a2c1-1c17db2a8471']::text[]::uuid[]);
create table vcs_backup_source_20260823.batch_stage_assignments as select * from public.batch_stage_assignments where project_batch_id = any(array['bcdc5136-6477-4ffb-a2c1-1c17db2a8471']::text[]::uuid[]);

create table if not exists public.source_identity_migration_log (
  id uuid primary key default gen_random_uuid(),
  migration_code text not null,
  entity_type text not null,
  entity_id text not null,
  legacy_source_id text,
  canonical_source_id text,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  migrated_at timestamptz not null default now(),
  unique (migration_code, entity_type, entity_id)
);

alter table public.source_identity_migration_log enable row level security;
revoke all on table public.source_identity_migration_log from anon, authenticated;

create table vcs_backup_source_20260823.official_source_foreign_keys as
select
  conrelid::regclass::text as table_name,
  conname,
  pg_get_constraintdef(oid, true) as constraint_definition
from pg_constraint
where contype = 'f'
  and confrelid = 'public.official_sources'::regclass;

do $$
declare
  item record;
begin
  for item in select * from vcs_backup_source_20260823.official_source_foreign_keys loop
    execute format('alter table %s drop constraint %I', item.table_name, item.conname);
  end loop;
end $$;

update public.official_sources
set source_domain = 'migration-' || lower(source_id) || '.invalid', updated_at = now()
where source_id in ('SRC07','SRC08','SRC09','SRC10');

update public.official_sources
set
  source_name = case source_id when 'SRC07' then 'Soha' when 'SRC08' then '24h' when 'SRC09' then 'Kenh14' when 'SRC10' then 'Nhân Dân' end,
  source_domain = case source_id when 'SRC07' then 'soha.vn' when 'SRC08' then '24h.com.vn' when 'SRC09' then 'kenh14.vn' when 'SRC10' then 'nhandan.vn' end,
  source_group = case source_id when 'SRC07' then 'Báo tổng hợp/đời sống' when 'SRC08' then 'Tổng hợp/giải trí' when 'SRC09' then 'Giải trí/đời sống' when 'SRC10' then 'Báo chính thống' end,
  final_target = 800,
  is_active = true,
  updated_at = now()
where source_id in ('SRC07','SRC08','SRC09','SRC10');

update public.collection_batches
set source_id = 'SRC09', batch_note = concat_ws(';', nullif(batch_note, ''), 'source_migration=SRC07_Kenh14_to_SRC09_20260823'), updated_at = now()
where crawl_batch_id = any(array['COL_SRC07_202508_BUSINESS_B03', 'COL_SRC07_202508_EDUCATION_B03', 'COL_SRC07_202508_ENTERTAINMENT_B03', 'COL_SRC07_202508_HEALTH_B03', 'COL_SRC07_202508_LAW_B03', 'COL_SRC07_202508_LIFESTYLE_B03', 'COL_SRC07_202508_NEWS_SOCIETY_B03', 'COL_SRC07_202508_SPORTS_B03', 'COL_SRC07_202508_TECH_SCIENCE_B03', 'COL_SRC07_202508_WORLD_B03']::text[]);

with replacement(old_batch_id, new_batch_id, range_start, range_end, next_sequence) as (
  values
    ('COL_SRC09_202508_BUSINESS_B03', 'COL_SRC07_202508_BUSINESS_B04', 151, 155, 151),
      ('COL_SRC09_202508_EDUCATION_B03', 'COL_SRC07_202508_EDUCATION_B04', 156, 160, 156),
      ('COL_SRC09_202508_ENTERTAINMENT_B03', 'COL_SRC07_202508_ENTERTAINMENT_B04', 161, 165, 161),
      ('COL_SRC09_202508_HEALTH_B03', 'COL_SRC07_202508_HEALTH_B04', 166, 170, 166),
      ('COL_SRC09_202508_LAW_B03', 'COL_SRC07_202508_LAW_B04', 171, 175, 171),
      ('COL_SRC09_202508_LIFESTYLE_B03', 'COL_SRC07_202508_LIFESTYLE_B04', 176, 180, 176),
      ('COL_SRC09_202508_NEWS_SOCIETY_B03', 'COL_SRC07_202508_NEWS_SOCIETY_B04', 181, 185, 181),
      ('COL_SRC09_202508_SPORTS_B03', 'COL_SRC07_202508_SPORTS_B04', 186, 190, 186),
      ('COL_SRC09_202508_TECH_SCIENCE_B03', 'COL_SRC07_202508_TECH_SCIENCE_B04', 191, 195, 191),
      ('COL_SRC09_202508_WORLD_B03', 'COL_SRC07_202508_WORLD_B04', 196, 200, 196)
)
update public.collection_batches batch
set crawl_batch_id = replacement.new_batch_id,
    source_id = 'SRC07',
    range_start = replacement.range_start,
    range_end = replacement.range_end,
    next_sequence = replacement.next_sequence,
    status = 'OPEN',
    batch_note = concat_ws(';', nullif(batch.batch_note, ''), 'source_migration=SRC09_empty_to_SRC07_Soha_20260823'),
    updated_at = now()
from replacement
where batch.crawl_batch_id = replacement.old_batch_id;

update public.raw_articles
set source_id = 'SRC09',
    source_name = 'Kenh14',
    source_domain = 'kenh14.vn',
    drive_html_path = replace(drive_html_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'),
    drive_metadata_path = replace(replace(drive_metadata_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'), 'articles_raw_SRC07_', 'articles_raw_SRC09_'),
    collection_note = concat_ws('; ', nullif(collection_note, ''), 'Legacy raw_id giữ nguyên theo guide mục 9; canonical source_id=SRC09 từ migration 2026-08-23.'),
    updated_at = now()
where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);

update public.image_manifest
set local_image_path = replace(local_image_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'), updated_at = now()
where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);

update public.processed_samples
set source_id = 'SRC09',
    source_name = 'Kenh14',
    source_domain = 'kenh14.vn',
    original_image_path = replace(original_image_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'),
    standard_image_path = replace(standard_image_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'),
    thumbnail_image_path = replace(thumbnail_image_path, '02_Raw_Data/SRC07_Kênh14/', '02_Raw_Data/SRC09_Kenh14/'),
    processing_note = concat_ws('; ', nullif(processing_note, ''), 'Canonical source corrected SRC07→SRC09; raw_id and snapshot remain immutable per guide.'),
    updated_at = now()
where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);

delete from public.crawl_logs where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
delete from public.image_manifest where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
delete from public.raw_articles where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);

update public.collection_batches
set range_start = 151,
    range_end = 155,
    next_sequence = 151,
    status = 'OPEN',
    batch_note = concat_ws(';', nullif(batch_note, ''), 'source_migration=SKDS_archived_SRC10_reopened_as_NhanDan_20260823'),
    updated_at = now()
where crawl_batch_id = 'COL_SRC10_202508_WORLD_B01';

insert into public.source_identity_migration_log (migration_code, entity_type, entity_id, legacy_source_id, canonical_source_id, action, detail)
select 'SOURCE_IDENTITY_20260823', 'RAW_ARTICLE', raw_id, 'SRC07', 'SRC09', 'KEEP_ID_UPDATE_METADATA', jsonb_build_object('reason', 'raw_id immutable after image/html storage', 'legacy_domain', 'kenh14.vn')
from vcs_backup_source_20260823.raw_articles where raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[])
on conflict do nothing;

insert into public.source_identity_migration_log (migration_code, entity_type, entity_id, legacy_source_id, canonical_source_id, action, detail)
select 'SOURCE_IDENTITY_20260823', 'RAW_ARTICLE', raw_id, 'SRC10', null, 'ARCHIVE_OUT_OF_GUIDE_SOURCE', jsonb_build_object('legacy_source', 'Sức khỏe & Đời sống', 'legacy_domain', 'suckhoedoisong.vn')
from vcs_backup_source_20260823.raw_articles where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[])
on conflict do nothing;

do $$
declare
  item record;
begin
  for item in select * from vcs_backup_source_20260823.official_source_foreign_keys loop
    execute format('alter table %s add constraint %I %s', item.table_name, item.conname, item.constraint_definition);
  end loop;
end $$;

do $$
declare
  source_target integer;
begin
  if exists (
    select 1 from public.official_sources
    where (source_id, source_name, source_domain, final_target) not in (
      ('SRC07','Soha','soha.vn',800), ('SRC08','24h','24h.com.vn',800), ('SRC09','Kenh14','kenh14.vn',800), ('SRC10','Nhân Dân','nhandan.vn',800)
    ) and source_id in ('SRC07','SRC08','SRC09','SRC10')
  ) then raise exception 'POSTCHECK_FAILED: official source mapping'; end if;
  if (select count(*) from public.raw_articles where source_id='SRC09' and source_domain='kenh14.vn' and raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[])) <> 50 then raise exception 'POSTCHECK_FAILED: Kenh14 raw metadata'; end if;
  if exists (select 1 from public.raw_articles where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[])) then raise exception 'POSTCHECK_FAILED: SKDS active raw remains'; end if;
  if (select count(*) from public.processed_samples where source_id='SRC09' and raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[])) <> 10 then raise exception 'POSTCHECK_FAILED: processed source metadata'; end if;
  if (select count(*) from public.collection_batches where source_id='SRC07') <> 30 then raise exception 'POSTCHECK_FAILED: SRC07 batch count'; end if;
  if (select count(*) from public.collection_batches where source_id='SRC09') <> 30 then raise exception 'POSTCHECK_FAILED: SRC09 batch count'; end if;
  if exists (
    select 1
    from (values
      ('COL_SRC09_202508_BUSINESS_B03', 'COL_SRC07_202508_BUSINESS_B04', 151, 155, 151),
      ('COL_SRC09_202508_EDUCATION_B03', 'COL_SRC07_202508_EDUCATION_B04', 156, 160, 156),
      ('COL_SRC09_202508_ENTERTAINMENT_B03', 'COL_SRC07_202508_ENTERTAINMENT_B04', 161, 165, 161),
      ('COL_SRC09_202508_HEALTH_B03', 'COL_SRC07_202508_HEALTH_B04', 166, 170, 166),
      ('COL_SRC09_202508_LAW_B03', 'COL_SRC07_202508_LAW_B04', 171, 175, 171),
      ('COL_SRC09_202508_LIFESTYLE_B03', 'COL_SRC07_202508_LIFESTYLE_B04', 176, 180, 176),
      ('COL_SRC09_202508_NEWS_SOCIETY_B03', 'COL_SRC07_202508_NEWS_SOCIETY_B04', 181, 185, 181),
      ('COL_SRC09_202508_SPORTS_B03', 'COL_SRC07_202508_SPORTS_B04', 186, 190, 186),
      ('COL_SRC09_202508_TECH_SCIENCE_B03', 'COL_SRC07_202508_TECH_SCIENCE_B04', 191, 195, 191),
      ('COL_SRC09_202508_WORLD_B03', 'COL_SRC07_202508_WORLD_B04', 196, 200, 196)
    ) expected(old_batch_id, new_batch_id, range_start, range_end, next_sequence)
    left join public.collection_batches batch on batch.crawl_batch_id = expected.new_batch_id
    where batch.crawl_batch_id is null
       or batch.source_id <> 'SRC07'
       or batch.range_start <> expected.range_start
       or batch.range_end <> expected.range_end
       or batch.next_sequence <> expected.next_sequence
       or batch.status <> 'OPEN'
  ) then raise exception 'POSTCHECK_FAILED: Soha replacement batch identity or range'; end if;
  if exists (
    select 1
    from public.collection_batches replacement
    join public.collection_batches other
      on replacement.crawl_batch_id in ('COL_SRC07_202508_BUSINESS_B04', 'COL_SRC07_202508_EDUCATION_B04', 'COL_SRC07_202508_ENTERTAINMENT_B04', 'COL_SRC07_202508_HEALTH_B04', 'COL_SRC07_202508_LAW_B04', 'COL_SRC07_202508_LIFESTYLE_B04', 'COL_SRC07_202508_NEWS_SOCIETY_B04', 'COL_SRC07_202508_SPORTS_B04', 'COL_SRC07_202508_TECH_SCIENCE_B04', 'COL_SRC07_202508_WORLD_B04')
     and other.crawl_batch_id <> replacement.crawl_batch_id
     and other.source_id = replacement.source_id
     and other.batch_month = replacement.batch_month
     and int4range(other.range_start, other.range_end, '[]') && int4range(replacement.range_start, replacement.range_end, '[]')
  ) then raise exception 'POSTCHECK_FAILED: Soha replacement range overlap'; end if;
  select coalesce(sum(target_count),0) into source_target from public.collection_batches where project_batch_id='bcdc5136-6477-4ffb-a2c1-1c17db2a8471'::uuid;
  if source_target <> 1500 then raise exception 'POSTCHECK_FAILED: project target total'; end if;
end $$;

commit;
