-- Dodola Ifa Boru School Portal
-- Academic leadership migration.
-- Run after schema.sql, teacher_setup.sql, and portal_features.sql.
-- Provides timetable management and secure academic-leader controls.

create extension if not exists "pgcrypto";

create table if not exists public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  grade_section_id uuid not null references public.grade_sections(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  weekday smallint not null check (weekday between 1 and 5),
  starts_at time not null,
  ends_at time not null,
  room text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  check (starts_at < ends_at)
);

create index if not exists timetable_entries_section_day_idx
  on public.timetable_entries(grade_section_id, weekday, starts_at);
create index if not exists timetable_entries_teacher_day_idx
  on public.timetable_entries(teacher_id, weekday, starts_at);

alter table public.timetable_entries enable row level security;
grant select, insert, update, delete on public.timetable_entries to authenticated;
grant select, insert, update, delete on public.teacher_assignments to authenticated;
grant select, insert, update, delete on public.homeroom_assignments to authenticated;
grant select on public.profiles to authenticated;
grant select on public.subjects to authenticated;
grant select on public.grade_sections to authenticated;

create or replace function public.is_academic_leader()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('academic_leader', 'school_director', 'super_admin')
      and account_status = 'active'
  );
$$;
grant execute on function public.is_academic_leader() to authenticated;

drop policy if exists "Academic leaders manage timetable" on public.timetable_entries;
create policy "Academic leaders manage timetable"
on public.timetable_entries for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Teachers read their timetable" on public.timetable_entries;
create policy "Teachers read their timetable"
on public.timetable_entries for select to authenticated
using (teacher_id = auth.uid() or public.student_in_section(grade_section_id));

drop policy if exists "Academic leaders manage teacher assignments" on public.teacher_assignments;
create policy "Academic leaders manage teacher assignments"
on public.teacher_assignments for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Academic leaders manage homerooms" on public.homeroom_assignments;
create policy "Academic leaders manage homerooms"
on public.homeroom_assignments for all to authenticated
using (public.is_academic_leader())
with check (public.is_academic_leader());

drop policy if exists "Academic leaders read staff profiles" on public.profiles;
create policy "Academic leaders read staff profiles"
on public.profiles for select to authenticated
using (public.is_academic_leader() and role in ('teacher', 'academic_leader', 'school_director', 'super_admin'));

-- Homeroom attendance can be managed by the assigned homeroom teacher,
-- including teachers who do not also teach a subject in that section.
drop policy if exists "Homeroom teachers manage attendance sessions" on public.attendance_sessions;
create policy "Homeroom teachers manage attendance sessions"
on public.attendance_sessions for all to authenticated
using (
  (teacher_id = auth.uid() and public.is_teacher())
  or exists (select 1 from public.homeroom_assignments h where h.teacher_id = auth.uid() and h.grade_section_id = attendance_sessions.grade_section_id)
)
with check (
  (teacher_id = auth.uid() and public.is_teacher())
  or exists (select 1 from public.homeroom_assignments h where h.teacher_id = auth.uid() and h.grade_section_id = attendance_sessions.grade_section_id)
);

drop policy if exists "Homeroom teachers manage attendance records" on public.attendance_records;
create policy "Homeroom teachers manage attendance records"
on public.attendance_records for all to authenticated
using (
  exists (
    select 1 from public.attendance_sessions s
    where s.id = session_id
      and (s.teacher_id = auth.uid() or exists (select 1 from public.homeroom_assignments h where h.teacher_id = auth.uid() and h.grade_section_id = s.grade_section_id))
  )
)
with check (
  exists (
    select 1 from public.attendance_sessions s
    where s.id = session_id
      and (s.teacher_id = auth.uid() or exists (select 1 from public.homeroom_assignments h where h.teacher_id = auth.uid() and h.grade_section_id = s.grade_section_id))
  )
);

select 'Academic leadership, timetable, and homeroom attendance controls are ready.' as result;
