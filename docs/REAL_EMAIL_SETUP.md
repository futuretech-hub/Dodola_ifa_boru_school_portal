# SMTP OTP password recovery (MailerSend sandbox)

Password reset no longer depends on Supabase Auth sending mail and no longer
replaces the synthetic login address. The portal generates a six-digit code,
stores only its hash, and delivers it through the school's SMTP relay. The
code is verified on the server and the password is changed with the Admin API,
so an abandoned reset can never break full-name login.

Full design and the reasoning behind it: [`SMTP_OTP_RECOVERY.md`](SMTP_OTP_RECOVERY.md).
SMTP configuration checklist: [`SMTP_SETUP_CHECKLIST.md`](SMTP_SETUP_CHECKLIST.md).

## Cloudflare Turnstile human checker

Create one Cloudflare Turnstile widget in **Managed** mode and add the
production hostname `dodolaifaboruspecialboardingschoolportal.vercel.app` plus
`localhost` for local testing. Configure the public site key as
`NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the private secret as
`TURNSTILE_SECRET_KEY` in Vercel Production. Optionally set
`TURNSTILE_EXPECTED_HOSTNAME` to the production hostname so tokens minted on
another site are rejected.

The visible checker appears only on registration and the initial
password-recovery request; normal login, OTP verification, and password change
remain unchanged.

### The box the visitor clicks

`components/TurnstileWidget.tsx` draws its own "Verify you are human" row with a
check square, and it does **not** contact Cloudflare until that row is pressed.
On the click the Turnstile widget is rendered in place and the challenge runs,
so a trusted visitor sees the tick straight away while a suspicious one gets
Cloudflare's own prompt in the same frame. The shell collapses to zero height
before the click, so the form does not reserve an empty gap.

Why the mode still matters: the widget mode lives on the **sitekey** in the
Cloudflare dashboard, not in the markup. `appearance` and `execution` are
presentation only and cannot force a checkbox out of a Non-Interactive or
Invisible widget. Managed is the mode that can show Cloudflare's checkbox.

### What the server checks

`lib/auth/turnstile.ts` verifies with `siteverify` and then also rejects:

- a missing `TURNSTILE_SECRET_KEY` (fails closed rather than skipping the check);
- an empty token, or a token already spent in this server instance;
- Cloudflare's `timeout-or-duplicate` code;
- an `action` that does not match the form (`register` / `password-recovery`);
- a `challenge_ts` older than five minutes;
- a `hostname` mismatch when `TURNSTILE_EXPECTED_HOSTNAME` is set.

A Turnstile token is single use, so both forms pass a `resetSignal` to the
widget. After a token has been spent (even when the request failed) the box
clears and the visitor ticks it again before retrying.

Run `npm run test:turnstile` to check these rules without a browser.

## Flow

1. The sign-in page asks for the full name and the recovery email on the account.
2. `POST /api/auth/recovery/request` matches them against `profiles`
   (`account_status = 'active'`), applies the rate limits, stores a hashed
   challenge, and sends the code over SMTP.
3. `POST /api/auth/recovery/verify` checks expiry, attempts, and the hash, then
   sets a signed, http-only `difb_recovery_ticket` cookie.
4. `POST /api/auth/recovery/complete` changes the password with the service-role
   Admin API and marks the challenge used.

Nothing writes to `auth.users.email`, so full-name login keeps working no matter
where the browser stops.

## Database

Run [`supabase/otp_recovery.sql`](../supabase/otp_recovery.sql) once, or apply the
migration with the Supabase MCP tool. It adds `profiles.recovery_email`, the
`recovery_challenges` table (RLS on, no policies, client grants revoked), and
`purge_recovery_challenges()`. Schedule the purge daily with `pg_cron` (already applied to the production
project as job `purge-recovery-challenges`, 02:30 daily):

```sql
create extension if not exists pg_cron;

select cron.schedule('purge-recovery-challenges', '30 2 * * *',
                     $$select public.purge_recovery_challenges()$$);
```

Check it with `select jobid, jobname, schedule, active from cron.job;`.

## Environment variables

Server-only. Never prefix these with `NEXT_PUBLIC_`, never commit them, and never
paste them into chat.

```env
SMTP_HOST=smtp.mailersend.net
SMTP_PORT=587
SMTP_USER=MS_xxxxxxxx@test-xxxxxxxx.mlsender.net
SMTP_PASSWORD=the-password-shown-once-by-mailersend
SMTP_FROM=Ifaboru@test-xxxxxxxx.mlsender.net
SMTP_SENDER_NAME=Dodola Ifa Boru Special Boarding School

RECOVERY_OTP_PEPPER=<48+ random characters>
RECOVERY_TICKET_SECRET=<48+ different random characters>

NEXT_PUBLIC_SITE_URL=https://dodolaifaboruspecialboardingschoolportal.vercel.app
SUPABASE_SERVICE_ROLE_KEY=<Supabase service role key>
```

Generate the two secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"
```

`SMTP_FROM` must be a **bare address on the MailerSend trial domain**. A display
name belongs in `SMTP_SENDER_NAME`; putting one in `SMTP_FROM` is rejected at
startup with a clear error instead of a cryptic 5xx from the relay.

