# SMTP OTP password reset — review and implementation plan

This document reviews how password recovery works today and proposes a concrete
plan for a self-contained SMTP OTP verification flow. It is a plan, not a change
that has been applied yet.

## 1. What the project does today

| Layer | File | Behaviour |
| --- | --- | --- |
| Login | `app/page.tsx`, `lib/supabase.ts` | Full name is converted to a synthetic Auth address (`<name>@students.dodola.local`) and used with `signInWithPassword`. The real email is never used to log in. |
| Recovery email storage | `supabase/schema.sql`, `supabase/real_email_recovery.sql` | `public.student_profiles.email` holds the optional real recovery address. |
| Step 1 — request | `app/api/auth/recovery/request/route.ts` | Service-role client matches `full_name` + `student_profiles.email`. On a match it **rewrites the Auth email** to the real address (`updateUserById`), then calls `resetPasswordForEmail`, so Supabase's SMTP sends a 6-digit `{{ .Token }}` to the real inbox. |
| Step 2 — verify | `app/page.tsx` (`verifyRecoveryCode`) | The browser calls `supabase.auth.verifyOtp({ email, token, type: "recovery" })`, which writes a recovery **session into cookies**. |
| Step 3 — reset | `app/page.tsx` (`finishPasswordReset`) + `app/api/auth/recovery/restore-login/route.ts` | The browser calls `updateUser({ password })`, then a separate authenticated request swaps the Auth email back to the synthetic one — but **only if the browser still holds the recovery session**. |
| Standalone page | `app/reset-password/page.tsx` | Email-link style flow, unused by the OTP panel. |

### Problems in the current flow

1. **Two different clients must agree.** Verification runs in the browser and the
   account restoration needs it in the same turn. If the tab is closed, the
   network drops, or cookies are blocked (PWA/Android WebView, private mode), the
   password is changed but the Auth email stays real — full-name login is then
   broken for that student and only an administrator can repair it.
2. **The Auth email is mutated for a side effect.** `email_confirm: true` moves a
   real inbox onto an internal account; nothing expires it, so an abandoned reset
   leaves the account in the "real email" state.
3. **Recovery is only possible for students.** Teachers and admins have no
   `student_profiles` row, so they cannot recover at all.
4. **No challenge state.** There is no record of when a code was issued, how many
   times it was attempted, or whether it was already used. Only Supabase project
   limits (2 emails/hour on the built-in provider, 60 s per user) slow down abuse.
5. **Rate limiting relies on error text.** The UI reads `response.ok` and prints
   the provider message, which leaks SMTP/provider details to the end user.
6. **Duplicate full names break matching.** `ilike(...).maybeSingle()` fails when
   two students share a name, and the generic error hides that.

Target control flow:

```
Browser ──POST full_name + email──▶ /api/auth/recovery/request
                                        │ validate pair (service role)
                                        │ create challenge row (hashed OTP, expiry, attempts)
                                        │ send OTP over SMTP  ──▶ student inbox
Browser ◀── { challengeId } ────────────┘

Browser ──POST challengeId + otp────▶ /api/auth/recovery/verify
                                        │ lookup challenge, check expiry/attempts
                                        │ compare constant-time hash
                                        │ issue short-lived reset ticket (signed cookie)
Browser ◀── { ok, resetTicket } ────────┘

Browser ──POST ticket + new password▶ /api/auth/recovery/complete
                                        │ verify ticket + challenge
                                        │ admin.updateUserById(password)   ← no session needed
                                        │ mark challenge used, clear ticket
Browser ◀── { ok } ─────────────────────┘
```

Everything sensitive stays on the server; the browser never learns an internal
address, never needs a recovery session, and an interrupted flow cannot leave the
account half-migrated.

## 2. Pick one of two options

### Option A — recommended: custom OTP challenge table, any SMTP relay

The portal generates and sends the 6-digit code itself, so it works for
**students, teachers, and admins**, and it never has to touch the Auth email.

- Add `public.recovery_challenges` (service-role only).
- Send mail through any SMTP provider. Two ways to do it, both fine:
  - call the provider's HTTPS API with `fetch` (Resend `/emails`, Brevo
    `/smtp/email`, MailerSend `/v1/email`) — no dependency, best on Vercel;
  - or `npm i nodemailer` and use `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` /
    `SMTP_PASS`, which matches the wording "SMTP" literally.
