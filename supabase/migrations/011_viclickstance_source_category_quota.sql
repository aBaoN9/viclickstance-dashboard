create table if not exists public.source_category_quotas (
  source_id text not null references public.official_sources(source_id) on delete cascade,
  project_category text not null references public.project_categories(project_category) on delete cascade,
  is_allowed boolean not null default true,
  quota_weight numeric(6,3) not null default 1 check (quota_weight > 0),
  quota_note text,
  updated_at timestamptz not null default now(),
  primary key (source_id, project_category)
);

insert into public.source_category_quotas (source_id, project_category, is_allowed, quota_weight, quota_note)
select
  source.source_id,
  category.project_category,
  true,
  1,
  'Theo dõi quota theo guide: mỗi nguồn ít nhất 6 category và không category nào vượt 25%.'
from public.official_sources source
cross join public.project_categories category
where source.source_id ~ '^SRC(0[1-9]|10)$'
on conflict (source_id, project_category) do update set
  is_allowed = excluded.is_allowed,
  quota_weight = excluded.quota_weight,
  quota_note = excluded.quota_note,
  updated_at = now();

alter table public.source_category_quotas enable row level security;

drop policy if exists "authenticated_read_source_category_quotas" on public.source_category_quotas;
create policy "authenticated_read_source_category_quotas" on public.source_category_quotas
for select to authenticated using (true);