Verify everything with:

```bash
node --env-file=.env.local scripts/check-smtp.mjs
node --env-file=.env.local scripts/check-smtp.mjs your.address@example.com
```

## Choosing a mail provider

The mail relay is configured entirely through environment variables, so switching
providers never requires a code change. What each option costs you:

| Provider | Free volume | Recipients | Domain needed | Phone needed |
| --- | --- | --- | --- | --- |
| Supabase built-in | 2 emails/hour | **organization team members only** | no | no |
| MailerSend sandbox | 100/month | **2 unique addresses** | no | no |
| **Gmail SMTP** | 500 recipients/day | anyone | **no** | no (needs 2-Step Verification) |
| Brevo | 300/day | anyone | no (single sender) | **yes** |
| SMTP2GO | 1,000/month, 200/day | anyone | no (single sender) | **yes**, and Gmail signups are refused |
| MailerSend / Brevo + own domain | 500–9,000/month | anyone | yes | no |

No free relay offers all three of: no domain, no phone, and arbitrary recipients.
Pick which one to give up.

### Gmail SMTP — the option that needs no domain and no new phone

Gmail App Passwords require 2-Step Verification on the Google account, which most
accounts already have.

1. Google Account → Security → confirm **2-Step Verification** is on.
2. Open `https://myaccount.google.com/apppasswords`, name it "School Portal".
3. Copy the 16-character password and paste it without spaces.

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=yourname@gmail.com
SMTP_PASSWORD=the16characterapppassword
SMTP_FROM=yourname@gmail.com
```

`SMTP_FROM` must be that exact address: Gmail rewrites the From header for any
other address. Limits are 500 recipients per rolling 24 hours; exceeding them
blocks all sending from that mailbox for up to 24 hours.

## MailerSend sandbox limits

MailerSend trial/test domains work without a custom domain or payment card:

- 100 emails per month and 100 requests per day;
- one SMTP user;
- up to **two unique recipients** until the account is approved.

That makes the sandbox usable for testing and unsuitable for a whole school. The
limits that matter for this flow are the two unique recipients and the monthly
cap: once they are reached, MailerSend rejects delivery and the portal reports
that the code could not be delivered.

## What to configure in Supabase — and what not to

The SMTP fields in **Authentication → Emails** (host `smtp.mailersend.net`, port
`587`, the `MS_` username, the trial-domain sender) are still worth keeping, but
they are **no longer used by password recovery**. They only affect Supabase's own
messages. Two points to be careful about:

- **`mailer_otp_length` is currently `8` and does not affect recovery.** The portal
  generates its own six-digit code, so this flow works unchanged. Only a
  Supabase-sent OTP would use that value; set it to `6` (expiration `600`) if you
  ever rely on one. Location: Authentication → Sign In / Providers → Email, not the
  Emails tab.
- **Do not change the Reset Password template to include `{{ .Token }}`** believing
  it will be used. Recovery mail now comes from the portal itself with the school
  layout in `lib/auth/recovery.ts`.

Supabase Auth settings that should stay as they are:

- **Confirm email: off** (`mailer_autoconfirm: true`) so registration creates a
  session immediately.
- **Site URL** `https://dodolaifaboruspecialboardingschoolportal.vercel.app` and
  the allow-list entries for `/reset-password` (production and localhost). The
  page now redirects to `/?recovery=start`, which opens the recovery panel, so
  old bookmarks and any legacy redirect keep working.

## Rate limits in this flow

| Limit | Value | Where |
| --- | --- | --- |
| Resend cooldown per account | 60 s | `request` route |
| Codes per account per hour | 5 | `request` route |
| Requests per network per hour | 20 | `request` route, hashed IP |
| Wrong code attempts per challenge | 5 | `verify` route |
| Code lifetime | 10 min | `recovery_challenges.expires_at` |
| Reset ticket lifetime | 10 min, http-only, single use | signed cookie |

The response to the request step is always the same generic sentence, delivered
after a fixed minimum delay, so it does not reveal whether an account exists.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| “The recovery service could not check the student profile. Verify the database migration and try again.” | This text belongs to the previous release. It appeared when `service_role` lacked `SELECT` on `student_profiles` because the project had RLS policies but no table grants. Fixed by `supabase/otp_recovery.sql` (section 1b). If you still see it, the deployment is running the old code — check that the PR is on `main` and redeployed. |
| “If the full name and recovery email match…” and no email | The pair did not match exactly, the account is not `active`, or the address is not saved in `profiles.recovery_email`. |
| “The reset email could not be delivered” | The relay rejected the message: sandbox recipient cap, wrong `SMTP_FROM` domain, or bad credentials. Check the MailerSend activity log. |
| “Wait Ns before requesting another” | The 60-second resend cooldown. |
| “Too many incorrect attempts” | Five wrong codes; request a new one. The previous challenge is invalidated automatically. |
| “Your reset session expired” | The ticket cookie is older than ten minutes or the tab was closed; request a new code. |
| Sign-in fails after a reset | The password must be at least 8 characters with a letter and a number, and cannot contain the student's name. The reset route enforces this server-side. |
