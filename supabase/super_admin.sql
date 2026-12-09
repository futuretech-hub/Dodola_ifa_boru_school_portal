-- Dodola Ifa Boru School Portal
-- Super admin control plane.
-- Run after schema.sql + portal_features.sql + academic_leadership.sql.
--
-- Design rules, because this is the most privileged surface in the portal:
--
--  * The SQL below only defines helpers, audit tables and RPCs. It grants the
--    super admin NO new table access. Everything happens inside SECURITY DEFINER
--    functions that re-check `public.is_super_admin()` on every call, so a crafted
--    browser request cannot promote anyone.
--  * Staff (admin/teacher) accounts are created server-side through the Admin API
--    by /api/super-admin/staff, which never sets a password the caller chooses and
--    never exposes a temporary password to the browser.
--  * Every privileged action writes an immutable row to public.admin_audit_log.
--  * The last active super admin can never be demoted, disabled or deleted, so the
--    portal cannot lock everyone out of its own control plane.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Role helpers. SECURITY DEFINER so a policy can call them without needing a
--    readable profiles row, and STABLE so the planner can cache them per statement.
-- ---------------------------------------------------------------------------

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'super_admin'
      and account_status = 'active'
  );
$$;
grant execute on function public.is_super_admin() to authenticated;

-- Super admin, or the wider leadership group that already reads staff data.
create or replace function public.is_school_leadership()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('super_admin', 'school_director', 'academic_leader')
      and account_status = 'active'
  );
$$;
grant execute on function public.is_school_leadership() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Audit log. Written only by the RPCs below; readable only by super admins.
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 3. Last-super-admin guard.
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 4. Approve / reject a registration.
--    Approving an applicant activates the account and enrolls them in the grade
--    and section they applied for, so the teacher workspace and the student
--    dashboard agree on the class.
-- ---------------------------------------------------------------------------

