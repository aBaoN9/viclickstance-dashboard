-- Track Google Drive upload result for raw collection records.
alter table public.raw_articles
  add column if not exists drive_upload_status text not null default 'PENDING',
  add column if not exists drive_error text,
  add column if not exists drive_uploaded_at timestamptz;

alter table public.raw_articles
  drop constraint if exists raw_articles_drive_upload_status_check;

alter table public.raw_articles
  add constraint raw_articles_drive_upload_status_check
  check (drive_upload_status in ('PENDING', 'SUCCESS', 'FAILED', 'SKIPPED'));

comment on column public.raw_articles.drive_upload_status is 'Google Drive sync state for this raw record: PENDING, SUCCESS, FAILED, or SKIPPED.';
comment on column public.raw_articles.drive_error is 'Last Google Drive upload error message, if any.';
comment on column public.raw_articles.drive_uploaded_at is 'Timestamp when raw artifacts were uploaded to Google Drive successfully.';
