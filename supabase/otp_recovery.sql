-- SMTP OTP password recovery.
-- Run this once in Supabase SQL Editor (or apply with the migration tool).
--
-- Design notes:
--   * Only the SHA-256 hash of the six-digit code is stored, never the code.
--   * The service-role client is the only thing that touches this table; RLS is
--     enabled with no policies and table privileges are revoked from client roles.
--   * A challenge is single use, expires after 10 minutes and is locked after
--     five wrong attempts.

create extension if not exists "pgcrypto";

-- 1. Recovery email for every role, not just students.
--    Teachers and administrators had no way to receive an OTP before.
alter table public.profiles
  add column if not exists recovery_email text;

update public.profiles p
set recovery_email = lower(sp.email)
from public.student_profiles sp
where sp.id = p.id
  and sp.email is not null
  and p.recovery_email is null;

create index if not exists profiles_recovery_email_idx
  on public.profiles (lower(recovery_email));

-- 1b. Table grants for the server role.
--     The project had RLS-only grants applied but no table privileges for
--     `service_role`, so the recovery API failed with "permission denied for
--     table student_profiles" before it could match anything. PostgREST maps the
--     service-role key to the `service_role` Postgres role, and that role needs
--     explicit table grants.
grant select on public.profiles to service_role;
grant select on public.student_profiles to service_role;
grant select on public.student_applications to service_role;
grant select on public.teacher_assignments to service_role;

-- 2. Challenge table.
create table if not exists public.recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts smallint not null default 0,
  resend_count smallint not null default 0,
  ip_hash text,
  expires_at timestamptz not null,
  used_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists recovery_challenges_user_created_idx
  on public.recovery_challenges (user_id, created_at desc);

create index if not exists recovery_challenges_email_created_idx
  on public.recovery_challenges (lower(email), created_at desc);

alter table public.recovery_challenges enable row level security;

-- Only the server may read or write this table. PostgREST maps the service-role
-- key to the `service_role` Postgres role, which needs explicit table grants.
revoke all on public.recovery_challenges from anon, authenticated;
grant select, insert, update, delete on public.recovery_challenges to service_role;

-- 3. Housekeeping. Call from a cron job or pg_cron once a day.
create or replace function public.purge_recovery_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.recovery_challenges
  where created_at < now() - interval '2 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.purge_recovery_challenges() from anon, authenticated;

-- 3b. Schedule the purge. Requires the pg_cron extension, available on hosted
--     Supabase projects. Skip this block if pg_cron cannot be enabled.
create extension if not exists pg_cron;

select cron.unschedule('purge-recovery-challenges')
where exists (select 1 from cron.job where jobname = 'purge-recovery-challenges');

select cron.schedule(
  'purge-recovery-challenges',
  '30 2 * * *',
  $$select public.purge_recovery_challenges()$$
);

-- 4. Accounts that were left with a real Auth address by the previous flow.
--    Read this before healing anything: students must log in with a full name,
--    which only works while the Auth email stays synthetic.
select u.id, u.email as auth_email, p.full_name, p.role
from auth.users u
join public.profiles p on p.id = u.id
where u.email not like '%@students.dodola.local'
  and p.role = 'student';
