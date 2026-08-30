begin;

lock table public.official_sources in share row exclusive mode;
lock table public.raw_articles in share row exclusive mode;

alter table public.official_sources
  drop constraint if exists official_sources_source_id_format;

alter table public.official_sources
  add constraint official_sources_source_id_format
  check (source_id ~ '^SRC(0[1-9]|1[0-2])$');

alter table public.raw_articles
  drop constraint if exists raw_articles_raw_id_format;

alter table public.raw_articles
  add constraint raw_articles_raw_id_format
  check (raw_id ~ '^VCS_SRC(0[1-9]|1[0-2])_\d{6}_\d{5}$');

update public.official_sources
set is_active = false, updated_at = now()
where source_id in ('SRC06', 'SRC08');

insert into public.official_sources (source_id, source_name, source_domain, source_group, final_target, is_active)
values
  ('SRC11', 'Người Đưa Tin', 'nguoiduatin.vn', 'Báo tổng hợp', 800, true),
  ('SRC12', 'Báo Lao Động', 'laodong.vn', 'Báo chính thống', 800, true)
on conflict (source_id) do update set
  source_name = excluded.source_name,
  source_domain = excluded.source_domain,
  source_group = excluded.source_group,
  final_target = excluded.final_target,
  is_active = excluded.is_active,
  updated_at = now();

create table if not exists public.source_category_quotas (
  source_id text not null references public.official_sources(source_id) on delete cascade,
  project_category text not null references public.project_categories(project_category) on delete cascade,
  is_allowed boolean not null default true,
  quota_weight numeric(6,3) not null default 1 check (quota_weight > 0),
  quota_note text,
  updated_at timestamptz not null default now(),
  primary key (source_id, project_category)
);

create table if not exists public.source_category_mappings (
  source_name text not null,
  category_raw text not null,
  project_category text not null references public.project_categories(project_category),
  primary key (source_name, category_raw, project_category)
);

alter table public.source_category_quotas enable row level security;
alter table public.source_category_mappings enable row level security;

do $$ begin
  create policy "authenticated_read_source_category_quotas"
  on public.source_category_quotas for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

do $$ begin
  create policy "anon_read_source_category_mappings"
  on public.source_category_mappings for select to anon using (true);
exception when duplicate_object then null;
end $$;

grant all privileges on public.source_category_quotas, public.source_category_mappings to service_role;
grant select on public.source_category_quotas to authenticated;
grant select on public.source_category_mappings to anon, authenticated;

insert into public.source_category_quotas (source_id, project_category, is_allowed, quota_weight, quota_note)
select
  source.source_id,
  category.project_category,
  true,
  1,
  'Theo dõi quota theo guide: mỗi nguồn ít nhất 6 category và không category nào vượt 25%.'
from public.official_sources source
cross join public.project_categories category
on conflict (source_id, project_category) do nothing;

insert into public.source_category_quotas (source_id, project_category, is_allowed, quota_weight, quota_note)
select
  source.source_id,
  category.project_category,
  case
    when source.source_id = 'SRC11' and category.project_category in ('SPORTS', 'ENTERTAINMENT') then false
    else true
  end,
  1,
  case
    when source.source_id = 'SRC11' and category.project_category in ('SPORTS', 'ENTERTAINMENT')
      then 'Không giao mặc định: website hiện không có chuyên mục ổn định tương ứng.'
    else 'Nguồn dự phòng được PM duyệt; tuân thủ tối thiểu 6 category và tối đa 25% mỗi category.'
  end
from public.official_sources source
cross join public.project_categories category
where source.source_id in ('SRC11', 'SRC12')
on conflict (source_id, project_category) do update set
  is_allowed = excluded.is_allowed,
  quota_weight = excluded.quota_weight,
  quota_note = excluded.quota_note,
  updated_at = now();

insert into public.source_category_mappings (source_name, category_raw, project_category)
values
  ('Người Đưa Tin', 'Toàn cảnh', 'NEWS_SOCIETY'),
  ('Người Đưa Tin', 'Xã hội', 'NEWS_SOCIETY'),
  ('Người Đưa Tin', 'Thế giới', 'WORLD'),
  ('Người Đưa Tin', 'Kinh tế', 'BUSINESS'),
  ('Người Đưa Tin', 'Pháp luật', 'LAW'),
  ('Người Đưa Tin', 'Giáo dục', 'EDUCATION'),
  ('Người Đưa Tin', 'Sức khỏe', 'HEALTH'),
  ('Người Đưa Tin', 'Công nghệ', 'TECH_SCIENCE'),
  ('Người Đưa Tin', 'Đời sống', 'LIFESTYLE'),
  ('Người Đưa Tin', 'Gia đình', 'LIFESTYLE'),
  ('Báo Lao Động', 'Thời sự', 'NEWS_SOCIETY'),
  ('Báo Lao Động', 'Xã hội', 'NEWS_SOCIETY'),
  ('Báo Lao Động', 'Thế giới', 'WORLD'),
  ('Báo Lao Động', 'Kinh doanh', 'BUSINESS'),
  ('Báo Lao Động', 'Pháp luật', 'LAW'),
  ('Báo Lao Động', 'Giáo dục', 'EDUCATION'),
  ('Báo Lao Động', 'Sức khỏe', 'HEALTH'),
  ('Báo Lao Động', 'Y tế', 'HEALTH'),
  ('Báo Lao Động', 'Công nghệ', 'TECH_SCIENCE'),
  ('Báo Lao Động', 'Thể thao', 'SPORTS'),
  ('Báo Lao Động', 'Văn hóa - Giải trí', 'ENTERTAINMENT'),
  ('Báo Lao Động', 'Văn hóa – Giải trí', 'ENTERTAINMENT'),
  ('Báo Lao Động', 'Gia đình - Hôn nhân', 'LIFESTYLE'),
  ('Báo Lao Động', 'Gia đình – Hôn nhân', 'LIFESTYLE')
on conflict (source_name, category_raw, project_category) do nothing;

do $$
begin
  if (select count(*) from public.official_sources where source_id in ('SRC11', 'SRC12') and is_active) <> 2 then
    raise exception 'POSTCHECK_FAILED: replacement sources were not activated';
  end if;
  if exists (select 1 from public.official_sources where source_id in ('SRC06', 'SRC08') and is_active) then
    raise exception 'POSTCHECK_FAILED: suspended historical sources became active';
  end if;
  if (select count(*) from public.source_category_quotas where source_id = 'SRC11' and is_allowed) <> 8 then
    raise exception 'POSTCHECK_FAILED: SRC11 category matrix';
  end if;
  if (select count(*) from public.source_category_quotas where source_id = 'SRC12' and is_allowed) <> 10 then
    raise exception 'POSTCHECK_FAILED: SRC12 category matrix';
  end if;
  if (select count(*) from public.source_category_mappings where source_name = 'Người Đưa Tin') <> 10 then
    raise exception 'POSTCHECK_FAILED: SRC11 category mappings';
  end if;
  if (select count(*) from public.source_category_mappings where source_name = 'Báo Lao Động') <> 14 then
    raise exception 'POSTCHECK_FAILED: SRC12 category mappings';
  end if;
end $$;

commit;
