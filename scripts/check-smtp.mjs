/**
 * SMTP diagnostics for the OTP recovery flow.
 *
 *   node --env-file=.env.local scripts/check-smtp.mjs
 *   node --env-file=.env.local scripts/check-smtp.mjs you@example.com
 *
 * It checks the variables, opens the connection, authenticates, and — only if
 * you pass an address — sends one real test message. Nothing is logged that
 * would reveal the password or the OTP pepper.
 *
 * Requires Node.js 20.6 or newer for --env-file.
 */

import nodemailer from "nodemailer";

const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"];

const mask = (value) =>
  !value ? "(missing)" : `${value.slice(0, 4)}…${value.slice(-2)} (${value.length} chars)`;

let problems = 0;
const ok = (label, detail = "") => console.log(`  ok    ${label}${detail ? ` — ${detail}` : ""}`);
const bad = (label, detail = "") => {
  problems += 1;
  console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log("\n1. Environment");
for (const name of required) {
  if (process.env[name]) ok(name, name === "SMTP_PASSWORD" ? mask(process.env[name]) : process.env[name]);
  else bad(name, "not set");
}
for (const name of ["RECOVERY_OTP_PEPPER", "RECOVERY_TICKET_SECRET"]) {
  const value = process.env[name] ?? "";
  if (value.length >= 32) ok(name, `${value.length} chars`);
  else bad(name, value ? `only ${value.length} chars, use 32 or more` : "not set");
}
if (process.env.RECOVERY_OTP_PEPPER && process.env.RECOVERY_OTP_PEPPER === process.env.RECOVERY_TICKET_SECRET) {
  bad("secrets are distinct", "pepper and ticket secret are identical");
}
if (process.env.SMTP_FROM && /</.test(process.env.SMTP_FROM)) {
  bad("SMTP_FROM is a bare address", "remove the display name; use SMTP_SENDER_NAME for that");
}

if (problems) {
  console.log(`\n${problems} configuration problem(s). Fix them before testing delivery.\n`);
  process.exit(1);
}

const port = Number(process.env.SMTP_PORT);
console.log("\n2. Address shape");
ok("host", process.env.SMTP_HOST);
ok("port", `${port} (${port === 465 ? "implicit TLS" : "STARTTLS"})`);
ok("from", process.env.SMTP_FROM);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.SMTP_FROM)) bad("from is a valid email", process.env.SMTP_FROM);

console.log("\n3. Connection and authentication");
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port,
  secure: port === 465,
  requireTLS: port !== 465,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
  logger: false,
  debug: false,
});

try {
  const started = Date.now();
  await transporter.verify();
  ok("SMTP handshake and login", `${Date.now() - started} ms`);
} catch (error) {
  bad("SMTP handshake and login", error.message);
  console.log("\n  Hints:");
  console.log("  • EAUTH / 535: username or password is wrong. MailerSend shows the password once;");
  console.log("    use Reset credentials if it was lost.");
  console.log("  • ETIMEDOUT / ECONNREFUSED: the host blocks outbound SMTP, or use port 2525.");
  console.log("  • Certificate errors: port 465 uses implicit TLS, 587/2525 use STARTTLS.\n");
  process.exit(1);
}

const recipient = process.argv[2];
if (!recipient) {
  console.log("\n4. Send test — skipped (pass a recipient address to send one).\n");
  process.exit(0);
}

console.log("\n4. Send test");
try {
  const info = await transporter.sendMail({
    from: `"${process.env.SMTP_SENDER_NAME || "Dodola Ifa Boru School"}" <${process.env.SMTP_FROM}>`,
    to: recipient,
    subject: "SMTP test from the school portal",
    text: "If you can read this, the portal can deliver password reset codes.",
    html: "<p>If you can read this, the portal can deliver password reset codes.</p>",
  });
  ok("message accepted", info.messageId ?? "");
  console.log(`\n  Check the inbox of ${recipient}. If nothing arrives, look at the spam folder,`);
  console.log("  then check the MailerSend activity log for a hard bounce or a domain rejection.\n");
} catch (error) {
  bad("delivery", error.message);
  console.log("\n  MailerSend sandbox reminders:");
  console.log("  • Until approval: 100 emails/month, 100 requests/day, 2 unique recipients.");
  console.log("  • The From address must be on the trial domain, e.g. Ifaboru@test-xxx.mlsender.net.");
  console.log("  • Sending to anyone other than the account owner is blocked in sandbox mode.\n");
  process.exit(1);
}
