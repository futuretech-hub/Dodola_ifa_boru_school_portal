-- Dodola Ifa Boru School Portal
-- Student/teacher feature migration.
-- Run after supabase/schema.sql and supabase/teacher_setup.sql.
-- Adds attendance, assignments, submissions, and grade records.

create extension if not exists "pgcrypto";

do $$
begin
  create type public.attendance_status as enum ('present', 'absent', 'late', 'excused');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.submission_status as enum ('draft', 'submitted', 'graded', 'returned');
exception when duplicate_object then null;
end $$;

create or replace function public.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'teacher' and account_status = 'active'
  );
$$;

create or replace function public.student_in_section(p_grade_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.student_enrollments
    where student_id = auth.uid()
      and grade_section_id = p_grade_section_id
      and status = 'active'
  ) or exists (
    select 1
    from public.student_applications application
    join public.grade_sections section
      on section.grade = application.grade
     and section.section = application.section
    where application.user_id = auth.uid()
      and application.status = 'approved'
      and section.id = p_grade_section_id
  );
$$;

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  grade_section_id uuid not null references public.grade_sections(id) on delete cascade,
  attendance_date date not null default current_date,
  title text not null default 'Daily attendance',
  created_at timestamptz not null default timezone('utc', now()),
  unique (teacher_id, grade_section_id, attendance_date)
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status public.attendance_status not null default 'present',
  note text,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (session_id, student_id)
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  grade_section_id uuid not null references public.grade_sections(id) on delete cascade,
  title text not null,
  description text not null default '',
  due_at timestamptz,
  max_score numeric(6,2) not null default 100 check (max_score > 0),
  is_published boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  submission_text text not null default '',
  attachment_url text,
  status public.submission_status not null default 'submitted',
  score numeric(6,2),
  feedback text,
  submitted_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (assignment_id, student_id)
);

create table if not exists public.grade_records (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  grade_section_id uuid not null references public.grade_sections(id) on delete cascade,
  term text not null default 'Term 1',
  score numeric(6,2) not null check (score >= 0),
  max_score numeric(6,2) not null default 100 check (max_score > 0),
  remarks text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (teacher_id, student_id, subject_id, grade_section_id, term)
);

create index if not exists attendance_sessions_section_date_idx on public.attendance_sessions(grade_section_id, attendance_date desc);
create index if not exists attendance_records_student_idx on public.attendance_records(student_id);
create index if not exists assignments_section_due_idx on public.assignments(grade_section_id, due_at);
create index if not exists submissions_student_idx on public.assignment_submissions(student_id);
create index if not exists grade_records_student_idx on public.grade_records(student_id);

alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_submissions enable row level security;
alter table public.grade_records enable row level security;

grant select on public.student_enrollments to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.attendance_sessions to authenticated;
grant select, insert, update, delete on public.attendance_records to authenticated;
grant select, insert, update, delete on public.assignments to authenticated;
grant select, insert, update, delete on public.assignment_submissions to authenticated;
grant select, insert, update, delete on public.grade_records to authenticated;
grant select, insert, update on public.announcements to authenticated;

drop policy if exists "Teachers can read student profiles" on public.profiles;
create policy "Teachers can read student profiles"
on public.profiles for select to authenticated
using (public.is_teacher() and role = 'student');

drop policy if exists "Teachers can read enrollments" on public.student_enrollments;
create policy "Teachers can read enrollments"
on public.student_enrollments for select to authenticated
using (public.is_teacher());

drop policy if exists "Teachers manage attendance sessions" on public.attendance_sessions;
create policy "Teachers manage attendance sessions"
on public.attendance_sessions for all to authenticated
using (teacher_id = auth.uid() and public.is_teacher())
with check (teacher_id = auth.uid() and public.is_teacher());

drop policy if exists "Students read attendance sessions" on public.attendance_sessions;
create policy "Students read attendance sessions"
on public.attendance_sessions for select to authenticated
using (public.student_in_section(grade_section_id));

drop policy if exists "Teachers manage attendance records" on public.attendance_records;
create policy "Teachers manage attendance records"
on public.attendance_records for all to authenticated
using (exists (select 1 from public.attendance_sessions s where s.id = session_id and s.teacher_id = auth.uid()) and public.is_teacher())
with check (exists (select 1 from public.attendance_sessions s where s.id = session_id and s.teacher_id = auth.uid()) and public.is_teacher());

drop policy if exists "Students read own attendance records" on public.attendance_records;
create policy "Students read own attendance records"
on public.attendance_records for select to authenticated
using (student_id = auth.uid());

drop policy if exists "Teachers manage assignments" on public.assignments;
create policy "Teachers manage assignments"
on public.assignments for all to authenticated
using (teacher_id = auth.uid() and public.is_teacher())
with check (teacher_id = auth.uid() and public.is_teacher());

