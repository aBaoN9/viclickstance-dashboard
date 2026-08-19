-- ViClickStance processed/annotation schema cache repair.
-- Run this in Supabase SQL Editor when PostgREST reports missing processed_samples columns.

begin;

create extension if not exists pgcrypto;

do $$ begin
  create type public.processing_status as enum ('PASS', 'REVIEW', 'REJECT');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.overall_status as enum ('VALID', 'REVIEW', 'REJECTED');
exception when duplicate_object then null;
end $$;

alter table if exists public.processed_samples
  add column if not exists project_category_status public.processing_status not null default 'PASS',
  add column if not exists headline_model text,
  add column if not exists language_detected text,
  add column if not exists language_confidence numeric(4,3),
  add column if not exists original_image_path text,
  add column if not exists standard_image_path text,
  add column if not exists thumbnail_image_path text,
  add column if not exists image_width integer,
  add column if not exists image_height integer,
  add column if not exists image_file_size bigint,
  add column if not exists image_sha256 text,
  add column if not exists image_phash text,
  add column if not exists image_status text,
  add column if not exists image_duplicate_cluster_id text,
  add column if not exists duplicate_type text,
  add column if not exists duplicate_cluster_id text,
  add column if not exists suspected_republication boolean not null default false,
  add column if not exists event_cluster_id text;

grant all privileges on public.processed_samples to service_role;
grant select on public.processed_samples to authenticated;

notify pgrst, 'reload schema';

commit;
