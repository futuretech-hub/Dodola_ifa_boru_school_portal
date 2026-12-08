import "server-only";

import nodemailer, { type Transporter } from "nodemailer";
import { OTP_TTL_MINUTES, RecoveryConfigError, requiredEnv } from "@/lib/auth/recovery-core";

// Re-export the pure helpers so routes have a single import for this feature.
export * from "@/lib/auth/recovery-core";

/* ------------------------------------------------------------------ config */

type MailConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
};

function mailConfig(): MailConfig {
  const host = requiredEnv("SMTP_HOST");
  const port = Number(requiredEnv("SMTP_PORT"));
  const user = requiredEnv("SMTP_USER");
  const pass = requiredEnv("SMTP_PASSWORD");
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new RecoveryConfigError("SMTP_PORT must be a TCP port number.");
  }

  // The From address must belong to a domain the relay has verified. It is
  // required on purpose: falling back to the SMTP username produces a confusing
  // 5xx from MailerSend instead of a clear configuration error.
  const address = requiredEnv("SMTP_FROM");
  if (/[<>\s]/.test(address) || !/^[^@]+@[^@]+\.[^@]+$/.test(address)) {
    throw new RecoveryConfigError(
      "SMTP_FROM must be a bare address such as no-reply@yourdomain (no display name).",
    );
  }
  const displayName = (process.env.SMTP_SENDER_NAME || "Dodola Ifa Boru School").replace(
    /["\\<>]/g,
    "",
  );

  return { host, port, user, pass, from: `"${displayName}" <${address}>` };
}

export function assertRecoveryConfigured() {
  requiredEnv("RECOVERY_OTP_PEPPER");
  requiredEnv("RECOVERY_TICKET_SECRET");
  mailConfig();
}

/* -------------------------------------------------------------------- mail */

let transporter: Transporter | null = null;

function getTransporter() {
  if (!transporter) {
    const config = mailConfig();
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      // 465 speaks TLS immediately; 587/2525 upgrade with STARTTLS.
      secure: config.port === 465,
      requireTLS: config.port !== 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendOtpEmail(to: string, code: string, fullName: string) {
  const config = mailConfig();
  const safeName = escapeHtml(fullName);
  const safeCode = escapeHtml(code);

  await getTransporter().sendMail({
    from: config.from,
    to,
    subject: `${code} is your Dodola Ifa Boru reset code`,
    text: [
      `Hello ${fullName},`,
      "",
      `Your password reset code is: ${code}`,
      "",
      `It expires in ${OTP_TTL_MINUTES} minutes and can be used once.`,
      "If you did not ask for this, ignore this email; your password is unchanged.",
      "",
      "Dodola Ifa Boru Special Boarding School",
    ].join("\n"),
    html: `
      <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;color:#1b2430">
        <h2 style="margin:0 0 8px">Reset your password</h2>
        <p style="margin:0 0 16px">Hello ${safeName}, use this code to choose a new password:</p>
        <p style="font-size:34px;letter-spacing:10px;font-weight:700;margin:24px 0;padding:16px 0;text-align:center;background:#f2f6fc;border-radius:12px">${safeCode}</p>
        <p style="margin:0 0 8px">The code expires in ${OTP_TTL_MINUTES} minutes and works once.</p>
        <p style="margin:0;color:#5b6673;font-size:13px">If you did not request a reset, ignore this email — your password stays the same.</p>
        <p style="margin:24px 0 0;color:#5b6673;font-size:13px">Dodola Ifa Boru Special Boarding School</p>
      </div>`,
  });
}

export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}
