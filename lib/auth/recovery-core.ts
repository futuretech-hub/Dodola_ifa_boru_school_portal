/**
 * Pure recovery logic: codes, hashes, reset tickets, and password rules.
 *
 * No network, no mail transport, and no `server-only` guard, so this module can
 * be exercised directly with `node --experimental-strip-types`
 * (`scripts/test-recovery.mjs`) as well as imported by the API routes.
 */

import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_REQUESTS_PER_HOUR = 5;
export const TICKET_TTL_MINUTES = 10;

export const TICKET_COOKIE_NAME = "difb_recovery_ticket";

export class RecoveryConfigError extends Error {}

export function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new RecoveryConfigError(`Missing ${name} on the server.`);
  return value;
}

/* -------------------------------------------------------------- normalise */

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/* ------------------------------------------------------------------ codes */

function pepper() {
  return requiredEnv("RECOVERY_OTP_PEPPER");
}

/** Six digits from the CSPRNG. Never Math.random. */
export function generateOtp() {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

export function hashOtp(code: string, userId: string) {
  // The user id is mixed in so a stored hash cannot be replayed for another account.
  return createHash("sha256").update(`${userId}:${code}:${pepper()}`).digest("hex");
}

export function otpMatches(code: string, userId: string, storedHash: string) {
  const candidate = Buffer.from(hashOtp(code, userId), "hex");
  if (!/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  const stored = Buffer.from(storedHash, "hex");
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
}

/** Stable, non-reversible client identifier for rate limiting. */
export function hashIp(ip: string) {
  return createHmac("sha256", pepper()).update(ip || "unknown").digest("hex").slice(0, 32);
}

/* ---------------------------------------------------------------- tickets */

type TicketPayload = {
  userId: string;
  challengeId: string;
  exp: number;
};

function sign(value: string) {
  return createHmac("sha256", requiredEnv("RECOVERY_TICKET_SECRET"))
    .update(value)
    .digest("base64url");
}

export function createResetTicket(userId: string, challengeId: string) {
  const payload: TicketPayload = {
    userId,
    challengeId,
    exp: Math.floor(Date.now() / 1000) + TICKET_TTL_MINUTES * 60,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readResetTicket(token: string | undefined | null): TicketPayload | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = Buffer.from(sign(body));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TicketPayload;
    if (
      typeof payload.userId !== "string" ||
      typeof payload.challengeId !== "string" ||
      typeof payload.exp !== "number" ||
      payload.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function ticketCookieOptions(maxAgeSeconds = TICKET_TTL_MINUTES * 60) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/* ----------------------------------------------------------------- policy */

export function passwordProblem(password: string, fullName: string) {
  if (password.length < 8) return "Use a password with at least 8 characters.";
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) {
    return "Use at least one letter and one number in your password.";
  }
  // Reject the whole name and any single name part of four letters or more, so
  // "Samuel Alemu Gebre" blocks "samuel2026" as well as "samuelalemugebre".
  const compactPassword = password.toLowerCase().replace(/[^a-z0-9]/g, "");
  const nameParts = normalizeName(fullName)
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length >= 4);
  const compactName = nameParts.join("");
  if (
    (compactName.length >= 4 && compactPassword.includes(compactName)) ||
    nameParts.some((part) => compactPassword.includes(part))
  ) {
    return "Your password cannot contain your name.";
  }
  return null;
}
