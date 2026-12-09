# Roles, super admin, and academic leadership

The portal has **four roles**. Nothing else exists in the database enum any more.

| Role | Registers where | Approved by | What they do |
| --- | --- | --- | --- |
| **Student** | Portal `/` → Register | Academic leader (or super admin) | Their dashboard, profile, classes, assignments |
| **Teacher** | **`/teacher_registration`** | Academic leader (or super admin) | Attendance, assignments, grades, materials for their classes |
| **Academic leader** | Created by the super admin | — | Approves teachers and students, homerooms, subjects, teaching assignments, timetable |
| **Super admin** | Created by the super admin | — | Creates academic leader accounts, unblocks anyone stuck, enables/disables accounts, announcements, audit log |

Removed: `school_director` and `admission_officer`. They existed in the enum but
were never assignable in any working flow. Any account still holding one was
moved to `academic_leader` during the migration.

---

## 1. Teacher registration (`/teacher_registration`)

Teachers register themselves — the super admin cannot create them, by design.

1. They open **`/teacher_registration`** (also linked from the sign-in page).
2. They give full name, email, optional phone, qualification, subject, optional
   experience, and a password. The form requires human verification.
3. Their Auth account is created with the internal address derived from the full
   name (`first.last@students.dodola.local`), exactly like students, so **full-name
   sign-in keeps working**. Their real email is stored on the application for
   approval and password recovery.
4. The signup trigger makes a pending profile; the page flips it to
   `role = teacher`, `account_status = pending`.
5. A row is inserted into `public.teacher_applications`.
6. An academic leader approves it, which activates the account.
7. The leader then gives them subjects, classes and a homeroom.

A teacher who created an account but never submitted the form can never be
approved — there is nothing to review. Both review screens list those accounts by
name so they do not silently disappear.

---

## 2. Academic leader workspace (`/admin`)

| Tab | What it does |
| --- | --- |
| **Overview** | Counts of waiting teachers/students, teacher numbers, homeroom coverage, timetable size |
| **Approvals** | Teacher applications and student registrations, approve or reject with an optional reason |
| **Teachers** | Every teacher, their homeroom and subject count, disable an active teacher |
| **Homerooms** | One homeroom teacher per class |
| **Subjects** | Add subjects, then give each teacher a subject and a class |
| **Timetable** | Add or remove periods: day, start, end, teacher, subject, room |
| **Students** | Read-only list of student accounts |

---

## 3. Super admin (`/super-admin`)

The super admin **cannot change anyone's role.** That was deliberate: role editing
was the one control that could quietly turn a student into a director.

What it *can* do:

- **Create** an `academic_leader` or another `super_admin` account.
- **Enable or disable** any account.
- **Approve anyone who is stuck**, of either kind, from the Approvals tab.
- Publish announcements, read the audit log, see every number in the portal.

---

## 4. Creating the school super admin

Already done on this project, but here is how:

```sql
select public.bootstrap_super_admin('Dodola Ifa Boru Special Boarding School');
```

Or to create the Auth account from scratch, run `supabase/create_super_admin.sql`
after setting the password on the `v_pass` line.

Sign in with the full name and that password; the login screen sends super admins
to `/super-admin`.

---

## 5. Security model

No new table write access is granted to anyone. Every privileged mutation is a
`security definer` function that re-checks the caller on each call:

| Function | Who may call it | What it refuses |
| --- | --- | --- |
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
| Teacher approves anyone | refused |
| Teacher toggles an account | refused |
| `set_account_role` (the old any-role RPC) | **no longer exists** |

Run `npm run test:super-admin` (48 assertions) to keep this honest.

---

## 6. Files

| Path | Role |
| --- | --- |
| `lib/auth/roles.ts` | The four roles, labels, descriptions, home paths, `authEmailForName` |
| `lib/auth/guards.ts` | Server-side route guards |
| `supabase/super_admin.sql` | Enum reduction, RPCs, RLS, audit log, bootstrap |
| `supabase/create_super_admin.sql` | Creates the school super admin Auth account |
| `app/teacher_registration/` | Public teacher registration |
| `app/admin/` | Academic leader workspace |
| `app/super-admin/` | Super admin control plane |
| `app/api/super-admin/staff/route.ts` | Server-side leader creation |
| `scripts/test-super-admin.mjs` | Regression tests |
