import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findRecoverableAccount } from "@/lib/auth/recovery-accounts";
import {
  MAX_REQUESTS_PER_HOUR,
  OTP_TTL_MINUTES,
  RESEND_COOLDOWN_SECONDS,
  assertRecoveryConfigured,
  clientIp,
  generateOtp,
  hashIp,
  hashOtp,
  normalizeEmail,
  sendOtpEmail,
} from "@/lib/auth/recovery";

// Vercel allows SMTP on 465/587 (port 25 is blocked) but a stalled handshake
// still has to fail before the function's limit. 8 s is under the default
// 10 s Hobby budget, and Fluid compute raises that to 300 s anyway.
export const maxDuration = 30;

const GENERIC_MESSAGE =
  "If the full name and recovery email match an active account, a six-digit code has been sent.";

// Same answer, same shape, same timing whether or not the pair exists.
const CANONICAL_DELAY_MS = 350;

function genericResponse() {
  return NextResponse.json({ message: GENERIC_MESSAGE });
}

async function waitAtLeast(startedAt: number) {
  const elapsed = Date.now() - startedAt;
  if (elapsed < CANONICAL_DELAY_MS) {
    await new Promise((resolve) => setTimeout(resolve, CANONICAL_DELAY_MS - elapsed));
  }
}

type ChallengeRow = {
  id: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
  created_at: string;
};

export async function POST(request: Request) {
  const startedAt = Date.now();

  let body: { fullName?: unknown; email?: unknown; turnstileToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter the full name and recovery email." }, { status: 400 });
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  if (fullName.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { error: "Enter the full name and a valid recovery email." },
      { status: 400 },
    );
  }

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (!turnstileSecret) {
    return NextResponse.json({ error: "Human verification is not configured on this deployment." }, { status: 500 });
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

  try {
    assertRecoveryConfigured();
  } catch (error) {
    console.error("[recovery] configuration is incomplete", error);
    return NextResponse.json(
      { error: "Password recovery is not configured on this deployment. Contact the administrator." },
      { status: 500 },
    );
  }

  let admin: SupabaseClient;
  try {
    admin = getSupabaseAdminClient() as SupabaseClient;
  } catch (error) {
    console.error("[recovery] service role key missing", error);
    return NextResponse.json(
      { error: "Password recovery is not configured on this deployment. Contact the administrator." },
      { status: 500 },
    );
  }

  // Rate limit by client even before we know whether the account exists.
  const ipHash = hashIp(clientIp(request));
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentFromIp, error: ipCountError } = await admin
    .from("recovery_challenges")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", hourAgo);
  if (ipCountError) {
    console.error("[recovery] ip rate-limit lookup failed", ipCountError);
  } else if ((recentFromIp ?? 0) >= MAX_REQUESTS_PER_HOUR * 4) {
    return NextResponse.json(
      { error: "Too many reset requests from this network. Try again in an hour." },
      { status: 429 },
    );
  }

  let account;
  try {
    account = await findRecoverableAccount(fullName, email);
  } catch (error) {
    console.error("[recovery] account lookup failed", error);
    await waitAtLeast(startedAt);
    return genericResponse();
  }

  if (!account) {
    await waitAtLeast(startedAt);
    return genericResponse();
  }

  const { data: openChallenges, error: openError } = await admin
    .from("recovery_challenges")
    .select("id, attempts, expires_at, used_at, invalidated_at, created_at")
    .eq("user_id", account.id)
    .gte("created_at", hourAgo)
    .order("created_at", { ascending: false })
    .limit(20);
  if (openError) {
    console.error("[recovery] challenge lookup failed", openError);
    await waitAtLeast(startedAt);
    return genericResponse();
  }

  const challenges = (openChallenges ?? []) as ChallengeRow[];
  const now = Date.now();

  const lastCreatedAt = challenges[0] ? new Date(challenges[0].created_at).getTime() : 0;
  if (lastCreatedAt && now - lastCreatedAt < RESEND_COOLDOWN_SECONDS * 1000) {
    const retryAfter = Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - (now - lastCreatedAt)) / 1000);
    return NextResponse.json(
      { error: `A code was just sent. Wait ${retryAfter}s before requesting another.` },
      { status: 429 },
    );
  }

  if (challenges.length >= MAX_REQUESTS_PER_HOUR) {
    return NextResponse.json(
      { error: "Too many codes requested for this account. Try again in an hour." },
      { status: 429 },
    );
  }

  // Any earlier code stops working as soon as a new one is issued.
  await admin
    .from("recovery_challenges")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("user_id", account.id)
    .is("used_at", null)
    .is("invalidated_at", null);

  const code = generateOtp();
  const expiresAt = new Date(now + OTP_TTL_MINUTES * 60 * 1000).toISOString();

  const { error: insertError } = await admin.from("recovery_challenges").insert({
    user_id: account.id,
    email: account.email,
    code_hash: hashOtp(code, account.id),
    expires_at: expiresAt,
    ip_hash: ipHash,
  });
  if (insertError) {
    console.error("[recovery] could not store the challenge", insertError);
    await waitAtLeast(startedAt);
    return NextResponse.json(
      { error: "The reset code could not be prepared. Try again in a moment." },
      { status: 500 },
    );
  }

  try {
    await sendOtpEmail(account.email, code, account.fullName);
  } catch (error) {
    const code = (error as { code?: string }).code ?? "";
    const connectionProblem = ["ETIMEDOUT", "ECONNECTION", "ESOCKET", "EDNS", "ECONNREFUSED"].includes(code);
    console.error("[recovery] SMTP delivery failed", code || error);
    // Invalidate the code we could not deliver so it cannot be guessed later.
    await admin
      .from("recovery_challenges")
      .update({ invalidated_at: new Date().toISOString() })
      .eq("user_id", account.id)
      .is("used_at", null);
    await waitAtLeast(startedAt);
    return NextResponse.json(
      {
        error: connectionProblem
          ? "The reset email could not be delivered because the mail server could not be reached. Check the SMTP host, port, and credentials, then try again."
          : "The reset email could not be delivered. The mail server rejected it — check the sender address and the provider limits, or contact the administrator.",
      },
      { status: 502 },
    );
  }

  await waitAtLeast(startedAt);
  return genericResponse();
}
