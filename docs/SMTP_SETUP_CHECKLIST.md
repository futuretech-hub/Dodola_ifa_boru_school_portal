# MailerSend sandbox → Supabase SMTP: exact steps

Built from the credentials in the MailerSend screenshot and a live inspection of
the Supabase project `ssyejdynzwwvvijhgluw` on 2026-12-08.

## Credentials from MailerSend

| Field | Value |
| --- | --- |
| SMTP name | `Dodola Ifa Boru Special Boarding School` |
| Server | `smtp.mailersend.net` |
| Port | `587` (STARTTLS) or `2525`; `465` is implicit TLS |
| Username | `MS_vV1M9K@test-dnvo4d9j7d3g5r86.mlsender.net` |
| Password | shown once in the dialog — copy it now, or use **Reset credentials** |
| Sender address | must be on `test-dnvo4d9j7d3g5r86.mlsender.net` |

The username has the `MS_` prefix and the trial domain after the `@`. Do not
shorten it and do not paste it anywhere public.

## Part 1 — Supabase Auth SMTP (optional but recommended)

Dashboard → **Authentication → Emails → SMTP Settings**. The project already has
these values stored; confirm they match:

- Host `smtp.mailersend.net`
- Port `587`
- Username and password exactly as above
- Sender name `Dodola Ifa Boru Special Boarding School`
- Sender email must be on the trial domain, e.g. `Ifaboru@test-dnvo4d9j7d3g5r86.mlsender.net`

This only affects Supabase's own messages (invites, confirmations). Password
recovery now goes through the application's own delivery path, so **you are not
blocked on this step**.

## Part 2 — Fix the auth settings that are wrong today

Dashboard → **Authentication → Providers / Emails / URL Configuration**:

| Setting | Current | Change to | Why |
| --- | --- | --- | --- |
| OTP length (`mailer_otp_length`) | `8` | `6` | The portal validates six digits; eight would fail. |
| OTP expiry (`mailer_otp_exp`) | `3600` | `600` | An hour is needlessly long for a code. |
| Confirm email | off | keep off | Registration must create a session immediately. |
| Site URL | production URL | keep | Correct. |
| Redirect URLs | `/reset-password` (prod + localhost) | keep | The page redirects to `/?recovery=start`, which opens the recovery panel. |

Nothing else in Auth needs to change. Do **not** enable "Confirm email" and do not
switch login to email-based — the portal signs students in by full name.

## Part 3 — Environment variables

Add to `.env.local` and to Vercel for **Production, Preview, and Development**:

```env
SMTP_HOST=smtp.mailersend.net
SMTP_PORT=587
SMTP_USER=MS_vV1M9K@test-dnvo4d9j7d3g5r86.mlsender.net
SMTP_PASSWORD=<the password from the dialog>
SMTP_FROM=Ifaboru@test-dnvo4d9j7d3g5r86.mlsender.net
SMTP_SENDER_NAME=Dodola Ifa Boru Special Boarding School

RECOVERY_OTP_PEPPER=<generate one>
RECOVERY_TICKET_SECRET=<generate a different one>
SUPABASE_SERVICE_ROLE_KEY=<from Supabase project settings>
```

```bash
node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"
```

Then redeploy, because `NEXT_PUBLIC_SUPABASE_*` values are compiled in.

## Part 4 — Verify

```bash
node --env-file=.env.local scripts/check-smtp.mjs
node --env-file=.env.local scripts/check-smtp.mjs your.address@example.com
```

The first run checks configuration and the SMTP handshake. The second sends one
real message. If delivery fails:

- Sandbox allows only **two unique recipients** until approval — test with the
  address that owns the MailerSend account.
- 100 emails/month and 100 requests/day.
- `EAUTH` / `535` → wrong password; use **Reset credentials**.
- `ETIMEDOUT` → the host blocks outbound SMTP; try port `2525`.

## Part 5 — Test the full reset on the portal

1. Sign in as a student, open **Student profile**, save a recovery email.
2. Sign out, click **Forgot password?**, enter that full name and email.
3. The code arrives from the school sender; enter it; set a password of at least
   8 characters containing a letter and a number, without the student's name.
4. Sign in again with the **full name** and the new password.
5. Negative tests: wrong email → generic message; wrong code five times → locked;
   request twice inside 60 s → cooldown message.

## Two rules that keep the sandbox honest

- The trial domain can send only to addresses tied to the MailerSend account.
  Anything else is rejected by the relay, not by the portal.
- Approve the account and verify a real school domain **before** asking students
  to use this. Until then, recovery works for the two test recipients.