- Set the new password with the service-role client, so no recovery session is
  needed and nothing has to be restored afterwards.
- Keep the existing MailerSend/Resend/Brevo SMTP setup for other Supabase auth
  emails (invites, teacher onboarding) — those are unrelated.

Trade-off: the code lives in a table you own, so you are responsible for
expiry, attempt limits, and cleanup (all specified below).

### Option B — minimal diff: keep Supabase's OTP, move verification to the server

Keep `resetPasswordForEmail` + the authorised SMTP, but:

1. `request`: store the previous Auth email and a `recovery_window_expires_at` on
   the account before swapping in the real email.
2. `verify`: a new route calls `verifyOtp` with a **throwaway** server client
   (`persistSession: false`, `detectSessionInUrl: false`). The returned session
   is used only to learn the user id; it is not written to cookies.
3. `complete`: `admin.updateUserById(id, { password, email: synthetic })` in one
   call — password change and address restoration together, so no restore route
   is needed at all.
4. A cleanup job restores any account whose `recovery_window_expires_at` passed.

Trade-off: still only students (the real address lives in `student_profiles`),
still mutates the Auth email for a few minutes, but the change is ~5 files and
removes the entire class of "password changed, login broken" states.

## 3. Shared rules (apply to both options)

- **Never leak existence.** Always answer the request step with the same generic
  message and the same status code and timing (add a fixed ~300 ms delay when the
  pair does not match).
- **Only active accounts.** Require `profiles.account_status = 'active'`.
- **Normalise** the name (`trim`, collapse whitespace, `lower`) both when storing
  and comparing; compare the email case-insensitively.
- **Codes:** 6 digits from `crypto.randomInt`, never `Math.random`. Store only
  `sha256(code + RECOVERY_OTP_PEPPER)`, compare with `crypto.timingSafeEqual`.
- **Lifetime 10 minutes**, **5 attempts** per challenge, **60 s resend cooldown**,
  **max 5 challenges per email per hour**, plus a per-IP cap on the request route.
- **One-time use:** mark `used_at`, and invalidate all older open challenges for
  the same user when a new one is created.
- **Never log** the code, the email body, or the password.
- **Password rules:** same minimum as the UI (currently 6 — raise to 8 and add a
  "not equal to full name" check) validated server-side, because
  `admin.updateUserById` bypasses the dashboard's leaked-password protection.
- Keep the `recovery-panel` UI in `app/page.tsx`; only the endpoints change.
  `app/reset-password/page.tsx` can stay for compatibility or be retired.

## 4. Implementation plan (Option A)

### Step 1 — database migration, `supabase/otp_recovery.sql`

```sql
create table if not exists public.recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts smallint not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists recovery_challenges_user_idx
  on public.recovery_challenges (user_id, created_at desc);

-- Service-role only: no policy is created on purpose.
alter table public.recovery_challenges enable row level security;
revoke all on public.recovery_challenges from anon, authenticated;

-- Housekeeping: delete challenges older than a day.
create or replace function public.purge_recovery_challenges()
returns void language sql security definer as $$
  delete from public.recovery_challenges
  where created_at < now() - interval '1 day';
$$;
```

Also store the recovery email for every role, not only students, e.g. add
`email` to `public.profiles` (or a small `contact_emails` table) so teachers and
administrators can recover too.

### Step 2 — server helpers, `lib/auth/recovery.ts`

```ts
export async function findRecoverableAccount(fullName: string, email: string) { /* service-role lookup */ }
export async function issueChallenge(userId: string, email: string) { /* insert hashed code, return id */ }
export async function verifyChallenge(id: string, code: string) { /* expiry, attempts, timing-safe compare */ }
export async function sendOtpEmail(email: string, code: string) { /* SMTP/API send */ }
export function signResetTicket(userId: string, challengeId: string) { /* HMAC, 10 min */ }
export function readResetTicket(token: string) { /* verify HMAC + expiry */ }
```

Use `crypto` from `node:crypto`; these files must be `import "server-only"`.

### Step 3 — routes

