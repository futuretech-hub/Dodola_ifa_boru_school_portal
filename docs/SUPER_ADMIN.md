# Roles, super admin, and academic leadership

The portal has **four roles**. Nothing else exists in the database enum any more.

| Role | Registers where | Approved by | What they do |
| --- | --- | --- | --- |
| **Student** | Portal `/` → Register | **The homeroom teacher of the class they applied for** (or an academic leader / super admin) | Their dashboard, profile, classes, assignments |
| **Teacher** | **`/teacher_registration`** | Academic leader (or super admin) | Attendance, assignments, grades, materials for their classes, admitting students into their own homeroom |
| **Academic leader** | Created by the super admin | — | Approves teachers and students, homerooms, subjects, teaching assignments, timetable |
| **Super admin** | Created by the super admin | — | Creates academic leader accounts, unblocks anyone stuck, enables/disables accounts, announcements, audit log |

Removed: `school_director` and `admission_officer`. They existed in the enum but
were never assignable in any working flow. Any account still holding one was
moved to `academic_leader` during the migration.

---

## 1. Teacher registration (`/teacher_registration`)

Teachers register themselves — the super admin cannot create them, by design.

1. They open **`/teacher_registration`** — reachable from the landing page by
   switching to **Register**, where a **Teacher registration** link sits directly
   below Confirm Password. It is not shown on the log-in view.
2. They fill in **full name, email, teaching subjects, password and confirm
   password**, with an optional phone number. The form requires human verification.
3. **Subjects are chips.** A teacher types a subject and presses space or Enter to
   add it; each one appears as a small tag inside the subjects container with an ×
   on its right to remove it. Backspace on an empty input removes the last one, and
   anything still typed when they submit is added rather than silently dropped.
4. Their Auth account is created with the internal address derived from the full
   name (`first.last@students.dodola.local`), exactly like students, so **full-name
   sign-in keeps working**. Their real email is stored on the application for
   approval and password recovery.
5. **One database call finishes the job.** `register_teacher(full_name, email,
   subjects, phone)` promotes the profile to `teacher`/`pending`, writes the
   application with the subjects joined by commas, and audits
   `teacher_self_registration`. The browser never writes `public.profiles` — it has
   no UPDATE grant there, which is exactly why the earlier version of this page
   created an account and then failed to make it a teacher.
6. An academic leader approves it, which activates the account.
7. The leader then gives them subjects, classes and a homeroom.

A teacher who created an account but never submitted the form can never be
approved — there is nothing to review, and `register_teacher` refuses to attach an
application to an account that is already a teacher or staff. A **pending** teacher
who signs in and opens `/teacher/dashboard` now sees *"Your application is under
review"* with the status and a button back to the log-in page, instead of being
bounced to the landing page with no explanation.

## 2. Academic leader workspace (`/admin`)

| Tab | What it does |
| --- | --- |
| **Overview** | Counts of waiting teachers/students, teacher numbers, homeroom coverage, timetable size |
| **Approvals** | Teacher applications; student registrations that no homeroom teacher has dealt with yet, plus a list of students homeroom teachers have already admitted |
| **Teachers** | Every teacher, their homeroom and subject count, disable an active teacher |
| **Homerooms** | One homeroom teacher per class |
| **Subjects** | Add subjects, then give each teacher a subject and a class |
| **Timetable** | Add or remove periods: day, start, end, teacher, subject, room |
| **Students** | Read-only list of student accounts |

---

## 3. Homeroom teacher admissions (`/teacher/dashboard` → Admissions)

A student who registers picks a grade and a section. That pair *is* the class, and
the class has at most one homeroom teacher. **The homeroom teacher of that class
admits the student** — that is the normal path, and it happens on the teacher's own
dashboard, under **Admissions**.

- The tab lists only applications for the teacher's homeroom class.
- Requests for other classes still appear in a separate list, marked
  *"not yours to review"*, with the buttons disabled — so a teacher can see that
  the work exists without being able to act on it.
- A teacher with no homeroom assigned sees a plain explanation instead of a list.
- Approve and reject both accept an optional note that is stored with the decision.
- **Approving enrols the student** in the class section for the current academic
  year and activates the account, in one transaction.
- The dashboard overview counts only the teacher's own waiting requests.

The rule is enforced in the database, not in the page. `approve_student_application`
and `reject_student_application` both resolve the class section from the
application's grade and section, then compare its `teacher_id` with `auth.uid()`
before touching anything. A teacher calling either function for another class is
refused.

Academic leaders and super admins can still approve or reject any student from
`/admin` → Approvals; the leader screen shows students homeroom teachers have
already admitted so the two paths do not collide.

---

## 4. Super admin (`/super-admin`)

The super admin **cannot change anyone's role.** That was deliberate: role editing
was the one control that could quietly turn a student into a director.

The workspace uses the **same shell as the student and teacher portals**: the school
logo and brand at the top of a persistent sidebar, the same nav items with their
icons, the same top bar, the same profile menu, and the same hamburger drawer that
takes over below 1050px. The Academic leadership shortcut that used to sit in this
sidebar has been removed — leaders have their own workspace at `/admin`, and the
super admin does not need to walk into it.

