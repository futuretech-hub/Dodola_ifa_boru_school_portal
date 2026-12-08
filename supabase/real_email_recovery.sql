-- Run this once in Supabase SQL Editor for an existing deployment.
-- The recovery email is stored separately from Auth so normal login remains full-name based.

alter table public.student_profiles
  add column if not exists email text;

grant select, insert, update on public.student_profiles to authenticated;

-- Existing RLS policies already restrict students to their own row. The server-only
-- service-role client used by the recovery API bypasses RLS for exact matching.
