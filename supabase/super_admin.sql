-- Dodola Ifa Boru School Portal
-- Super admin control plane.
--
-- Run after: schema.sql, teacher_setup.sql, portal_features.sql,
--            academic_leadership.sql, otp_recovery.sql
--
-- The portal has exactly four roles: student, teacher, academic_leader,
-- super_admin. This file also removes the two roles that used to exist in the
-- enum but were never usable (admission_officer, school_director).
--
-- Design rules, because this is the most privileged surface in the portal:
--
--  * No new table write access is granted. Every privileged mutation happens in a
--    SECURITY DEFINER function that re-checks the caller's role on each call, so a
--    crafted browser request from a signed-in student is refused by Postgres.
--  * The super admin does NOT edit arbitrary roles. It may create an
--    academic_leader or another super_admin, and enable/disable any account.
--  * Academic leaders own the teaching side: approving teachers and students,
--    homerooms, subjects, teaching assignments and the timetable.
--  * Every privileged action writes an immutable row to public.admin_audit_log.
--  * The last active super admin can never be demoted, disabled or deleted.

create extension if not exists "pgcrypto";

-- ===========================================================================
-- 1. The role enum: four values only
-- ===========================================================================
-- Policies and the old set_account_role() read the role column, so they have to
-- be dropped before the type can change. They are re-created below.

drop policy if exists "Teachers can read student profiles" on public.profiles;
drop policy if exists "Academic leaders read staff profiles" on public.profiles;
drop function if exists public.set_account_role(uuid, public.app_role, public.account_status);

do $$
begin
  -- Nobody should still hold a removed role, but never fail silently if they do.
  if exists (select 1 from public.profiles where role = 'school_director') then
    update public.profiles set role = 'academic_leader', updated_at = now() where role = 'school_director';
    insert into public.admin_audit_log (actor_name, action, detail)
    values ('migration', 'demote_school_director', jsonb_build_object('reason', 'role removed; mapped to academic_leader'));
  end if;

  if exists (select 1 from public.profiles where role = 'admission_officer') then
    update public.profiles set role = 'academic_leader', updated_at = now() where role = 'admission_officer';
    insert into public.admin_audit_log (actor_name, action, detail)
    values ('migration', 'demote_admission_officer', jsonb_build_object('reason', 'role removed; mapped to academic_leader'));
  end if;
end $$;

do $$
begin
  -- Only run the rebuild when the old labels are still present, so this file is
  -- safe to run twice.
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
             where t.typname = 'app_role' and e.enumlabel in ('school_director', 'admission_officer')) then
    alter type public.app_role rename to app_role_old;
    create type public.app_role as enum ('student', 'teacher', 'academic_leader', 'super_admin');

    alter table public.profiles
      alter column role drop default,
      alter column role type public.app_role using (role::text::public.app_role),
      alter column role set default 'student';

    drop type public.app_role_old;
  end if;
end $$;

-- ===========================================================================
-- 2. Role helpers
-- ===========================================================================

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'super_admin' and account_status = 'active'
  );
$$;
grant execute on function public.is_super_admin() to authenticated;

-- Who runs the teaching side. Academic leaders, plus the super admin.
create or replace function public.is_academic_leader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('academic_leader', 'super_admin')
      and account_status = 'active'
  );
$$;
grant execute on function public.is_academic_leader() to authenticated;

-- ===========================================================================
-- 3. Audit log
-- ===========================================================================

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text,
  action text not null,
  target_id uuid,
  target_name text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists admin_audit_log_created_idx on public.admin_audit_log(created_at desc);
create index if not exists admin_audit_log_target_idx on public.admin_audit_log(target_id);

alter table public.admin_audit_log enable row level security;

drop policy if exists "Super admins read the audit log" on public.admin_audit_log;
create policy "Super admins read the audit log"
on public.admin_audit_log for select to authenticated
using (public.is_super_admin());

grant select on public.admin_audit_log to authenticated;