What it *can* do, and where:

| Section | What is interactive |
| --- | --- |
| **Overview** | Clickable summary cards jump to their section; attention cards open Approvals, All accounts or Announcements; last five audit events with a shortcut into the log |
| **Approvals** | Search and filter by kind, quick cards that set the filter, approve or reject with a note and a confirmation, recently decided history |
| **Staff accounts** | Create an `academic_leader` or another `super_admin`, copy the one-time sign-in details, see every leader and super admin |
| **All accounts** | Search, filter by role and status, sort, enable or disable with a confirmation, export the filtered list as CSV |
| **Announcements** | Publish or save a draft for all students, one grade or one class; publish, unpublish or delete with a confirmation |
| **Audit log** | Search, filter by action, open a row to read the stored detail, export as CSV |
| **Data & exports** | Four CSV downloads — accounts, student applications, teacher applications, audit log — with a coverage summary |
| **My Profile** | The account's own details, what it controls, and its last recorded actions |

The **Refresh** button in the top bar re-reads everything in place — no page reload —
and every successful mutation refreshes the data it touched, so the counts never go
stale.

---

## 5. Creating the school super admin

Already done on this project, but here is how:

```sql
select public.bootstrap_super_admin('Dodola Ifa Boru Special Boarding School');
```

Or to create the Auth account from scratch, run `supabase/create_super_admin.sql`
after setting the password on the `v_pass` line.

Sign in with the full name and that password; the login screen sends super admins
to `/super-admin`.

---

## 6. Security model

No new table write access is granted to anyone. Every privileged mutation is a
`security definer` function that re-checks the caller on each call:

| Function | Who may call it | What it refuses |
| --- | --- | --- |
| `register_teacher` | any signed-in account | an account that already has an application, a non-pending non-student profile, no subjects, more than 12 subjects |
| `homeroom_section_for_application` | internal only (EXECUTE revoked) | used by the two RPCs below to find the class |
| `approve_student_application` | homeroom teacher of that class, leader, super admin | a class the caller is not homeroom teacher of; an application already decided |
| `reject_student_application` | homeroom teacher of that class, leader, super admin | a class the caller is not homeroom teacher of |
| `deactivate_student` | homeroom teacher of that class, leader, super admin | a student outside the caller's homeroom |
| `set_student_approval` | leader, super admin | acting on a non-student |
| `set_teacher_approval` | leader, super admin | acting on a non-teacher, or a teacher with no application |
| `set_account_status` | super admin | changing their own state, disabling the last super admin |
| `set_super_admin_account` | super admin | any role except `academic_leader` / `super_admin`, a bad email |
| `super_admin_overview` | super admin | everyone else |
| `bootstrap_super_admin` | SQL editor only | a missing or ambiguous name |

Verified against the live database in a rolled-back transaction:

| Attempt | Result |
| --- | --- |
| Leader approves a teacher | allowed, audited |
| Leader approves a student | allowed, audited |
| Leader creates a staff account | refused |
| Leader disables a super admin | refused |
| Leader creates a student | refused |
| Super admin creates an academic leader | allowed, email normalised, audited |
| Super admin creates a teacher | refused |
| Super admin creates a student | refused |
| Super admin approves a stranded teacher | allowed |
| Super admin disables a student | allowed |
| Super admin disables **themselves** | refused |
| Homeroom teacher admits their own applicant | allowed, enrolled in the right section, audited |
| Homeroom teacher admits another class's applicant | refused |
| Homeroom teacher rejects another class's applicant | refused, application stays `pending` |
| Homeroom teacher rejects their own applicant | allowed, audited |
| Homeroom teacher withdraws a student outside their homeroom | refused |
| Homeroom teacher withdraws their own student | allowed, audited |
| Teacher toggles an account | refused |
| `set_account_role` (the old any-role RPC) | **no longer exists** |

Run `npm run test:super-admin` (121 assertions) to keep this honest, including the
shell, the removal of the Academic leadership shortcut, and every interactive control.

---

## 7. Files

| Path | Role |
| --- | --- |
| `lib/auth/roles.ts` | The four roles, labels, descriptions, home paths, `authEmailForName` |
| `lib/auth/guards.ts` | Server-side route guards |
| `supabase/super_admin.sql` | Enum reduction, RPCs, RLS, audit log, bootstrap |
| `supabase/create_super_admin.sql` | Creates the school super admin Auth account |
| `app/teacher_registration/` | Public teacher registration |
| `app/admin/` | Academic leader workspace |
| `app/teacher/dashboard/TeacherDashboardClient.tsx` | Teacher dashboard, including the Admissions tab |
| `app/super-admin/SuperAdminClient.tsx` | Super admin control plane: shared shell, eight sections, exports |
| `app/api/super-admin/staff/route.ts` | Server-side leader creation |
| `scripts/test-super-admin.mjs` | Regression tests |
