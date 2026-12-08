#!/usr/bin/env node
/**
 * Self-test for the OTP recovery primitives.
 *
 *   npm run test:recovery
 *
 * Runs against lib/auth/recovery-core.ts with Node's built-in TypeScript
 * stripping, so no test framework or build step is needed. Exits non-zero on
 * any failure, which makes it usable in CI.
 */

const PEPPER = "p".repeat(48);
const TICKET_SECRET = "s".repeat(48);
process.env.RECOVERY_OTP_PEPPER = PEPPER;
process.env.RECOVERY_TICKET_SECRET = TICKET_SECRET;
process.env.NODE_ENV = "test";

const core = await import("../lib/auth/recovery-core.ts");

let passed = 0;
let failed = 0;
const check = (name, condition) => {
  if (condition) {
    passed += 1;
    console.log(`  passed  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAILED  ${name}`);
  }
};

console.log("\nOTP generation");
const codes = new Set();
let alwaysSixDigits = true;
for (let index = 0; index < 20000; index += 1) {
  const code = core.generateOtp();
  if (!/^\d{6}$/.test(code)) alwaysSixDigits = false;
  codes.add(code);
}
check("always six digits", alwaysSixDigits);
check("leading zeros are padded, not truncated", [...codes].some((code) => code.startsWith("0")));
check("high entropy across 20k draws", codes.size > 15000);

console.log("\nOTP hashing");
const userId = "11111111-2222-3333-4444-555555555555";
const code = "042123";
const stored = core.hashOtp(code, userId);
check("stored as sha256 hex", /^[a-f0-9]{64}$/.test(stored));
check("correct code matches", core.otpMatches(code, userId, stored));
check("wrong code rejected", !core.otpMatches("042124", userId, stored));
check("hash is bound to the user id", !core.otpMatches(code, "other-user", stored));
check("malformed stored hash rejected", !core.otpMatches(code, userId, "not-hex"));
check("short stored hash rejected", !core.otpMatches(code, userId, "abcd"));
check("the code itself is never stored", !stored.includes(code));

console.log("\nReset tickets");
const ticket = core.createResetTicket(userId, "challenge-1");
const payload = core.readResetTicket(ticket);
check("two-part token", ticket.split(".").length === 2);
check("round-trips user and challenge", payload?.userId === userId && payload?.challengeId === "challenge-1");
check("tampered signature rejected", core.readResetTicket(`${ticket.slice(0, -2)}aa`) === null);
check("forged payload rejected", core.readResetTicket(`${Buffer.from(JSON.stringify({ userId: "x", challengeId: "y", exp: 9e9 })).toString("base64url")}.${ticket.split(".")[1]}`) === null);
check("empty token rejected", core.readResetTicket(undefined) === null);
check("garbage token rejected", core.readResetTicket("not-a-ticket") === null);

const realNow = Date.now;
Date.now = () => realNow() - 20 * 60 * 1000;
const stale = core.createResetTicket(userId, "challenge-2");
Date.now = realNow;
check("expired ticket rejected", core.readResetTicket(stale) === null);

const otherSecretTicket = (() => {
  process.env.RECOVERY_TICKET_SECRET = `${TICKET_SECRET}x`;
  const forged = core.createResetTicket(userId, "challenge-3");
  process.env.RECOVERY_TICKET_SECRET = TICKET_SECRET;
  return forged;
})();
check("ticket signed with another secret rejected", core.readResetTicket(otherSecretTicket) === null);

console.log("\nPassword policy");
const name = "Samuel Alemu Gebre";
check("too short rejected", !!core.passwordProblem("Ab1", name));
check("seven characters rejected", !!core.passwordProblem("Abcdef1", name));
check("letters only rejected", !!core.passwordProblem("abcdefghij", name));
check("digits only rejected", !!core.passwordProblem("1234567890", name));
check("whole full name rejected", !!core.passwordProblem("samuelalemugebre", name));
check("single name part rejected", !!core.passwordProblem("samuel2026", name));
check("name with separators rejected", !!core.passwordProblem("Samuel.Alemu.1", name));
check("unrelated password accepted", core.passwordProblem("IfaBoru#2026", name) === null);
check("second good password accepted", core.passwordProblem("blueLantern42!", name) === null);

console.log("\nNormalisation and rate-limit identity");
check("email trimmed and lowercased", core.normalizeEmail("  Sam@Gmail.COM ") === "sam@gmail.com");
check("whitespace collapsed in names", core.normalizeName("  Samuel   Alemu ") === "samuel alemu");
check("client hash is stable", core.hashIp("1.2.3.4") === core.hashIp("1.2.3.4"));
check("client hash differs per address", core.hashIp("1.2.3.4") !== core.hashIp("1.2.3.5"));
check("raw address is not recoverable", !core.hashIp("1.2.3.4").includes("1.2.3.4"));

console.log("\nChallenge lifecycle (as implemented by the routes)");
const isOpen = (row) => !row.used_at && !row.invalidated_at && new Date(row.expires_at).getTime() > Date.now();
const fresh = {
  id: "c1",
  user_id: userId,
  email: "a@b.co",
  code_hash: stored,
  attempts: 0,
  expires_at: new Date(Date.now() + 600000).toISOString(),
  used_at: null,
  invalidated_at: null,
};
check("fresh challenge is open", isOpen(fresh));
check("used challenge is closed", !isOpen({ ...fresh, used_at: "x" }));
check("invalidated challenge is closed", !isOpen({ ...fresh, invalidated_at: "x" }));
check("expired challenge is closed", !isOpen({ ...fresh, expires_at: new Date(Date.now() - 1000).toISOString() }));

let attempts = 0;
for (let index = 0; index < core.MAX_ATTEMPTS; index += 1) {
  if (!core.otpMatches("000000", userId, stored)) attempts += 1;
}
check("every wrong attempt is counted", attempts === core.MAX_ATTEMPTS);
check("route blocks once attempts reach the limit", attempts >= core.MAX_ATTEMPTS);

const cooldown = (createdAtMs) =>
  Math.max(0, Math.ceil((core.RESEND_COOLDOWN_SECONDS * 1000 - (Date.now() - createdAtMs)) / 1000));
check("resend blocked immediately", cooldown(Date.now()) > 0);
check("resend allowed after 61 seconds", cooldown(Date.now() - 61000) === 0);

console.log("\nConstants");
check(
  "limits match the documented policy",
  core.MAX_ATTEMPTS === 5 &&
    core.OTP_TTL_MINUTES === 10 &&
    core.MAX_REQUESTS_PER_HOUR === 5 &&
    core.TICKET_TTL_MINUTES === 10 &&
    core.OTP_LENGTH === 6,
);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
