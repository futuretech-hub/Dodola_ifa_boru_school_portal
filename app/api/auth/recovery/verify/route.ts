import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAccountById } from "@/lib/auth/recovery-accounts";
import {
  MAX_ATTEMPTS,
  OTP_LENGTH,
  RecoveryConfigError,
  TICKET_COOKIE_NAME,
  createResetTicket,
  otpMatches,
  ticketCookieOptions,
} from "@/lib/auth/recovery";

const INVALID = "That code is invalid or has expired. Request a new code.";

type ChallengeRow = {
  id: string;
  user_id: string;
  email: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
};

export async function POST(request: Request) {
  let body: { fullName?: unknown; email?: unknown; code?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter the six-digit code." }, { status: 400 });
  }

  const fullName = typeof body.fullName === "string" ? body.fullName : "";
  const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";

  if (fullName.trim().length < 3 || !email.includes("@")) {
    return NextResponse.json({ error: "Start the reset again from your full name and email." }, { status: 400 });
  }
  if (code.length !== OTP_LENGTH) {
    return NextResponse.json({ error: `The code must be ${OTP_LENGTH} digits.` }, { status: 400 });
  }

  let admin: SupabaseClient;
  try {
    admin = getSupabaseAdminClient() as SupabaseClient;
  } catch {
    return NextResponse.json({ error: "Password recovery is not configured on this deployment." }, { status: 500 });
  }

  const { data: rows, error } = await admin
    .from("recovery_challenges")
    .select("id, user_id, email, code_hash, attempts, expires_at, used_at, invalidated_at")
    .eq("email", email)
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) {
    console.error("[recovery] verify lookup failed", error);
    return NextResponse.json({ error: "The code could not be checked. Try again." }, { status: 500 });
  }

  const challenges = (rows ?? []) as ChallengeRow[];
  const challenge = challenges.find(
    (row) => !row.used_at && !row.invalidated_at && new Date(row.expires_at).getTime() > Date.now(),
  );

  if (!challenge) {
    return NextResponse.json({ error: INVALID }, { status: 400 });
  }

  // The name must still match the account that owns the challenge.
  const account = await loadAccountById(challenge.user_id);
  if (!account || account.account_status !== "active") {
    return NextResponse.json({ error: INVALID }, { status: 400 });
  }
  const expectedName = account.full_name.trim().replace(/\s+/g, " ").toLowerCase();
  if (expectedName !== fullName.trim().replace(/\s+/g, " ").toLowerCase()) {
    return NextResponse.json({ error: INVALID }, { status: 400 });
  }

  if (challenge.attempts >= MAX_ATTEMPTS) {
    return NextResponse.json(
      { error: "Too many incorrect attempts. Request a new code." },
      { status: 429 },
    );
  }

  if (!otpMatches(code, challenge.user_id, challenge.code_hash)) {
    await admin
      .from("recovery_challenges")
      .update({ attempts: challenge.attempts + 1 })
      .eq("id", challenge.id);
    return NextResponse.json({ error: "That code is not correct." }, { status: 400 });
  }

  let ticket: string;
  try {
    ticket = createResetTicket(challenge.user_id, challenge.id);
  } catch (error) {
    if (error instanceof RecoveryConfigError) {
      console.error("[recovery] ticket secret missing", error);
      return NextResponse.json({ error: "Password recovery is not configured on this deployment." }, { status: 500 });
    }
    throw error;
  }

  const response = NextResponse.json({ ok: true, message: "Code verified. Choose a new password." });
  response.cookies.set(TICKET_COOKIE_NAME, ticket, ticketCookieOptions());
  return response;
}
