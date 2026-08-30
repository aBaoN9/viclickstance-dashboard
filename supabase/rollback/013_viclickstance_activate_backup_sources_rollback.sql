begin;

do $$
begin
  if exists (select 1 from public.collection_batches where source_id in ('SRC11', 'SRC12'))
    or exists (select 1 from public.raw_articles where source_id in ('SRC11', 'SRC12'))
    or exists (select 1 from public.processed_samples where source_id in ('SRC11', 'SRC12')) then
    raise exception 'ROLLBACK_BLOCKED: SRC11/SRC12 already have workflow data';
  end if;
end $$;

delete from public.source_category_quotas where source_id in ('SRC11', 'SRC12');
delete from public.source_category_mappings where source_name in ('Người Đưa Tin', 'Báo Lao Động');
delete from public.official_sources where source_id in ('SRC11', 'SRC12');

update public.official_sources
set is_active = true, updated_at = now()
where source_id in ('SRC06', 'SRC08');

alter table public.raw_articles
  drop constraint if exists raw_articles_raw_id_format;

alter table public.raw_articles
  add constraint raw_articles_raw_id_format
  check (raw_id ~ '^VCS_SRC(0[1-9]|10)_\d{6}_\d{5}$');

alter table public.official_sources
  drop constraint if exists official_sources_source_id_format;

alter table public.official_sources
  add constraint official_sources_source_id_format
  check (source_id ~ '^SRC(0[1-9]|10)$');

commit;
