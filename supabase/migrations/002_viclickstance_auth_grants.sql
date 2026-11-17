-- Fix PostgREST grants for the ViClickStance app APIs.
-- Run this in the SQL Editor for your own Supabase project.

begin;

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all routines in schema public to service_role;

alter default privileges in schema public grant all privileges on tables to service_role;
alter default privileges in schema public grant all privileges on sequences to service_role;
alter default privileges in schema public grant all privileges on routines to service_role;

grant select on public.official_sources to anon, authenticated;
grant select on public.project_categories to anon, authenticated;
grant select on public.profiles to authenticated;

insert into public.profiles (id, full_name, role, team_name, is_active)
select id, 'Project Manager', 'PROJECT_MANAGER'::app_role, 'Management', true
from auth.users
where email = nullif(current_setting('app.bootstrap_pm_email', true), '')
on conflict (id) do update set
  full_name = excluded.full_name,
  role = excluded.role,
  team_name = excluded.team_name,
  is_active = excluded.is_active,
  updated_at = now();

commit;
