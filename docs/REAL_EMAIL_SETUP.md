# Full-name login and real-email OTP recovery

Students register and log in with their full name and password. Registration email is optional. Internally, Supabase Auth uses a synthetic address derived from the full name so that the real email is never required for normal login. After approval, the student can add or update a real recovery email in **Student profile**.

Password recovery asks for the full name and the real email saved in `student_profiles.email`. The server verifies the pair, temporarily assigns that email to the Auth account, and asks Supabase to send the OTP. After the OTP is verified and the password is changed, the server restores the synthetic Auth address so full-name login keeps working.

## Database migration

For an existing project, run `supabase/real_email_recovery.sql` once in Supabase Dashboard → SQL Editor. A fresh install gets the column from `supabase/schema.sql`.

## Server environment variable

Add `SUPABASE_SERVICE_ROLE_KEY` to Vercel for Production, Preview, and Development as a server-only variable. Do not name it `NEXT_PUBLIC_*`, put it in browser code, commit it, or share it in chat. The recovery API requires this key to match names and emails without exposing student records through the public client.

## Cloudflare Turnstile human checker

Create one Cloudflare Turnstile widget in Managed mode and add the production hostname `dodolaifaboruspecialboardingschoolportal.vercel.app` plus `localhost` for local testing. Add its public site key to Vercel as `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and its private secret key as `TURNSTILE_SECRET_KEY`. Use Secret type for the private key. The visible checker appears only on registration and the first password-recovery step; normal login is unchanged.

## MailerSend sandbox SMTP

MailerSend's free sandbox/test domain can be used without a custom domain or payment card. It is intended for testing and is limited to 100 emails per month and up to two unique recipients until approval. Create an SMTP user in MailerSend and keep its password private.

In Supabase Dashboard → Authentication → SMTP Settings, use:

- Host: `smtp.mailersend.net`
- Port: `587` (TLS/STARTTLS; port `2525` is an alternative)
- Username/password: the generated MailerSend SMTP credentials
- Sender name: `Dodola Ifa Boru School`
- Sender email: `hello@test-dnvo4d9j7d3g5r86.mlsender.net`

In Authentication → Providers → Email, keep Email enabled and disable **Confirm email** so registration creates a session immediately. In Authentication → URL Configuration, set the Site URL to `https://dodolaifaboruspecialboardingschoolportal.vercel.app` and allow `https://dodolaifaboruspecialboardingschoolportal.vercel.app/reset-password` plus `http://localhost:3000/reset-password`.

In Authentication → Email Templates → Reset Password, include `{{ .Token }}` prominently. Supabase SMTP only delivers the OTP; it does not validate normal login credentials or homeroom approval.

## Troubleshooting

- “Use the exact full name…” means the normal full-name/password login values do not match Supabase Auth. SMTP is not involved.
- A generic recovery success message means the name/email pair did not match, intentionally without revealing which field was wrong.
- A missing service-role message means `SUPABASE_SERVICE_ROLE_KEY` is absent from the server environment.
- A provider message during Send OTP points to Supabase SMTP configuration, MailerSend sender/test-domain restrictions, rate limits, or the recipient address. Wait for Supabase's recovery throttle before repeating a test.
