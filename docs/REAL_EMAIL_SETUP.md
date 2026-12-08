# Real student email and free OTP recovery setup

The portal now uses the email entered during registration as the canonical Supabase Auth email. Students can also open **Student profile**, replace an old address with a real one, and save it. Supabase sends a confirmation message when an Auth email is changed; the new address must be confirmed before it should be used for recovery.

## Recommended free SMTP provider

Brevo is the recommended starting point for a small school deployment because its official free SMTP plan advertises up to 300 emails per day. Create an account at <https://www.brevo.com/free-smtp-server/>, verify the sender address or school domain, and create an SMTP key. Do not put the key in this repository, `.env.local`, the frontend, or GitHub Actions.

## Supabase Dashboard

1. Open **Authentication → Providers → Email** and enable email/password authentication.
2. Open **Authentication → URL Configuration**. Set the Site URL to `https://dodolaifaboruspecialboardingschoolportal.vercel.app` and add `http://localhost:3000/reset-password` plus `https://dodolaifaboruspecialboardingschoolportal.vercel.app/reset-password` to Redirect URLs.
3. Open **Authentication → SMTP Settings** and enter the SMTP host, port, username, password/API key, and verified sender from Brevo. These values stay only in Supabase.
4. Open **Authentication → Email Templates → Reset Password**. Keep the template's recipient and branding, and include the six-digit variable `{{ .Token }}` prominently in the message. Explain that it expires and must be entered in the portal. The portal calls `resetPasswordForEmail`, `verifyOtp({ email, token, type: "recovery" })`, and then `updateUser({ password })`.
5. Send a test recovery email from a real student account. Supabase's default request throttle is one recovery request per user per 60 seconds, so repeated tests must wait before requesting another code.

The built-in Supabase email provider can be used for initial testing, but its current project limit is very low. SMTP credentials are provider secrets and must never be committed.

## Important migration note

Existing accounts created before this feature may still have an address ending in `@students.dodola.local`. Those accounts should sign in with the existing account, open **Student profile**, enter a real email, save it, and confirm the verification message. New registrations require a real email and no longer generate a fake address.
