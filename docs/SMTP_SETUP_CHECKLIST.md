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

## Gmail SMTP: exact steps

This is the path that needs no domain and no new phone number.

### 1. Turn on 2-Step Verification

Google Account → **Security** → **2-Step Verification** must read *On*. Google
will not create App Passwords without it, and the App Passwords page simply does
not exist until it is enabled.

### 2. Create the App Password

Open `https://myaccount.google.com/apppasswords` directly (it is hard to find in
the menus). Name it `School Portal`, click **Create**, and copy the 16 characters.

Google shows it once. Paste it without the spaces.

If the page says the option is unavailable, the account uses security keys only,
has Advanced Protection on, or is a work/school account where the administrator
disabled them.

### 3. Fill in the variables

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=yourname@gmail.com
SMTP_PASSWORD=abcdefghijklmnop        # the 16 characters, no spaces
SMTP_FROM=yourname@gmail.com          # must be this exact address
SMTP_SENDER_NAME=Dodola Ifa Boru Special Boarding School
```

`SMTP_FROM` must equal `SMTP_USER`. Gmail rewrites the From header for any other
address, so a mismatch looks like it works while mail arrives from your personal
address.

### 4. Generate the two secrets

```bash
npm run gen:secrets
```

Copy the two lines it prints. They are server-only: no `NEXT_PUBLIC_` prefix.

### 5. Verify before touching the app

```bash
npm run check:smtp                          # config + handshake + login
npm run check:smtp yourname@gmail.com       # one real message
```

`535 Username and Password not accepted` means a normal Gmail password was used
instead of an App Password. `534 Application-specific password required` means
2-Step Verification is on but the App Password is missing.

### 6. Add the same variables to Vercel

Project → **Settings → Environment Variables**, for **Production**, **Preview**,
and **Development**. Then **redeploy**: environment changes are read at build time.

### Never paste an App Password into a chat

An App Password is a full credential for sending mail as your Gmail account. If it
is ever exposed, revoke that one password at
`https://myaccount.google.com/apppasswords` — do not change your Google password,
and do not disable 2-Step Verification.

### Gmail must be configured in two places

A Gmail setup that delivers Supabase's own mail does **not** make password recovery
work by itself. The two paths are independent:

| Path | Configured in | Carries |
| --- | --- | --- |
| Supabase Auth SMTP | Supabase Dashboard → Authentication → Emails → SMTP Settings | Supabase's own messages: invites, confirmations, email changes |
| Application SMTP | Vercel environment variables (`SMTP_*`) | The password-reset OTP codes this project sends itself |

If only the Supabase side is configured, the reset route answers "Password recovery
is not configured on this deployment" while Supabase's mail keeps working normally.
Copy the same values into Vercel and redeploy.

Because Gmail already delivers Supabase's mail from the project's servers, the same
credential normally works from Vercel too: port 25 is blocked there, but **465 and
587 are open**.

If the credential is rejected with `535` or `ECONNECTION Connection closed
unexpectedly`, use a Google Workspace account with per-user outbound gateways
enabled, or an SMTP relay such as Brevo or MailerSend on a school domain.

### Gmail limits

### Gmail limits

- 500 recipients per rolling 24 hours on a free account, 2,000 on Google Workspace.
- Counted per recipient, not per message, and the window is rolling, not midnight.
- Exceeding it blocks all sending from that mailbox, including normal Gmail, for up
  to 24 hours.
- Fine for password resets at this school's volume; not a long-term substitute for
  a verified school domain.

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