drop policy if exists "Students read published assignments" on public.assignments;
create policy "Students read published assignments"
on public.assignments for select to authenticated
using (is_published and public.student_in_section(grade_section_id));

drop policy if exists "Students manage own submissions" on public.assignment_submissions;
create policy "Students manage own submissions"
on public.assignment_submissions for all to authenticated
using (student_id = auth.uid())
with check (student_id = auth.uid());

drop policy if exists "Teachers read assignment submissions" on public.assignment_submissions;
create policy "Teachers read assignment submissions"
on public.assignment_submissions for select to authenticated
using (exists (select 1 from public.assignments a where a.id = assignment_id and a.teacher_id = auth.uid()) and public.is_teacher());

drop policy if exists "Teachers grade assignment submissions" on public.assignment_submissions;
create policy "Teachers grade assignment submissions"
on public.assignment_submissions for update to authenticated
using (exists (select 1 from public.assignments a where a.id = assignment_id and a.teacher_id = auth.uid()) and public.is_teacher())
with check (exists (select 1 from public.assignments a where a.id = assignment_id and a.teacher_id = auth.uid()) and public.is_teacher());

drop policy if exists "Teachers publish announcements" on public.announcements;
create policy "Teachers publish announcements"
on public.announcements for insert to authenticated
with check (public.is_teacher());

drop policy if exists "Teachers update announcements" on public.announcements;
create policy "Teachers update announcements"
on public.announcements for update to authenticated
using (public.is_teacher())
with check (public.is_teacher());

drop policy if exists "Teachers manage grade records" on public.grade_records;
create policy "Teachers manage grade records"
on public.grade_records for all to authenticated
using (teacher_id = auth.uid() and public.is_teacher())
with check (teacher_id = auth.uid() and public.is_teacher());

drop policy if exists "Students read own grade records" on public.grade_records;
create policy "Students read own grade records"
on public.grade_records for select to authenticated
using (student_id = auth.uid());

-- Test data for the existing Math Teacher and Samuel Alemu Gebre accounts.
-- These inserts are safe to re-run after both Auth users have been created.
insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)
select
  student.id,
  year.id,
  section.id,
  'active'
from public.profiles student
join auth.users auth_student on auth_student.id = student.id
join public.academic_years year on year.name = '2026/2027' and year.is_current = true
join public.grade_sections section on section.academic_year_id = year.id and section.grade = 11 and section.section = 'A'
where lower(auth_student.email) = 'samuel.alemu.gebre@students.dodola.local'
on conflict (student_id, academic_year_id) do update set grade_section_id = excluded.grade_section_id, status = 'active';

insert into public.assignments (teacher_id, subject_id, grade_section_id, title, description, due_at, max_score, is_published)
select teacher.id, subject.id, section.id,
  'Algebra foundations',
  'Solve the five algebra problems from this week''s lesson and show your working.',
  now() + interval '7 days',
  20,
  true
from public.profiles teacher
join public.subjects subject on subject.code = 'MATH'
join public.grade_sections section on section.grade = 11 and section.section = 'A'
where teacher.full_name = 'Math Teacher' and teacher.role = 'teacher'
on conflict do nothing;

select 'Portal feature migration completed. Teachers can take attendance, publish assignments, and enter grades; students can view attendance, submit assignments, and view grades.' as result;

-- Homeroom admissions and safe student deactivation.
-- Approval activates the account and creates the active enrollment atomically.

drop policy if exists "Homeroom teachers can read pending applications" on public.student_applications;
create policy "Homeroom teachers can read pending applications"
on public.student_applications for select to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.grade_sections section
    join public.academic_years year on year.id = section.academic_year_id and year.is_current = true
    join public.homeroom_assignments homeroom on homeroom.grade_section_id = section.id
    where homeroom.teacher_id = auth.uid()
      and student_applications.status = 'pending'
      and section.grade = student_applications.grade
      and section.section = student_applications.section
  )
);

drop policy if exists "Homeroom teachers can update applications" on public.student_applications;
create policy "Homeroom teachers can update applications"
on public.student_applications for update to authenticated
using (
  status = 'pending'
  and exists (
    select 1
    from public.grade_sections section
    join public.academic_years year on year.id = section.academic_year_id and year.is_current = true
    join public.homeroom_assignments homeroom on homeroom.grade_section_id = section.id
    where homeroom.teacher_id = auth.uid()
      and section.grade = student_applications.grade
      and section.section = student_applications.section
  )
)
with check (status in ('approved', 'rejected', 'returned_for_correction'));

create or replace function public.approve_student_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.student_applications%rowtype;
  section_row public.grade_sections%rowtype;
  year_id uuid;
