import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Create a teacher or admin account.
 *
 * Staff accounts cannot be created from the browser: the temporary password would
 * end up in the page, in devtools, and in any error report. So the browser sends
 * only the name, role and recovery email; the password is generated here, the
 * account is active immediately, and the plain text is returned once so the super
 * admin can hand it over. Nothing is stored in the portal.
 */

// Only these two. Teachers register themselves at /teacher_registration.
const ALLOWED_ROLES = ["academic_leader", "super_admin"] as const;
type StaffRole = (typeof ALLOWED_ROLES)[number];

/** Turn a full name into the same internal login address students use. */
function staffAuthEmail(fullName: string) {
  const normalized = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${normalized}@students.dodola.local`;
}

/** Readable but strong: 4 groups of 4, no characters that look alike. */
function generateTempPassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  let out = "";
  for (let i = 0; i < 16; i += 1) {
    if (i > 0 && i % 4 === 0) out += "-";
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export async function POST(request: Request) {
  // 1. Who is asking? Verify with the caller's own session, never the service role.
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in as a super admin to add staff." }, { status: 401 });
  }

  const { data: caller } = await supabase
    .from("profiles")
    .select("role, account_status")
    .eq("id", user.id)
    .maybeSingle();

  if (!caller || caller.role !== "super_admin" || caller.account_status !== "active") {
    return NextResponse.json({ error: "Only an active super admin can add staff." }, { status: 403 });
  }

  // 2. Validate the request before touching Auth.
  let body: { fullName?: unknown; role?: unknown; recoveryEmail?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
  const role = typeof body.role === "string" ? body.role : "";
  const recoveryEmail = typeof body.recoveryEmail === "string" ? body.recoveryEmail.trim().toLowerCase() : "";

  if (fullName.length < 3 || fullName.length > 80) {
    return NextResponse.json({ error: "Enter the staff member's full name (3 to 80 characters)." }, { status: 400 });
  }
  if (!/^[a-z0-9 .'-]+$/i.test(fullName)) {
    return NextResponse.json({ error: "Use letters, spaces, apostrophes, dots and hyphens in the name." }, { status: 400 });
  }
  if (!ALLOWED_ROLES.includes(role as StaffRole)) {
    return NextResponse.json(
      { error: "Only an academic leader or super admin can be created here. Teachers register at /teacher_registration." },
      { status: 400 },
    );
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recoveryEmail)) {
    return NextResponse.json({ error: "Enter the staff member's real email so they can recover their password." }, { status: 400 });
  }

  // The service-role client is untyped in this project, so widen it explicitly.
  const admin: SupabaseClient = getSupabaseAdminClient() as SupabaseClient;
  const authEmail = staffAuthEmail(fullName);

  // 3. One account per full name, because login is by full name.
  const { data: existing } = await admin
    .from("profiles")
    .select("id, full_name, role")
    .ilike("full_name", fullName)
    .maybeSingle();

  if (existing) {
    return NextResponse.json(
      { error: `An account already exists for ${existing.full_name}. Change its role in the accounts list instead of creating a new one.` },
      { status: 409 },
    );
  }

  const tempPassword = generateTempPassword();

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: authEmail,
    password: tempPassword,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (createError || !created.user) {
    return NextResponse.json(
      { error: createError?.message ?? "The staff account could not be created." },
      { status: 400 },
    );
  }

  // The signup trigger created a pending student profile. Promote it now.
  const { error: profileError } = await admin
    .from("profiles")
    .update({
      role,
      account_status: "active",
      full_name: fullName,
      recovery_email: recoveryEmail,
      updated_at: new Date().toISOString(),
    })
    .eq("id", created.user.id);

  if (profileError) {
    // Do not leave an orphan Auth user behind that blocks the next attempt.
    await admin.auth.admin.deleteUser(created.user.id);
    return NextResponse.json({ error: profileError.message }, { status: 500 });
  }

  // 4. Record it. The RPC is SQL-only, so write the audit row directly.
  await admin.from("admin_audit_log").insert({
    actor_id: user.id,
    actor_name: null,
    action: "create_staff",
    target_id: created.user.id,
    target_name: fullName,
    detail: { role, recovery_email: recoveryEmail, via: "api" },
  });

  return NextResponse.json({
    ok: true,
    account: {
      id: created.user.id,
      fullName,
      role,
      loginEmail: authEmail,
      recoveryEmail,
      temporaryPassword: tempPassword,
    },
    note: "Give this temporary password to the staff member directly. They can change it from the account menu after signing in.",
  });
}
