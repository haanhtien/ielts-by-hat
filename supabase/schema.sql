-- ==========================================================
-- IELTS by HAT — Supabase Setup Script (Run once in SQL Editor)
-- ==========================================================

-- 1. Create database table for users, groups, tests & submissions
create table if not exists public.ielts_store (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security with no public policies so ONLY the backend
-- (using SUPABASE_SERVICE_ROLE_KEY) can read/write answer keys & user data.
alter table public.ielts_store enable row level security;
grant usage on schema public to service_role;
grant all on table public.ielts_store to service_role;

-- 2. Create public storage bucket for Audio, PDFs, Diagrams & Speaking Recordings
insert into storage.buckets (id, name, public)
values ('ielts-uploads', 'ielts-uploads', true)
on conflict (id) do update set public = true;

-- Allow browsers to stream/view uploaded audio, images, and PDFs
drop policy if exists "Public Read IELTS Uploads" on storage.objects;
create policy "Public Read IELTS Uploads"
on storage.objects for select
using (bucket_id = 'ielts-uploads');
