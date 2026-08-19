-- Seed project personnel codes used by the ViClickStance app.
-- Run this in Supabase SQL Editor after auth/profile foundation.

begin;

create table if not exists public.member_assignments (
  member_id text primary key,
  name text not null,
  role text not null check (role in ('Group Leader', 'Collector', 'Processor', 'Annotator', 'QC', 'Secretary')),
  team text not null check (team in ('Management', 'Collection', 'Processing', 'Annotation', 'QC')),
  responsibility text not null,
  assigned_sources text,
  assigned_batches text,
  note text
);

alter table public.member_assignments enable row level security;

grant select on public.member_assignments to authenticated;
grant all privileges on public.member_assignments to service_role;

do $$ begin
  create policy "authenticated_read_member_assignments"
  on public.member_assignments for select to authenticated using (true);
exception when duplicate_object then null;
end $$;

insert into public.member_assignments (member_id, name, role, team, responsibility, assigned_sources, assigned_batches, note)
values
  ('C01', 'Collector 01', 'Collector', 'Collection', 'Thu thập bài theo batch được giao', null, null, 'Nhóm thu thập 1/4'),
  ('C02', 'Collector 02', 'Collector', 'Collection', 'Thu thập bài theo batch được giao', null, null, 'Nhóm thu thập 2/4'),
  ('C03', 'Collector 03', 'Collector', 'Collection', 'Thu thập bài theo batch được giao', null, null, 'Nhóm thu thập 3/4'),
  ('C04', 'Collector 04', 'Collector', 'Collection', 'Thu thập bài theo batch được giao', null, null, 'Nhóm thu thập 4/4'),
  ('P01', 'Processor 01', 'Processor', 'Processing', 'Xử lý dữ liệu theo batch được giao', null, null, 'Nhóm xử lý 1/4'),
  ('P02', 'Processor 02', 'Processor', 'Processing', 'Xử lý dữ liệu theo batch được giao', null, null, 'Nhóm xử lý 2/4'),
  ('P03', 'Processor 03', 'Processor', 'Processing', 'Xử lý dữ liệu theo batch được giao', null, null, 'Nhóm xử lý 3/4'),
  ('P04', 'Processor 04', 'Processor', 'Processing', 'Xử lý dữ liệu theo batch được giao', null, null, 'Nhóm xử lý 4/4'),
  ('A01', 'Annotator 01', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 1/7'),
  ('A02', 'Annotator 02', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 2/7'),
  ('A03', 'Annotator 03', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 3/7'),
  ('A04', 'Annotator 04', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 4/7'),
  ('A05', 'Annotator 05', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 5/7'),
  ('A06', 'Annotator 06', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 6/7'),
  ('A07', 'Annotator 07', 'Annotator', 'Annotation', 'Gán nhãn headline theo batch được giao', null, null, 'Nhóm gán nhãn 7/7')
on conflict (member_id) do update set
  name = excluded.name,
  role = excluded.role,
  team = excluded.team,
  responsibility = excluded.responsibility,
  assigned_sources = excluded.assigned_sources,
  assigned_batches = excluded.assigned_batches,
  note = excluded.note;

commit;