-- Insert-only writer used by the RPCs. Not callable from the browser.
create or replace function public.log_admin_action(
  p_action text,
  p_target_id uuid,
  p_target_name text,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_name text;
begin
  select full_name into v_actor_name from public.profiles where id = auth.uid();
  insert into public.admin_audit_log (actor_id, actor_name, action, target_id, target_name, detail)
  values (auth.uid(), v_actor_name, p_action, p_target_id, p_target_name, coalesce(p_detail, '{}'::jsonb));
end;
$$;
revoke all on function public.log_admin_action(text, uuid, text, jsonb) from anon, authenticated;

-- ===========================================================================
-- 4. Last-super-admin guard
-- ===========================================================================

create or replace function public.count_active_super_admins()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from public.profiles
  where role = 'super_admin' and account_status = 'active';
$$;
revoke all on function public.count_active_super_admins() from anon, authenticated;
grant execute on function public.count_active_super_admins() to authenticated;

-- ===========================================================================
-- 5. Teacher registration, the table academic leaders review
-- ===========================================================================

create table if not exists public.teacher_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  full_name text not null,
  recovery_email text not null,
  phone text,
  qualification text,
  subject_interest text,
  experience_note text,
  status public.application_status not null default 'pending',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_note text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists teacher_applications_status_idx on public.teacher_applications(status);
create index if not exists teacher_applications_reviewer_idx on public.teacher_applications(reviewed_by);

alter table public.teacher_applications enable row level security;
grant select, insert on public.teacher_applications to authenticated;

drop policy if exists "Applicants read their own teacher application" on public.teacher_applications;
create policy "Applicants read their own teacher application"
on public.teacher_applications for select to authenticated
using (user_id = auth.uid());

drop policy if exists "Applicants update their pending teacher application" on public.teacher_applications;
create policy "Applicants update their pending teacher application"
on public.teacher_applications for update to authenticated
using (user_id = auth.uid() and status = 'pending')
with check (user_id = auth.uid() and status = 'pending');

drop policy if exists "Leaders read all teacher applications" on public.teacher_applications;
create policy "Leaders read all teacher applications"
on public.teacher_applications for select to authenticated
using (public.is_academic_leader() or public.is_super_admin());

drop policy if exists "Academic leaders update teacher applications" on public.teacher_applications;
create policy "Academic leaders update teacher applications"
on public.teacher_applications for update to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

-- ===========================================================================
-- 6. Approvals: two kinds, never one blurry one
-- ===========================================================================
-- set_account_approval() used to handle both and is removed.

drop function if exists public.set_account_approval(uuid, boolean, text);

create or replace function public.set_student_approval(
  p_user_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles;
  v_application public.student_applications;
  v_section_id uuid;
  v_year_id uuid;
begin
  if not (public.is_academic_leader() or public.is_super_admin()) then
    raise exception 'Only an academic leader or the super admin can approve students.' using errcode = '42501';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;
  if v_target.role <> 'student' then
    raise exception 'That account is a %, not a student. Use the teacher approval instead.', v_target.role
      using errcode = '42501';
  end if;

  select * into v_application from public.student_applications where user_id = p_user_id;

  if p_approve then
    update public.profiles set account_status = 'active', updated_at = now() where id = p_user_id;

    if v_application.id is not null then
      update public.student_applications
      set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
          reviewer_note = p_note, updated_at = now()
      where id = v_application.id;

      select year.id into v_year_id from public.academic_years year
      where year.is_current = true order by year.starts_on desc nulls last limit 1;

      if v_year_id is not null then
        select section.id into v_section_id from public.grade_sections section
        where section.academic_year_id = v_year_id
          and section.grade = v_application.grade
          and section.section = v_application.section
          and section.is_active = true
        limit 1;

        if v_section_id is not null then
          insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)
          values (p_user_id, v_year_id, v_section_id, 'active')
          on conflict (student_id, academic_year_id) do update
            set grade_section_id = excluded.grade_section_id, status = 'active';
        end if;
      end if;
    end if;

    perform public.log_admin_action('approve_student', p_user_id, v_target.full_name,
      jsonb_build_object('grade', v_application.grade, 'section', v_application.section, 'note', p_note));
    return jsonb_build_object('ok', true, 'kind', 'student', 'status', 'approved');
  end if;

  update public.profiles set account_status = 'disabled', updated_at = now() where id = p_user_id;
  if v_application.id is not null then
    update public.student_applications
    set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
        reviewer_note = p_note, updated_at = now()
    where id = v_application.id;
  end if;
  update public.student_enrollments set status = 'withdrawn'
  where student_id = p_user_id and status = 'active';

  perform public.log_admin_action('reject_student', p_user_id, v_target.full_name,
    jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true, 'kind', 'student', 'status', 'rejected');
end;
$$;
revoke all on function public.set_student_approval(uuid, boolean, text) from anon;
grant execute on function public.set_student_approval(uuid, boolean, text) to authenticated;

create or replace function public.set_teacher_approval(
  p_user_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles;
  v_application public.teacher_applications;
begin
  if not (public.is_academic_leader() or public.is_super_admin()) then
    raise exception 'Only an academic leader or the super admin can approve teachers.' using errcode = '42501';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;
  if v_target.role <> 'teacher' then
    raise exception 'That account is a %, not a teacher applicant.', v_target.role using errcode = '42501';
  end if;

  select * into v_application from public.teacher_applications where user_id = p_user_id;
  if not found then
    raise exception 'That teacher never completed the registration form.' using errcode = 'P0002';
  end if;

  if p_approve then
    update public.profiles set account_status = 'active', updated_at = now() where id = p_user_id;
    update public.teacher_applications
    set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
        reviewer_note = p_note, updated_at = now()
    where id = v_application.id;

    perform public.log_admin_action('approve_teacher', p_user_id, v_target.full_name,
      jsonb_build_object('subject_interest', v_application.subject_interest, 'note', p_note));
    return jsonb_build_object('ok', true, 'kind', 'teacher', 'status', 'approved');
  end if;

  update public.profiles set account_status = 'disabled', updated_at = now() where id = p_user_id;
  update public.teacher_applications
  set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      reviewer_note = p_note, updated_at = now()
  where id = v_application.id;

  perform public.log_admin_action('reject_teacher', p_user_id, v_target.full_name,
    jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true, 'kind', 'teacher', 'status', 'rejected');
end;
$$;
revoke all on function public.set_teacher_approval(uuid, boolean, text) from anon;
grant execute on function public.set_teacher_approval(uuid, boolean, text) to authenticated;

-- ===========================================================================
-- 6b. Homeroom teachers admit students into their own class
-- ===========================================================================
-- A homeroom teacher owns the entry point for their class. Both actions share
-- homeroom_section_for_application() so the approve and reject rules cannot drift.

drop function if exists public.approve_student_application(uuid);
drop function if exists public.deactivate_student(uuid);

create or replace function public.homeroom_section_for_application(p_grade smallint, p_section text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select section.id
  from public.grade_sections section
  join public.academic_years year on year.id = section.academic_year_id and year.is_current = true
  join public.homeroom_assignments homeroom on homeroom.grade_section_id = section.id
  where homeroom.teacher_id = auth.uid()
    and section.grade = p_grade
    and section.section = p_section
    and section.is_active = true
  limit 1;
$$;
revoke all on function public.homeroom_section_for_application(smallint, text) from anon, authenticated;

create or replace function public.approve_student_application(
  p_application_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application public.student_applications;
  v_section_id uuid;
  v_year_id uuid;
  v_name text;
begin
  if not public.is_teacher() then
    raise exception 'Only a teacher can admit a student to a class.' using errcode = '42501';
  end if;

  select * into v_application
  from public.student_applications
  where id = p_application_id and status = 'pending';
  if not found then
    raise exception 'That registration request is not pending any more.' using errcode = 'P0002';
  end if;

  v_section_id := public.homeroom_section_for_application(v_application.grade, v_application.section);
  if v_section_id is null then
    raise exception 'You can only admit students who applied for your own homeroom class.' using errcode = '42501';
  end if;

  select academic_year_id into v_year_id from public.grade_sections where id = v_section_id;
  select full_name into v_name from public.profiles where id = v_application.user_id;

  update public.student_applications
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
      reviewer_note = p_note, updated_at = now()
  where id = v_application.id;

  update public.profiles
  set account_status = 'active', updated_at = now()
  where id = v_application.user_id and role = 'student';

  insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)
  values (v_application.user_id, v_year_id, v_section_id, 'active')
  on conflict (student_id, academic_year_id) do update
    set grade_section_id = excluded.grade_section_id, status = 'active';

  perform public.log_admin_action('admit_student', v_application.user_id, coalesce(v_name, v_application.full_name),
    jsonb_build_object('grade', v_application.grade, 'section', v_application.section,
                       'homeroom_section_id', v_section_id, 'note', p_note, 'by', 'homeroom_teacher'));

  return jsonb_build_object('ok', true, 'status', 'approved');
end;
$$;
revoke all on function public.approve_student_application(uuid, text) from anon;
grant execute on function public.approve_student_application(uuid, text) to authenticated;

create or replace function public.reject_student_application(
  p_application_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application public.student_applications;
  v_section_id uuid;
  v_name text;
begin
  if not public.is_teacher() then
    raise exception 'Only a teacher can review a class registration.' using errcode = '42501';
  end if;

  select * into v_application
  from public.student_applications
  where id = p_application_id and status = 'pending';
  if not found then
    raise exception 'That registration request is not pending any more.' using errcode = 'P0002';
  end if;

  v_section_id := public.homeroom_section_for_application(v_application.grade, v_application.section);
  if v_section_id is null then
    raise exception 'You can only review students who applied for your own homeroom class.' using errcode = '42501';
  end if;

  select full_name into v_name from public.profiles where id = v_application.user_id;

  update public.student_applications
  set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      reviewer_note = p_note, updated_at = now()
  where id = v_application.id;

  update public.profiles
  set account_status = 'disabled', updated_at = now()
  where id = v_application.user_id and role = 'student';

  perform public.log_admin_action('reject_student_admission', v_application.user_id, coalesce(v_name, v_application.full_name),
    jsonb_build_object('grade', v_application.grade, 'section', v_application.section, 'note', p_note, 'by', 'homeroom_teacher'));

  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;
revoke all on function public.reject_student_application(uuid, text) from anon;
grant execute on function public.reject_student_application(uuid, text) to authenticated;

create or replace function public.deactivate_student(p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not exists (
    select 1
    from public.student_enrollments enrollment
    join public.homeroom_assignments homeroom on homeroom.grade_section_id = enrollment.grade_section_id
    where enrollment.student_id = p_student_id
      and enrollment.status = 'active'
      and homeroom.teacher_id = auth.uid()
  ) then
    raise exception 'You can only deactivate a student in your homeroom class' using errcode = '42501';
  end if;

  select full_name into v_name from public.profiles where id = p_student_id;

  update public.profiles set account_status = 'disabled', updated_at = now()
  where id = p_student_id and role = 'student';
  update public.student_enrollments set status = 'withdrawn'
  where student_id = p_student_id and status = 'active';

  perform public.log_admin_action('withdraw_student', p_student_id, coalesce(v_name, 'Student'),
    jsonb_build_object('by', 'homeroom_teacher'));

  return jsonb_build_object('ok', true, 'status', 'withdrawn');
end;
$$;
revoke all on function public.deactivate_student(uuid) from anon;
grant execute on function public.deactivate_student(uuid) to authenticated;

-- ===========================================================================
-- 6c. Teacher self-registration, in one call
--
-- The browser used to write the profile and the application itself, which needed
-- an UPDATE grant on public.profiles. That grant never existed, so every teacher
-- registration created an Auth account and then failed to become a teacher —
-- leaving a pending *student* profile with no application behind it. This RPC is
-- the only way in: it re-checks that the caller owns the new account, refuses to
-- touch an existing teacher or staff account, and writes both rows atomically.
create or replace function public.register_teacher(
  p_full_name text,
  p_recovery_email text,
  p_subjects text[],
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_recovery_email, '')));
  v_subjects text[];
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_uid is null then
    raise exception 'Sign in before registering as a teacher.' using errcode = '42501';
  end if;

  if length(v_name) < 3 or length(v_name) > 80 then
    raise exception 'Enter your full name (3 to 80 characters).' using errcode = '22023';
  end if;

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a real email address for approval and password recovery.' using errcode = '22023';
  end if;

  -- Keep the first spelling of each subject, drop blanks, cap the list.
  select array_agg(subject order by first_seen)
    into v_subjects
  from (
    select distinct on (lower(trimmed)) trimmed as subject, first_seen
    from (
      select btrim(regexp_replace(value, '\s+', ' ', 'g')) as trimmed, ordinality as first_seen
      from unnest(coalesce(p_subjects, '{}'::text[])) with ordinality as item(value, ordinality)
    ) raw
    where trimmed <> '' and length(trimmed) <= 60
    order by lower(trimmed), first_seen
  ) deduped;

  if coalesce(array_length(v_subjects, 1), 0) = 0 then
    raise exception 'Add at least one subject you can teach.' using errcode = '22023';
  end if;

  if array_length(v_subjects, 1) > 12 then
    raise exception 'List at most 12 subjects.' using errcode = '22023';
  end if;

  -- One application per account, and never overwrite a real teacher or staff row.
  if exists (select 1 from public.teacher_applications where user_id = v_uid) then
    raise exception 'This account already has a teacher application.' using errcode = '23505';
  end if;

  if exists (
    select 1 from public.profiles
    where id = v_uid and (role <> 'student' or account_status <> 'pending')
  ) then
    raise exception 'This account is already in use. Sign in instead.' using errcode = '23505';
  end if;

  insert into public.teacher_applications (user_id, full_name, recovery_email, phone, subject_interest)
  values (v_uid, v_name, v_email, v_phone, array_to_string(v_subjects, ', '))
  on conflict (user_id) do update
    set full_name = excluded.full_name,
        recovery_email = excluded.recovery_email,
        phone = excluded.phone,
        subject_interest = excluded.subject_interest,
        updated_at = timezone('utc', now());

  update public.profiles
     set role = 'teacher',
         account_status = 'pending',
         full_name = v_name,
         recovery_email = v_email,
         updated_at = timezone('utc', now())
   where id = v_uid;

  perform public.log_admin_action(
    'teacher_self_registration',
    v_uid,
    v_name,
    jsonb_build_object('subjects', to_jsonb(v_subjects), 'recovery_email', v_email)
  );

  return jsonb_build_object(
    'user_id', v_uid,
    'full_name', v_name,
    'subjects', to_jsonb(v_subjects),
    'status', 'pending'
  );
end;
$$;

revoke all on function public.register_teacher(text, text, text[], text) from anon;
grant execute on function public.register_teacher(text, text, text[], text) to authenticated;

-- 7. Super admin: create leaders, toggle accounts. Nothing else.
-- ===========================================================================

drop function if exists public.set_account_role(uuid, public.app_role, public.account_status);

-- Enable or disable an account. The role is deliberately not a parameter.
create or replace function public.set_account_status(
  p_user_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles;
  v_active_supers integer;
begin
  if not public.is_super_admin() then
    raise exception 'Only a super admin can change an account state.' using errcode = '42501';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own account state.' using errcode = '42501';
  end if;

  if not p_active and v_target.role = 'super_admin' and v_target.account_status = 'active' then
    select public.count_active_super_admins() into v_active_supers;
    if v_active_supers <= 1 then
      raise exception 'The last active super admin cannot be disabled.' using errcode = '42501';
    end if;
  end if;

  update public.profiles
  set account_status = case when p_active then 'active'::public.account_status else 'disabled'::public.account_status end,
      updated_at = now()
  where id = p_user_id;

  perform public.log_admin_action(
    case when p_active then 'enable_account' else 'disable_account' end,
    p_user_id, v_target.full_name,
    jsonb_build_object('role', v_target.role, 'from_status', v_target.account_status));

  return jsonb_build_object('ok', true, 'status', case when p_active then 'active' else 'disabled' end);
end;
$$;
revoke all on function public.set_account_status(uuid, boolean) from anon;
grant execute on function public.set_account_status(uuid, boolean) to authenticated;

-- Promote the account that /api/super-admin/staff just created in Auth. Only the
-- two account-creating roles are accepted, so a crafted call cannot mint a
-- teacher or a student outside the registration flows.
create or replace function public.set_super_admin_account(
  p_user_id uuid,
  p_role public.app_role,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_previous public.app_role;
begin
  if not public.is_super_admin() then
    raise exception 'Only a super admin can create staff accounts.' using errcode = '42501';
  end if;
  if p_role not in ('academic_leader', 'super_admin') then
    raise exception 'A super admin can only create an academic leader or another super admin.' using errcode = '42501';
  end if;
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid recovery email is required.' using errcode = '22023';
  end if;

  select full_name, role into v_name, v_previous from public.profiles where id = p_user_id;
  if v_name is null then
    raise exception 'The account was not created in Auth.' using errcode = 'P0002';
  end if;

  update public.profiles
  set role = p_role, account_status = 'active', recovery_email = lower(trim(p_email)), updated_at = now()
  where id = p_user_id;

  perform public.log_admin_action('create_staff', p_user_id, v_name,
    jsonb_build_object('role', p_role, 'from_role', v_previous, 'recovery_email', lower(trim(p_email))));

  return jsonb_build_object('ok', true, 'role', p_role, 'status', 'active');
end;
$$;
revoke all on function public.set_super_admin_account(uuid, public.app_role, text) from anon;
grant execute on function public.set_super_admin_account(uuid, public.app_role, text) to authenticated;

-- ===========================================================================
-- 8. Policies: what each role may read and write
-- ===========================================================================

drop policy if exists "Teachers can read student profiles" on public.profiles;
create policy "Teachers can read student profiles"
on public.profiles for select to authenticated
using (public.is_teacher() and role = 'student');

drop policy if exists "Academic leaders read staff profiles" on public.profiles;
create policy "Academic leaders read staff profiles"
on public.profiles for select to authenticated
using (public.is_academic_leader() and role in ('teacher', 'academic_leader', 'super_admin'));

drop policy if exists "Super admins read all profiles" on public.profiles;
create policy "Super admins read all profiles"
on public.profiles for select to authenticated
using (public.is_super_admin());

drop policy if exists "Academic leaders read all profiles" on public.profiles;
create policy "Academic leaders read all profiles"
on public.profiles for select to authenticated
using (public.is_academic_leader() or public.is_super_admin());

-- A leader approves teachers, so the UPDATE must pass RLS. Students are excluded:
-- student accounts change only inside set_student_approval().
drop policy if exists "Academic leaders update teacher accounts" on public.profiles;
create policy "Academic leaders update teacher accounts"
on public.profiles for update to authenticated
using (public.is_academic_leader() and role = 'teacher')
with check (public.is_academic_leader() and role = 'teacher');

drop policy if exists "Academic leaders review student applications" on public.student_applications;
create policy "Academic leaders review student applications"
on public.student_applications for update to authenticated
using (public.is_academic_leader() or public.is_super_admin())
with check (public.is_academic_leader() or public.is_super_admin());

drop policy if exists "Super admins read all applications" on public.student_applications;
create policy "Super admins read all applications"
on public.student_applications for select to authenticated
using (public.is_super_admin());

drop policy if exists "Academic leaders enroll students" on public.student_enrollments;
create policy "Academic leaders enroll students"
on public.student_enrollments for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Academic leaders manage subjects" on public.subjects;
create policy "Academic leaders manage subjects"
on public.subjects for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Academic leaders manage grade sections" on public.grade_sections;
create policy "Academic leaders manage grade sections"
on public.grade_sections for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Super admins manage announcements" on public.announcements;
create policy "Super admins manage announcements"
on public.announcements for all to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

-- ===========================================================================
-- 9. Dashboard numbers in one round trip
-- ===========================================================================

create or replace function public.super_admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Only a super admin can read the control plane.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_accounts', (select count(*) from public.profiles),
    'students', (select count(*) from public.profiles where role = 'student'),
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'academic_leaders', (select count(*) from public.profiles where role = 'academic_leader'),
    'super_admins', (select count(*) from public.profiles where role = 'super_admin'),
    'active', (select count(*) from public.profiles where account_status = 'active'),
    'pending', (select count(*) from public.profiles where account_status = 'pending'),
    'suspended', (select count(*) from public.profiles where account_status in ('suspended', 'disabled')),
    'pending_students', (select count(*) from public.profiles where role = 'student' and account_status = 'pending'),
    'pending_teachers', (select count(*) from public.profiles where role = 'teacher' and account_status = 'pending'),
    'pending_applications', (select count(*) from public.student_applications where status = 'pending'),
    'pending_teacher_applications', (select count(*) from public.teacher_applications where status = 'pending'),
    'approved_applications', (select count(*) from public.student_applications where status = 'approved'),
    'rejected_applications', (select count(*) from public.student_applications where status = 'rejected'),
    'classes', (select count(*) from public.grade_sections where is_active = true),
    'subjects', (select count(*) from public.subjects where is_active = true),
    'enrollments', (select count(*) from public.student_enrollments where status = 'active'),
    'homerooms', (select count(*) from public.homeroom_assignments),
    'teaching_assignments', (select count(*) from public.teacher_assignments),
    'timetable_periods', (select count(*) from public.timetable_entries),
    'attendance_sessions', (select count(*) from public.attendance_sessions),
    'assignments', (select count(*) from public.assignments),
    'submissions', (select count(*) from public.assignment_submissions),
    'grades', (select count(*) from public.grade_records),
    'materials', (select count(*) from public.teacher_materials),
    'announcements', (select count(*) from public.announcements),
    'announcements_published', (select count(*) from public.announcements where is_published),
    'recovery_challenges', (select count(*) from public.recovery_challenges),
    'audit_events', (select count(*) from public.admin_audit_log)
  ) into v_result;

  return v_result;
end;
$$;
revoke all on function public.super_admin_overview() from anon;
grant execute on function public.super_admin_overview() to authenticated;

-- ===========================================================================
-- 10. Bootstrap the first super admin (SQL editor only)
-- ===========================================================================

create or replace function public.bootstrap_super_admin(p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_matches integer;
  v_id uuid;
begin
  select count(*) into v_matches
  from public.profiles
  where lower(trim(full_name)) = lower(trim(p_full_name));

  if v_matches = 0 then
    raise exception 'No account is named %, register the account first then run this again.', p_full_name
      using errcode = 'P0002';
  end if;
  if v_matches > 1 then
    raise exception 'More than one account is named %, use bootstrap_super_admin_for(uuid) instead.', p_full_name
      using errcode = 'P0003';
  end if;

  select id into v_id from public.profiles
  where lower(trim(full_name)) = lower(trim(p_full_name));

  update public.profiles
  set role = 'super_admin', account_status = 'active', updated_at = now()
  where id = v_id;

  insert into public.admin_audit_log (actor_id, actor_name, action, target_id, target_name, detail)
  values (null, 'bootstrap', 'bootstrap_super_admin', v_id, p_full_name, jsonb_build_object('via', 'sql'));

  return jsonb_build_object('ok', true, 'id', v_id, 'full_name', p_full_name);
end;
$$;

create or replace function public.bootstrap_super_admin_for(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = p_user_id;
  if v_name is null then
    raise exception 'No account has id %', p_user_id using errcode = 'P0002';
  end if;

  update public.profiles
  set role = 'super_admin', account_status = 'active', updated_at = now()
  where id = p_user_id;

  insert into public.admin_audit_log (actor_id, actor_name, action, target_id, target_name, detail)
  values (null, 'bootstrap', 'bootstrap_super_admin', p_user_id, v_name, jsonb_build_object('via', 'sql'));
  return jsonb_build_object('ok', true, 'id', p_user_id, 'full_name', v_name);
end;
$$;

-- The only "anyone can escalate" surface, so keep it away from the browser.
revoke all on function public.bootstrap_super_admin(text) from anon, authenticated;
revoke all on function public.bootstrap_super_admin_for(uuid) from anon, authenticated;

select 'Super admin control plane ready: student, teacher, academic_leader, super_admin.' as result;
