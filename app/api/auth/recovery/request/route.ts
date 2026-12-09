import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const GENERIC_MESSAGE = "If the full name and email match an approved account, a reset code has been sent.";

type RecoveryProfile = {
  id: string;
  full_name: string;
  student_profiles: { email: string | null } | { email: string | null }[] | null;
};

function normalize(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function POST(request: Request) {
  let body: { fullName?: unknown; email?: unknown; turnstileToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter the full name and recovery email." }, { status: 400 });
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  if (fullName.length < 3 || !email.includes("@")) {
    return NextResponse.json({ error: "Enter the full name and a valid recovery email." }, { status: 400 });
  }

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (!turnstileSecret) {
    return NextResponse.json({ error: "Human verification is not configured on the server." }, { status: 500 });
  }
  if (!turnstileToken) {
    return NextResponse.json({ error: "Complete the human verification and try again." }, { status: 400 });
  }
  const turnstileData = new FormData();
  turnstileData.append("secret", turnstileSecret);
  turnstileData.append("response", turnstileToken);
  const turnstileResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: turnstileData,
    cache: "no-store",
  });
  const turnstileResult = await turnstileResponse.json() as { success?: boolean };
  if (!turnstileResponse.ok || !turnstileResult.success) {
    return NextResponse.json({ error: "Human verification failed. Please complete the checkbox again." }, { status: 403 });
  }

  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Password recovery is not configured: the administrator must add SUPABASE_SERVICE_ROLE_KEY to the server environment." }, { status: 500 });
  }

  const { data: profileData, error: profileError } = await admin
    .from("profiles")
    .select("id, full_name, student_profiles(email)")
    .eq("role", "student")
    .eq("account_status", "active")
    .ilike("full_name", fullName)
    .maybeSingle();
  const profile = profileData as RecoveryProfile | null;

  if (profileError) {
    return NextResponse.json({ error: "The recovery service could not check the student profile. Verify the database migration and try again." }, { status: 500 });
  }

  const studentProfile = Array.isArray(profile?.student_profiles) ? profile.student_profiles[0] : profile?.student_profiles;
  if (!profile || normalize(profile.full_name) !== normalize(fullName) || studentProfile?.email?.toLowerCase() !== email) {
    return NextResponse.json({ message: GENERIC_MESSAGE });
  }

  const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.id);
  if (authUserError || !authUser.user) {
    return NextResponse.json({ error: "The matching student account could not be found in Supabase Auth." }, { status: 500 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return NextResponse.json({ error: "Password recovery is not configured: public Supabase environment variables are missing on the server." }, { status: 500 });
  }

  const originalAuthEmail = authUser.user.email;
  const { error: updateError } = await admin.auth.admin.updateUserById(profile.id, {
    email,
    email_confirm: true,
  });
  if (updateError) {
    return NextResponse.json({ error: `Supabase could not prepare this recovery email: ${updateError.message}` }, { status: 502 });
  }

  const publicClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false } });
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://dodolaifaboruspecialboardingschoolportal.vercel.app";
  const { error: resetError } = await publicClient.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl}/reset-password`,
  });

  if (resetError) {
    if (originalAuthEmail) {
      await admin.auth.admin.updateUserById(profile.id, { email: originalAuthEmail, email_confirm: true });
    }
    return NextResponse.json({ error: `Supabase could not send the reset code. Check Supabase SMTP and the MailerSend sender/test-domain limits. Provider message: ${resetError.message}` }, { status: 502 });
  }

  return NextResponse.json({ message: GENERIC_MESSAGE });
}
