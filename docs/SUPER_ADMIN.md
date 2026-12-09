# Super admin

The super admin is the highest authority in the portal. It sees every account,
approves registrations, creates teachers and admins, changes any role, publishes
announcements, and reviews an audit log of everything privileged that happened.

Route: **`/super-admin`** · Server-guarded by `requireRole(["super_admin"])` ·
Middleware-protected · Signed-out visitors are redirected to `/`.

---

## 1. Create your super admin (one time)

You need an account to promote. Pick one of these.

### Option A — promote an account that already exists (recommended)

Your portal currently has a real student account, **`Samuel Alemu Gebre`**
(`samuel.alemu.gebre@students.dodola.local`, active). Promoting it means no new
password is needed.

In **Supabase → SQL Editor**, run:

```sql
select public.bootstrap_super_admin('Samuel Alemu Gebre');
```

or, from a machine with the service-role key in the environment:

```bash
SUPABASE_URL=https://ssyejdynzwwvvijhgluw.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=... \
npm run bootstrap:super-admin -- "Samuel Alemu Gebre"
```

Then sign in on the portal with that full name and its current password. The
login screen sends super admins straight to `/super-admin`.

### Option B — promote a brand-new account

1. On the portal, use **Register** with your own full name (e.g. `Samuel Alemu`)
   and a strong password. Registration is fine — it starts as a pending student.
2. Run the same command with that exact name:

```sql
select public.bootstrap_super_admin('Samuel Alemu');
```

The function refuses to run if the name does not exist or matches more than one
account, so a typo cannot leave you with zero super admins. If two accounts share
a name, use the id instead:

```sql
select id, full_name, role from public.profiles where full_name ilike '%samuel%';

select public.bootstrap_super_admin_for('<paste-the-uuid>');
```

### After you are in

- Add a **recovery email** for your own account (Accounts tab) — otherwise the
  password-reset flow has nothing to send to.
- Both bootstrap functions are revoked from `anon` and `authenticated`, so they
  can only be run from the SQL editor / service role. They never run from the
  browser.

---

## 2. What the page does

| Tab | What you control |
| --- | --- |
| **Overview** | 26 live counts: accounts, roles, statuses, applications, classes, subjects, homerooms, timetable periods, attendance, assignments, submissions, grades, materials, announcements, recovery requests, audit events. |
| **Approvals** | Approve or reject pending registrations. Approving activates the account **and enrolls the student in the grade/section they applied for**. Rejecting disables access and withdraws any enrollment, keeping all records. |
| **Accounts** | Every account, searchable and filterable by role and status. Change any role or status inline. |
| **Add staff** | Create a teacher, academic leader, school director, admission officer, or another super admin. |
| **Announcements** | Publish, draft, unpublish. |
| **Audit log** | Every approval, rejection, role change, staff creation and bootstrap, with actor and timestamp. |

### Staff accounts

Staff cannot register themselves — that is deliberate, because the only public
registration form creates students with a student ID format.

From **Add staff**, enter the full name, role, and the staff member's real email.
The server (`POST /api/super-admin/staff`):

1. verifies the caller is an active super admin using *their own session*;
2. generates a 16-character temporary password on the server;
3. creates a confirmed Auth account with the internal address
   `first.last@students.dodola.local` (same full-name sign-in as students);
4. promotes the profile to the chosen role with status `active`;
5. stores their real email as `recovery_email` so password reset works;
6. writes an audit row.

The temporary password is shown **once**, is never stored, and never travels
from the browser to Supabase. Hand it over privately; the staff member changes it
from the account menu.

---

## 3. Security model

The control plane does **not** grant the super admin direct table write access.
Every privileged mutation is a `security definer` RPC in
`supabase/super_admin.sql` that re-checks `public.is_super_admin()` on each call,
so a crafted request from a signed-in student is refused by the database, not just
by the UI.

Verified in a transaction against the live database:

| Attempt | Result |
| --- | --- |
| Student calls `super_admin_overview()` | refused |
| Student calls `set_account_approval()` | refused |
| Student calls `set_account_role()` | refused |
| Super admin reads the overview | allowed |
| Super admin promotes a teacher | allowed, audited |
| Super admin changes **their own** role | refused |
| Demoting the **last** active super admin | refused |

Other properties:

- `admin_audit_log` is RLS-protected, read-only to super admins, and its writer
  function is revoked from the browser.
- The last active super admin can never be demoted, disabled, or deleted, so the
  portal cannot lock everyone out.
- Rejecting a registration never deletes grades, attendance, submissions, or
  materials.
- Students can still only read their own rows; nothing in this migration widens
  student visibility.

Run `npm run test:super-admin` (46 assertions) to keep these rules honest.

---

## 4. Files

| Path | Role |
| --- | --- |
| `supabase/super_admin.sql` | Helpers, RPCs, audit log, RLS, bootstrap functions |
| `app/super-admin/page.tsx` | Server guard |
| `app/super-admin/SuperAdminClient.tsx` | The six tabs |
| `app/api/super-admin/staff/route.ts` | Server-side staff creation |
| `scripts/bootstrap-super-admin.mjs` | First-super-admin script |
| `scripts/test-super-admin.mjs` | Security regression tests |

## 5. Next: teacher and admin registration

The staff-creation flow above is the foundation. When we do registration for
teachers and admins, the pieces already in place are:

- a `pending` account that an approver can see immediately,
- `set_account_approval` / `set_account_role` to activate with the right role,
- `recovery_email` on every staff row for password reset,
- an audit trail for who approved whom.

What it still needs is a separate staff application form (so a teacher can
apply with a subject and a CV without the student grade/section fields), and a
decision on whether staff self-approve or need two approvals.