begin
  select * into application_row
  from public.student_applications
  where id = p_application_id and status = 'pending';
  if not found then raise exception 'Registration request is not pending or does not exist'; end if;

  select section.* into section_row
  from public.grade_sections section
  join public.academic_years year on year.id = section.academic_year_id and year.is_current = true
  join public.homeroom_assignments homeroom on homeroom.grade_section_id = section.id
  where homeroom.teacher_id = auth.uid()
    and section.grade = application_row.grade
    and section.section = application_row.section;
  if not found then raise exception 'You can only approve requests for your homeroom class'; end if;

  select academic_year_id into year_id from public.grade_sections where id = section_row.id;
  update public.student_applications
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = application_row.id;
  update public.profiles set account_status = 'active', updated_at = now() where id = application_row.user_id and role = 'student';
  insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)
  values (application_row.user_id, year_id, section_row.id, 'active')
  on conflict (student_id, academic_year_id) do update set grade_section_id = excluded.grade_section_id, status = 'active';
end;
$$;

grant execute on function public.approve_student_application(uuid) to authenticated;

create or replace function public.deactivate_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.student_enrollments enrollment
    join public.homeroom_assignments homeroom on homeroom.grade_section_id = enrollment.grade_section_id
    where enrollment.student_id = p_student_id
      and enrollment.status = 'active'
      and homeroom.teacher_id = auth.uid()
  ) then
    raise exception 'You can only deactivate a student in your homeroom class';
  end if;
  update public.profiles set account_status = 'disabled', updated_at = now() where id = p_student_id and role = 'student';
  update public.student_enrollments set status = 'withdrawn' where student_id = p_student_id and status = 'active';
end;
$$;

grant execute on function public.deactivate_student(uuid) to authenticated;

select 'Homeroom admissions and safe student deactivation are ready.' as result;

-- Homeroom teachers may review every subject grade for students in their homeroom.
drop policy if exists "Homeroom teachers can read all class grades" on public.grade_records;
create policy "Homeroom teachers can read all class grades"
on public.grade_records for select to authenticated
using (
  student_id = auth.uid()
  or exists (
    select 1
    from public.student_enrollments enrollment
    join public.homeroom_assignments homeroom on homeroom.grade_section_id = enrollment.grade_section_id
    where enrollment.student_id = grade_records.student_id
      and enrollment.grade_section_id = grade_records.grade_section_id
      and enrollment.status = 'active'
      and homeroom.teacher_id = auth.uid()
  )
);

select 'Spreadsheet gradebook permissions are ready.' as result;

-- Teacher learning materials and the private-to-the-portal storage workflow.
create table if not exists public.teacher_materials (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  grade_section_id uuid not null references public.grade_sections(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 160),
  description text not null default '',
  file_path text not null,
  file_name text not null,
  file_type text not null default 'application/octet-stream',
  file_size bigint not null default 0 check (file_size >= 0),
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists teacher_materials_section_created_idx
  on public.teacher_materials(grade_section_id, created_at desc);

alter table public.teacher_materials enable row level security;
grant select, insert, update, delete on public.teacher_materials to authenticated;

drop policy if exists "Teachers manage their learning materials" on public.teacher_materials;
create policy "Teachers manage their learning materials"
on public.teacher_materials for all to authenticated
using (
  teacher_id = auth.uid()
  and exists (
    select 1 from public.teacher_assignments assignment
    where assignment.teacher_id = auth.uid()
      and assignment.subject_id = teacher_materials.subject_id
      and assignment.grade_section_id = teacher_materials.grade_section_id
  )
)
with check (
  teacher_id = auth.uid()
  and exists (
    select 1 from public.teacher_assignments assignment
    where assignment.teacher_id = auth.uid()
      and assignment.subject_id = teacher_materials.subject_id
      and assignment.grade_section_id = teacher_materials.grade_section_id
  )
);

drop policy if exists "Students read published learning materials" on public.teacher_materials;
create policy "Students read published learning materials"
on public.teacher_materials for select to authenticated
using (is_published and public.student_in_section(grade_section_id));

insert into storage.buckets (id, name, public)
values ('learning-materials', 'learning-materials', true)
on conflict (id) do update set public = true;

drop policy if exists "Teachers upload learning materials" on storage.objects;
create policy "Teachers upload learning materials"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'learning-materials'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_teacher()
);

drop policy if exists "Teachers update learning materials" on storage.objects;
create policy "Teachers update learning materials"
on storage.objects for update to authenticated
using (bucket_id = 'learning-materials' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'learning-materials' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers delete learning materials" on storage.objects;
create policy "Teachers delete learning materials"
on storage.objects for delete to authenticated
using (bucket_id = 'learning-materials' and (storage.foldername(name))[1] = auth.uid()::text and public.is_teacher());

select 'Teacher learning materials and storage are ready.' as result;
