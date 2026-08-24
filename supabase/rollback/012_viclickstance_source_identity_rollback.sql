begin;

set local lock_timeout = '10s';
set local statement_timeout = '10min';
select pg_advisory_xact_lock(hashtext('viclickstance_source_identity_20260823'));

lock table public.official_sources, public.collection_batches, public.raw_articles, public.image_manifest, public.crawl_logs, public.raw_snapshots, public.processing_runs, public.processing_run_raw_items, public.processed_samples, public.annotation_batches, public.annotation_assignments, public.annotation_drafts, public.annotation_submissions, public.qc_reviews, public.conflict_cases, public.final_dataset_records in access exclusive mode;

do $$
begin
  if to_regclass('vcs_backup_source_20260823.official_sources') is null then raise exception 'ROLLBACK_BLOCKED: backup schema missing'; end if;
  if exists (select 1 from public.annotation_assignments where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[]))
     or exists (select 1 from public.final_dataset_records where sample_id = any(array['VCS0398326', 'VCS1064040', 'VCS1358230', 'VCS3620707', 'VCS3953564', 'VCS4286421', 'VCS4580611', 'VCS6244896', 'VCS7988754', 'VCS9467277']::text[])) then
    raise exception 'ROLLBACK_BLOCKED: downstream work exists after migration';
  end if;
end $$;

do $$
declare item record;
begin
  for item in select * from vcs_backup_source_20260823.official_source_foreign_keys loop
    if exists (select 1 from pg_constraint where conname=item.conname and conrelid=item.table_name::regclass) then
      execute format('alter table %s drop constraint %I', item.table_name, item.conname);
    end if;
  end loop;
end $$;

update public.official_sources current
set source_name=backup.source_name, source_domain='rollback-'||lower(current.source_id)||'.invalid', source_group=backup.source_group, final_target=backup.final_target, is_active=backup.is_active, updated_at=now()
from vcs_backup_source_20260823.official_sources backup
where current.source_id=backup.source_id;

update public.official_sources current
set source_name=backup.source_name, source_domain=backup.source_domain, source_group=backup.source_group, final_target=backup.final_target, is_active=backup.is_active, updated_at=backup.updated_at
from vcs_backup_source_20260823.official_sources backup
where current.source_id=backup.source_id;

with rename(old_batch_id, new_batch_id) as (
  values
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
)
update public.collection_batches batch
set crawl_batch_id=rename.old_batch_id, source_id='SRC09', updated_at=now()
from rename
where batch.crawl_batch_id=rename.new_batch_id;

update public.collection_batches current
set source_id=backup.source_id, batch_month=backup.batch_month, project_category=backup.project_category, target_count=backup.target_count, next_sequence=backup.next_sequence, assignee_code=backup.assignee_code, status=backup.status, batch_note=backup.batch_note, created_at=backup.created_at, updated_at=backup.updated_at, project_batch_id=backup.project_batch_id, range_start=backup.range_start, range_end=backup.range_end
from vcs_backup_source_20260823.collection_batches backup
where current.crawl_batch_id=backup.crawl_batch_id;

update public.raw_articles current
set source_id=backup.source_id, source_name=backup.source_name, source_domain=backup.source_domain, collection_note=backup.collection_note, drive_html_path=backup.drive_html_path, drive_metadata_path=backup.drive_metadata_path, updated_at=backup.updated_at
from vcs_backup_source_20260823.raw_articles backup
where current.raw_id=backup.raw_id and backup.raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);

update public.image_manifest current
set local_image_path=backup.local_image_path, updated_at=backup.updated_at
from vcs_backup_source_20260823.image_manifest backup
where current.id=backup.id and backup.raw_id = any(array['VCS_SRC07_202508_00011', 'VCS_SRC07_202508_00012', 'VCS_SRC07_202508_00013', 'VCS_SRC07_202508_00014', 'VCS_SRC07_202508_00015', 'VCS_SRC07_202508_00026', 'VCS_SRC07_202508_00027', 'VCS_SRC07_202508_00028', 'VCS_SRC07_202508_00029', 'VCS_SRC07_202508_00030', 'VCS_SRC07_202508_00041', 'VCS_SRC07_202508_00042', 'VCS_SRC07_202508_00043', 'VCS_SRC07_202508_00044', 'VCS_SRC07_202508_00045', 'VCS_SRC07_202508_00056', 'VCS_SRC07_202508_00057', 'VCS_SRC07_202508_00058', 'VCS_SRC07_202508_00059', 'VCS_SRC07_202508_00060', 'VCS_SRC07_202508_00071', 'VCS_SRC07_202508_00072', 'VCS_SRC07_202508_00073', 'VCS_SRC07_202508_00074', 'VCS_SRC07_202508_00075', 'VCS_SRC07_202508_00086', 'VCS_SRC07_202508_00087', 'VCS_SRC07_202508_00088', 'VCS_SRC07_202508_00089', 'VCS_SRC07_202508_00090', 'VCS_SRC07_202508_00101', 'VCS_SRC07_202508_00102', 'VCS_SRC07_202508_00103', 'VCS_SRC07_202508_00104', 'VCS_SRC07_202508_00105', 'VCS_SRC07_202508_00116', 'VCS_SRC07_202508_00117', 'VCS_SRC07_202508_00118', 'VCS_SRC07_202508_00119', 'VCS_SRC07_202508_00120', 'VCS_SRC07_202508_00131', 'VCS_SRC07_202508_00132', 'VCS_SRC07_202508_00133', 'VCS_SRC07_202508_00134', 'VCS_SRC07_202508_00135', 'VCS_SRC07_202508_00146', 'VCS_SRC07_202508_00147', 'VCS_SRC07_202508_00148', 'VCS_SRC07_202508_00149', 'VCS_SRC07_202508_00150']::text[]);

update public.processed_samples current
set source_id=backup.source_id, source_name=backup.source_name, source_domain=backup.source_domain, original_image_path=backup.original_image_path, standard_image_path=backup.standard_image_path, thumbnail_image_path=backup.thumbnail_image_path, processing_note=backup.processing_note, updated_at=backup.updated_at
from vcs_backup_source_20260823.processed_samples backup
where current.id=backup.id;

insert into public.raw_articles select * from vcs_backup_source_20260823.raw_articles where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
insert into public.image_manifest select * from vcs_backup_source_20260823.image_manifest where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);
insert into public.crawl_logs select * from vcs_backup_source_20260823.crawl_logs where raw_id = any(array['VCS_SRC10_202508_00016', 'VCS_SRC10_202508_00017', 'VCS_SRC10_202508_00018', 'VCS_SRC10_202508_00019', 'VCS_SRC10_202508_00020']::text[]);

delete from public.source_identity_migration_log where migration_code='SOURCE_IDENTITY_20260823';

do $$
declare item record;
begin
  for item in select * from vcs_backup_source_20260823.official_source_foreign_keys loop
    execute format('alter table %s add constraint %I %s', item.table_name, item.conname, item.constraint_definition);
  end loop;
end $$;

commit;
