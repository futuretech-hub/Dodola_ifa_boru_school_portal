import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAccountById } from "@/lib/auth/recovery-accounts";
import {
  TICKET_COOKIE_NAME,
  passwordProblem,
  readResetTicket,
  ticketCookieOptions,
} from "@/lib/auth/recovery";

/**
 * Finish the reset with the service-role client.
 *
 * The previous flow changed the password from the browser and then relied on a
 * second request to put the synthetic Auth email back. If the browser lost its
 * session in between, the student was left unable to sign in with a full name.
 * Here the password change is one server-side call and the Auth email is never
 * touched.
 */
export async function POST(request: Request) {
  const cookieStore = await cookies();
  const ticket = readResetTicket(cookieStore.get(TICKET_COOKIE_NAME)?.value);

  if (!ticket) {
    return NextResponse.json(
      { error: "Your reset session expired. Request a new code." },
      { status: 401 },
    );
  }

  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter a new password." }, { status: 400 });
  }
  const password = typeof body.password === "string" ? body.password : "";

  let admin: SupabaseClient;
  try {
    admin = getSupabaseAdminClient() as SupabaseClient;
  } catch {
    return NextResponse.json({ error: "Password recovery is not configured on this deployment." }, { status: 500 });
  }

  const account = await loadAccountById(ticket.userId);
  if (!account || account.account_status !== "active") {
    return NextResponse.json({ error: "This account cannot be reset." }, { status: 403 });
  }

  const problem = passwordProblem(password, account.full_name);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }

  const { data: challenge, error: challengeError } = await admin
    .from("recovery_challenges")
    .select("id, user_id, used_at, invalidated_at, expires_at")
    .eq("id", ticket.challengeId)
    .eq("user_id", ticket.userId)
    .maybeSingle();

  if (challengeError) {
    console.error("[recovery] commit lookup failed", challengeError);
    return NextResponse.json({ error: "The reset could not be completed. Try again." }, { status: 500 });
  }
  const row = challenge as { used_at: string | null; invalidated_at: string | null } | null;
  if (!row || row.used_at || row.invalidated_at) {
    return NextResponse.json({ error: "This reset code was already used. Request a new one." }, { status: 401 });
  }

  // Claim the challenge before changing anything so a replay loses the race.
  const { data: claimed, error: claimError } = await admin
    .from("recovery_challenges")
    .update({ used_at: new Date().toISOString() })
    .eq("id", ticket.challengeId)
    .is("used_at", null)
    .select("id")
    .maybeSingle();

  if (claimError || !claimed) {
    return NextResponse.json({ error: "This reset code was already used. Request a new one." }, { status: 401 });
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(ticket.userId, {
    password,
  });

  if (updateError) {
    // Hand the challenge back so the student can retry with the same code.
    await admin.from("recovery_challenges").update({ used_at: null }).eq("id", ticket.challengeId);
    console.error("[recovery] password update failed", updateError.message);
    return NextResponse.json(
      { error: `The new password was rejected by Supabase: ${updateError.message}` },
      { status: 502 },
    );
  }

  const response = NextResponse.json({
    ok: true,
    message: "Password updated. Sign in with your full name and the new password.",
  });
  response.cookies.set(TICKET_COOKIE_NAME, "", ticketCookieOptions(0));
  return response;
}