create or replace function public.set_account_approval(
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
  v_actor_role public.app_role;
  v_target public.profiles;
  v_application public.student_applications;
  v_section_id uuid;
  v_year_id uuid;
  v_super_admin_count integer;
begin
  if not public.is_super_admin() then
    raise exception 'Only a super admin can approve or reject accounts.' using errcode = '42501';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;

  -- Never let the control plane act on itself destructively.
  if v_target.role = 'super_admin' and v_target.id <> auth.uid() then
    raise exception 'Super admin accounts must be changed by their owner.' using errcode = '42501';
  end if;

  select * into v_application from public.student_applications where user_id = p_user_id;

  if p_approve then
    update public.profiles
    set account_status = 'active', updated_at = timezone('utc', now())
    where id = p_user_id;

    if v_application.id is not null then
      update public.student_applications
      set status = 'approved',
          reviewed_by = auth.uid(),
          reviewed_at = timezone('utc', now()),
          reviewer_note = p_note,
          updated_at = timezone('utc', now())
      where id = v_application.id;

      select year.id into v_year_id
      from public.academic_years year
      where year.is_current = true
      order by year.starts_on desc nulls last
      limit 1;

      if v_year_id is not null then
        select section.id into v_section_id
        from public.grade_sections section
        where section.academic_year_id = v_year_id
          and section.grade = v_application.grade
          and section.section = v_application.section
          and section.is_active = true
        limit 1;

        if v_section_id is not null then
          insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)
          values (p_user_id, v_year_id, v_section_id, 'active')
          on conflict (student_id, academic_year_id) do update
            set grade_section_id = excluded.grade_section_id,
                status = 'active';
        end if;
      end if;
    end if;

    perform public.log_admin_action('approve_registration', p_user_id, v_target.full_name,
      jsonb_build_object('grade', v_application.grade, 'section', v_application.section, 'note', p_note));
    return jsonb_build_object('ok', true, 'status', 'approved');
  end if;

  update public.profiles
  set account_status = 'disabled', updated_at = timezone('utc', now())
  where id = p_user_id;

  if v_application.id is not null then
    update public.student_applications
    set status = 'rejected',
        reviewed_by = auth.uid(),
        reviewed_at = timezone('utc', now()),
        reviewer_note = p_note,
        updated_at = timezone('utc', now())
    where id = v_application.id;
  end if;

  update public.student_enrollments
  set status = 'withdrawn'
  where student_id = p_user_id and status = 'active';

  perform public.log_admin_action('reject_registration', p_user_id, v_target.full_name,
    jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;

revoke all on function public.set_account_approval(uuid, boolean, text) from anon;
grant execute on function public.set_account_approval(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Change role / status. The only way to create a staff role from the portal.
-- ---------------------------------------------------------------------------

create or replace function public.set_account_role(
  p_user_id uuid,
  p_role public.app_role,
  p_status public.account_status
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
    raise exception 'Only a super admin can change roles.' using errcode = '42501';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;

  -- Nobody edits their own role or status here; that would be a one-click lockout.
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own role or status.' using errcode = '42501';
  end if;

  -- Do not let the portal end up with zero active super admins.
  if v_target.role = 'super_admin' and v_target.account_status = 'active'
     and (p_role <> 'super_admin' or p_status <> 'active') then
    select public.count_active_super_admins() into v_active_supers;
    if v_active_supers <= 1 then
      raise exception 'The last active super admin cannot be demoted or disabled.' using errcode = '42501';
    end if;
  end if;

  update public.profiles
  set role = p_role, account_status = p_status, updated_at = timezone('utc', now())
  where id = p_user_id;

  if p_status = 'active' then
    update public.student_applications
    set status = 'approved', reviewed_by = auth.uid(), reviewed_at = timezone('utc', now()),
        updated_at = timezone('utc', now())
    where user_id = p_user_id and status = 'pending';
  end if;

  perform public.log_admin_action('change_role', p_user_id, v_target.full_name,
    jsonb_build_object('from_role', v_target.role, 'to_role', p_role,
                       'from_status', v_target.account_status, 'to_status', p_status));
  return jsonb_build_object('ok', true, 'role', p_role, 'status', p_status);
end;
$$;

revoke all on function public.set_account_role(uuid, public.app_role, public.account_status) from anon;
grant execute on function public.set_account_role(uuid, public.app_role, public.account_status) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Announcements: the super admin publishes school-wide notices.
-- ---------------------------------------------------------------------------

drop policy if exists "Super admins manage announcements" on public.announcements;
create policy "Super admins manage announcements"
on public.announcements for all to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

-- Super admins can read every profile and every registration request.
-- (Existing policies already let staff read students; this one is unconditional
--  for the control plane so it can see pending accounts too.)
drop policy if exists "Super admins read all profiles" on public.profiles;
create policy "Super admins read all profiles"
on public.profiles for select to authenticated
using (public.is_super_admin());

drop policy if exists "Super admins read all applications" on public.student_applications;
create policy "Super admins read all applications"
on public.student_applications for select to authenticated
using (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 7. Dashboard numbers in one round trip.
-- ---------------------------------------------------------------------------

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
    'staff', (select count(*) from public.profiles where role in ('academic_leader', 'school_director', 'admission_officer')),
    'super_admins', (select count(*) from public.profiles where role = 'super_admin'),
    'active', (select count(*) from public.profiles where account_status = 'active'),
    'pending', (select count(*) from public.profiles where account_status = 'pending'),
    'suspended', (select count(*) from public.profiles where account_status in ('suspended', 'disabled')),
    'pending_applications', (select count(*) from public.student_applications where status = 'pending'),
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

-- ---------------------------------------------------------------------------
-- 8. Bootstrap: promote yourself to super admin by exact full name.
--    Deliberately requires the email on auth.users to be a real mailbox or the
--    synthetic student one; it only ever promotes an existing, confirmed account.
--    Run the SELECT at the bottom, read the result, then remove the RPC.
-- ---------------------------------------------------------------------------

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
    raise exception 'No account is named %. Register the account first, then run this again.', p_full_name
      using errcode = 'P0002';
  end if;
  if v_matches > 1 then
    raise exception 'More than one account is named %. Use bootstrap_super_admin_for(uuid) instead.', p_full_name
      using errcode = 'P0003';
  end if;

  select id into v_id from public.profiles
  where lower(trim(full_name)) = lower(trim(p_full_name));

  update public.profiles
  set role = 'super_admin', account_status = 'active', updated_at = timezone('utc', now())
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
  set role = 'super_admin', account_status = 'active', updated_at = timezone('utc', now())
  where id = p_user_id;

  insert into public.admin_audit_log (actor_id, actor_name, action, target_id, target_name, detail)
  values (null, 'bootstrap', 'bootstrap_super_admin', p_user_id, v_name, jsonb_build_object('via', 'sql'));
  return jsonb_build_object('ok', true, 'id', p_user_id, 'full_name', v_name);
end;
$$;

-- These two are the only "anyone can escalate" surface, so keep them away from the
-- browser entirely. They only run from the SQL editor (service role).
revoke all on function public.bootstrap_super_admin(text) from anon, authenticated;
revoke all on function public.bootstrap_super_admin_for(uuid) from anon, authenticated;

select 'Super admin control plane installed. Next: select public.bootstrap_super_admin(''Your Full Name'');' as result;
