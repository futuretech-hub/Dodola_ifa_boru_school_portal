import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { studentAuthEmail } from "@/lib/supabase";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "The recovery session has expired. Request a new code." }, { status: 401 });
  }

  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Password recovery is not configured: the administrator must add SUPABASE_SERVICE_ROLE_KEY to the server environment." }, { status: 500 });
  }

  const { data: profileData, error: profileError } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", userData.user.id)
    .maybeSingle();
  const profile = profileData as { full_name: string } | null;
  if (profileError || !profile?.full_name) {
    return NextResponse.json({ error: "The student profile could not be found." }, { status: 500 });
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(userData.user.id, {
    email: studentAuthEmail(profile.full_name),
    email_confirm: true,
  });
  if (updateError) {
    return NextResponse.json({ error: `The internal full-name login could not be restored: ${updateError.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
