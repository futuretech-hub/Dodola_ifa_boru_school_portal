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

## Part 2 — Auth settings

### The OTP length setting is optional for this feature

`mailer_otp_length` and `mailer_otp_exp` configure **Supabase's own OTP emails**.
Password recovery no longer uses them: the portal generates its own six-digit code,
stores its own hash, and applies its own ten-minute expiry
(`lib/auth/recovery-core.ts`). The flow works with the current value of `8`.

Changing it is only worth doing if some other Supabase message starts sending a
code (a magic link or a confirmation-email OTP). Safe values then: length `6`,
expiration `600`–`3600`.

### Where the setting lives, and where it does not

Supabase has moved this control twice, which is why it can look missing:

- **Dashboard:** **Authentication → Sign In / Providers → Auth Providers → Email →
  Email OTP Length / Email OTP Expiration**. On older layouts it is under
  **Authentication → Providers → Email**. It is **not** under "Emails" (that tab
  holds SMTP Settings and Templates only).
- **Not in the API MCP connector.** The connector exposes an `update_auth_config`
  tool, but its schema only accepts `site_url`, `uri_allow_list`, `jwt_exp`,
  signup toggles, and the email/phone enable flags. There is no OTP field, so this
  one value has to be changed in the dashboard.
- **Scriptable alternative:** the Management API accepts it, if you would rather
  not click through the UI.

  ```bash
  curl -X PATCH "https://api.supabase.com/v1/projects/ssyejdynzwwvvijhgluw/config/auth" \
    -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"mailer_otp_length": 6, "mailer_otp_exp": 600}'
  ```

### Settings to leave alone

| Setting | Current | Keep as | Why |
| --- | --- | --- | --- |
| Confirm email | off | off | Registration must create a session immediately. |
| Site URL | production URL | production URL | Correct. |
| Redirect URLs | `/reset-password` (prod + localhost) | unchanged | The page redirects to `/?recovery=start`, which opens the recovery panel. |
| SMTP Settings | MailerSend sandbox | unchanged | Still used by Supabase's own messages. |

Do **not** enable "Confirm email" and do not switch login to email-based — the
portal signs students in by full name.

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