| Route | Method | Notes |
| --- | --- | --- |
| `app/api/auth/recovery/request/route.ts` | POST `{ fullName, email }` | Replace the temp-email swap + `resetPasswordForEmail` with `issueChallenge` + `sendOtpEmail`. Generic response always. |
| `app/api/auth/recovery/verify/route.ts` | POST `{ challengeId, code }` | Returns `{ ok: true }` and sets an httpOnly, `sameSite=strict`, `secure` ticket cookie. Delete this file's need for any Supabase session. |
| `app/api/auth/recovery/complete/route.ts` | POST `{ password }` | Reads the ticket cookie, calls `admin.auth.admin.updateUserById(userId, { password })`, marks the challenge used, clears the cookie. Rejects if the challenge was already used or the ticket expired. |
| `app/api/auth/recovery/restore-login/route.ts` | — | Delete (Option A) or convert into the cleanup job (Option B). |

Notes for the routes: validate with a tiny hand-written guard (the repo has no
validation library), return `{ error }` with 400/429/401 codes, and never echo
provider errors — log them server-side with `console.error`.

### Step 4 — client wiring in `app/page.tsx`

- `sendRecoveryCode`: keep the call, store `challengeId` from the response in a
  new `recoveryChallengeId` state, drop the email from the follow-up calls.
- `verifyRecoveryCode`: call `/api/auth/recovery/verify` instead of
  `supabase.auth.verifyOtp`. Map 429 → "Wait a minute before trying again",
  401 → "That code is invalid or expired".
- `finishPasswordReset`: call `/api/auth/recovery/complete` instead of
  `supabase.auth.updateUser` + `restore-login` + `signOut`.
- Add a "Resend code" button with a visible 60-second countdown and a "Use a
  different email" link back to the request stage.

### Step 5 — environment variables

Add to `.env.local` and Vercel (Production, Preview, Development):

```env
RECOVERY_OTP_PEPPER=<long random string>
RECOVERY_TICKET_SECRET=<different long random string>
# HTTPS API option
MAIL_PROVIDER_API_KEY=...
MAIL_FROM="Dodola Ifa Boru School <no-reply@yourschooldomain>"
# or SMTP option (nodemailer)
SMTP_HOST=smtp.mailersend.net
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
```

No `NEXT_PUBLIC_` prefix on any of these. If an HTTPS API is used, the MailerSend
sandbox from `docs/REAL_EMAIL_SETUP.md` still applies: 100 emails/month and two
unique recipients until the domain is verified, so a verified school domain is
needed before real students use the flow. Document the provider's daily cap and
the Supabase built-in limit (2 emails/hour) in `docs/REAL_EMAIL_SETUP.md`.

### Step 6 — testing

1. Happy path: register → approve → add email → request → code arrives → verify →
   set password → sign in with the **full name** and the new password.
2. Abandoned flow: request the code, close the tab, then sign in with the old
   password — must still work (this is the current bug).
3. Wrong code 5×, then a correct code — must be rejected until a new code is
   requested.
4. Expired code (wait 10 min or seed `expires_at` in the past).
5. Resend within 60 s → 429; after 60 s → new code, old one refused.
6. Unknown name, wrong email, suspended account → identical generic response.
7. Replayed ticket cookie after a successful reset → 401.
8. Duplicate full names: confirm the name+email pair resolves deterministically,
   or return the generic message instead of a 500.
9. `npm run typecheck && npm run lint && npm run build`.

### Step 7 — rollout

Ship it behind an env flag (`RECOVERY_MODE=supabase|otp`) so recovery keeps
working while the new mailer is verified in production preview, then remove
`restore-login` and the old code path once a full cycle succeeds for one student
and one teacher account.

## 5. Effort

| Work | Estimate |
| --- | --- |
| Migration + server helpers | ~2 h |
| Three routes + removal of `restore-login` | ~2 h |
| `app/page.tsx` wiring + resend countdown | ~1.5 h |
| Docs, env, Vercel/SMTP configuration | ~1 h |
| Testing (18 cases above) | ~1.5 h |

Option A: about one working day. Option B: about half a day, students only.

## 6. Recommendation

Take **Option A**. It fixes the failure mode where a changed password breaks
full-name login, extends recovery to teachers and administrators, puts rate
limits and attempt tracking in the project's own database, and keeps the provider
swappable (MailerSend now, school domain later) without touching Supabase Auth
internals. Option B is only worth it if the goal is the smallest possible diff.
