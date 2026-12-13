# Dodola Ifa Boru School Portal

A Next.js school portal for Dodola Ifa Boru Special Boarding School. The portal provides student, teacher, and academic-leadership workspaces backed by Supabase, with role-based access, dark mode, installable PWA support, and queued attendance synchronization when connectivity returns.

## Stack

- Next.js App Router 16
- React 19 and TypeScript
- Supabase Auth, Postgres, Row Level Security, and Storage
- Capacitor Android shell that loads the production portal URL
- ESLint and npm
- Vercel production deployments from `main`

## Local development

Use Node.js 22 (the repository includes `.nvmrc`) or any supported Node.js version 20.9 or newer.

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Configure the ignored `.env.local` file with the public Supabase values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_PUBLISHABLE_KEY
```

Never commit `.env.local`, service-role keys, or other private credentials.

## Checks

Run the same checks used before deployment:

```bash
npm run typecheck
npm run lint
npm run build
```

## Project structure

```text
app/                 Routes, layouts, dashboards, and global styles
components/          Shared UI, profile menu, dialogs, theme, and PWA controls
lib/                 Supabase clients, role guards, query errors, and sync queue
public/               Manifest assets, service worker, images, and fallback page
supabase/             Ordered SQL schema and feature migrations
docs/                 Feature and deployment documentation
proxy.ts              Supabase session refresh and protected-route middleware
```

## Supabase setup

Run the SQL files in this order in the Supabase SQL editor:

1. `supabase/schema.sql`
2. `supabase/teacher_setup.sql`
3. `supabase/portal_features.sql`
4. `supabase/academic_leadership.sql`
5. `supabase/real_email_recovery.sql` (for an existing database; the base schema already includes the column)
6. `supabase/otp_recovery.sql` (SMTP OTP recovery: `profiles.recovery_email` and the `recovery_challenges` table)
7. `supabase/super_admin.sql` (super admin control plane: approvals, role changes, audit log, bootstrap)

Then create the first super admin — see [`docs/SUPER_ADMIN.md`](docs/SUPER_ADMIN.md):

```sql
select public.bootstrap_super_admin('Your Exact Full Name');
```

The portal has four roles: **student**, **teacher**, **academic_leader** and
**super_admin**.

- Students register on the landing page. The **homeroom teacher of the class they
  applied for** admits them, from `/teacher/dashboard` → Admissions; an academic
  leader or super admin can also approve them from `/admin`.
- Teachers register at **`/teacher_registration`** — linked from the register form — giving
  their name, email, one or more teaching subjects (added as removable chips) and a
  password, then are approved by an academic leader.
- Academic leaders run `/admin`: approve teachers and any student a homeroom teacher
  has not handled, assign homerooms and subjects, and build the timetable.
- Super admins run `/super-admin`, in the same sidebar shell as the other portals:
  create academic leader accounts, enable or disable any account, approve anyone who
  is stuck, publish announcements (all students, a grade or a class), read and export
  the audit log, and download the school's records as CSV. They cannot change roles.

Full model and security notes: [`docs/SUPER_ADMIN.md`](docs/SUPER_ADMIN.md).

Then configure the two public environment variables, the server-only `SUPABASE_SERVICE_ROLE_KEY`, and the `SMTP_*` / `RECOVERY_*` variables in Vercel for Production, Preview, and Development. Password recovery sends a six-digit OTP over SMTP (MailerSend) and is verified server-side. See [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md), [`docs/VERCEL_SETUP.md`](docs/VERCEL_SETUP.md), [`docs/SMTP_SETUP_CHECKLIST.md`](docs/SMTP_SETUP_CHECKLIST.md), [`docs/REAL_EMAIL_SETUP.md`](docs/REAL_EMAIL_SETUP.md), and [`docs/SMTP_OTP_RECOVERY.md`](docs/SMTP_OTP_RECOVERY.md).

Check SMTP configuration and delivery without deploying:

```bash
node --env-file=.env.local scripts/check-smtp.mjs your.address@example.com
```

## PWA and synchronization

The portal is installable from HTTPS-supported browsers and opens in a standalone app window. Its service worker checks for updated deployments whenever the app opens, activates new versions immediately, and uses network-first navigation so a deployed release becomes available without rebuilding an APK.

Teacher attendance can be queued in the browser's local IndexedDB when connectivity is unavailable. The active attendance screen synchronizes queued registers automatically when the connection returns. Private Supabase records are not cached in the service worker.

For installation, use the browser's **Install app** or **Add to Home screen** action. On iOS, use Safari's **Add to Home Screen** option.

## Capacitor Android app

The repository also contains a Capacitor Android shell in `android/`. It loads
the live production portal configured in `capacitor.config.ts`:

`https://dodolaifaboruspecialboardingschoolportal.vercel.app`

This architecture means normal portal deployments become available in the
Android app without rebuilding the APK. The APK itself only needs to be
reissued when the native shell, application identity, or native capabilities
change. The portal's service worker and offline attendance queue continue to
handle web caching and synchronization inside the shell.

To synchronize the native project:

```bash
npm run cap:sync
```

To build a debug APK on a machine with Android Studio/SDK and a compatible
JDK installed:

```bash
npm run cap:build:debug
```

The GitHub Actions workflow publishes a directly installable debug-signed APK
to the stable `android-latest` release URL used by the website's **Get the
app** suggestion. This is suitable for direct installation and preserves the
live-portal update behavior. For Google Play distribution, replace the debug
build with a release keystore stored in GitHub Actions secrets; never commit
keystores, passwords, or generated APKs to this repository.

## Deployment

Pushes to `main` create Vercel Production Deployments. Keep the active Vercel project connected to:

`futuretech-hub/Dodola_ifa_boru_school_portal`

Use the Vercel project settings to configure the public Supabase variables and the production domain. A new deployment is required after changing `NEXT_PUBLIC_*` values.

## Real student email and password recovery

Registration email is optional. New students log in with their full name and password; the portal stores an internal synthetic Auth address and stores the optional real address separately in `student_profiles.email`. Students can add the real address later from Student profile without changing full-name login.

The landing page's **Forgot password?** flow asks for full name and the real profile email, sends a six-digit OTP, verifies it with Supabase Auth, and lets the student choose a new password of at least six characters. The server-only recovery routes temporarily switch Auth to the verified email and restore full-name login after reset. The public fallback route is `/reset-password` for recovery-link sessions. Detailed configuration is in [`docs/REAL_EMAIL_SETUP.md`](docs/REAL_EMAIL_SETUP.md).

MailerSend's test domain is the current no-card setup. Enter its SMTP credentials only in Supabase Dashboard → Authentication → SMTP Settings. Never commit SMTP credentials or `SUPABASE_SERVICE_ROLE_KEY` to this repository, frontend variables, or GitHub Actions.
