# Email recovery research

- Supabase password recovery: `supabase.auth.resetPasswordForEmail(email, { redirectTo })` sends a recovery email; the reset page calls `updateUser({ password })`. Official source: https://supabase.com/docs/guides/auth/passwords
- Supabase email templates support `{{ .Token }}` as a 6-digit OTP and `{{ .TokenHash }}` for custom verification links. The redirect URL must be allow-listed. Official source: https://supabase.com/docs/guides/auth/auth-email-templates
- Supabase built-in email provider currently allows 2 emails per hour per project. Password reset requests are rate-limited to once per 60 seconds per user by default. Official source: https://supabase.com/docs/guides/auth/rate-limits
- Supabase email OTP docs: a six-digit code is sent by `signInWithOtp`; the code is verified with `verifyOtp({ email, token, type: 'email' })`. Official source: https://supabase.com/docs/guides/auth/auth-email-passwordless
- Brevo official free SMTP page: up to 300 emails/day on the free plan; no credit card stated; sender/domain verification and SMTP activation may be required. Source: https://www.brevo.com/free-smtp-server/
- MailerSend official SMTP page: free plan after approval/domain verification, 500 emails/month. Source: https://www.mailersend.com/features/smtp-relay
- Resend official pricing: free plan 3,000 transactional emails/month with 100/day limit; SMTP relay is listed as included. Source: https://resend.com/pricing

## MailerSend no-domain sandbox

MailerSend's official sandbox documentation says Sandbox mode can use a MailerSend trial/test domain without a payment method. It allows 100 emails per month, 100 requests per day, one SMTP user, and up to two unique recipients until the account is approved. Source: https://www.mailersend.com/help/sandbox-mode-and-the-professional-trial

MailerSend's official getting-started guide says a test-domain sender can be made up, such as `hello@YOUR_TEST_DOMAIN`, and SMTP uses `smtp.mailersend.net` on port 587 or 2525 with TLS/STARTTLS. Source: https://www.mailersend.com/help/getting-started

MailerSend's official SMTP guide confirms a verified custom domain is required for unrestricted production sending, while the test domain is intended for initial testing. Source: https://www.mailersend.com/help/smtp-relay
