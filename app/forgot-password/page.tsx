"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DecorativeWaves } from "@/components/DecorativeWaves";
import { FieldShell, LockIcon, UserIcon } from "@/components/auth-fields";

type Stage = "request" | "verify" | "reset";

const MIN_PASSWORD_LENGTH = 8;
const RESEND_SECONDS = 60;

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("request");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const requestCode = async (name: string, address: string) => {
    setError("");
    setNotice("");
    if (name.length < 3) {
      setError("Enter the full name used during registration.");
      return;
    }
    if (!address || !address.includes("@")) {
      setError("Enter the recovery email saved on the account.");
      return;
    }
    setBusy(true);
    const response = await fetch("/api/auth/recovery/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: name, email: address }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "The reset code could not be sent. Try again in a minute.");
      if (response.status === 429) setCooldown(RESEND_SECONDS);
      return;
    }
    setFullName(name);
    setEmail(address);
    setStage("verify");
    setCooldown(RESEND_SECONDS);
    setOtp("");
    setNotice("A six-digit code was sent. Check your email and enter it below.");
  };

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestCode(fullName.trim(), email.trim().toLowerCase());
  };

  const submitCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setBusy(true);
    const response = await fetch("/api/auth/recovery/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName, email, code: otp }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "That code is invalid or expired. Request a new code and try again.");
      return;
    }
    setStage("reset");
    setNotice("Code verified. Choose a new password.");
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (!/[a-z]/i.test(password) || !/\d/.test(password)) {
      setError("Use at least one letter and one number in your password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    const response = await fetch("/api/auth/recovery/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "The password could not be saved. Request a new code and try again.");
      if (response.status === 401) setStage("request");
      return;
    }
    router.replace("/?reset=success");
  };

  const heading =
    stage === "request"
      ? "Recover your password"
      : stage === "verify"
        ? "Enter your email code"
        : "Choose a new password";

  return (
    <main className="portal-landing">
      <section className="auth-stage" aria-label="Password recovery">
        <div className="hero-visual">
          <div className="hero-photo" role="img" aria-label="Dodola Ifa Boru school campus" />
          <div className="hero-sky-wash" />
          <div className="hero-copy">
            <div className="school-mark" aria-label="Ifa Boru school emblem">
              <div className="school-mark-fallback">IFB</div>
            </div>
            <h1>Dodola Ifa Boru</h1>
            <p className="hero-school-name">Special Boarding School</p>
          </div>
          <DecorativeWaves className="hero-waves" />
        </div>

        <div className="auth-panel">
          <div className="auth-heading">
            <p className="panel-kicker">Password recovery</p>
            <h2>{heading}</h2>
            <p>
              {stage === "request"
                ? "Confirm your full name and recovery email. We send a six-digit code to that address."
                : stage === "verify"
                  ? "The code expires after ten minutes and works once."
                  : "Pick a password you have not used before."}
            </p>
          </div>

          {stage === "request" && (
            <form className="auth-form" onSubmit={submitRequest}>
              <FieldShell>
                <UserIcon />
                <label className="sr-only" htmlFor="recovery-name">
                  Full name
                </label>
                <input
                  id="recovery-name"
                  name="recovery-name"
                  type="text"
                  placeholder="Full name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                />
              </FieldShell>
              <FieldShell>
                <span className="field-icon" aria-hidden="true">@</span>
                <label className="sr-only" htmlFor="recovery-email">
                  Recovery email
                </label>
                <input
                  id="recovery-email"
                  name="recovery-email"
                  type="email"
                  placeholder="Recovery email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value.toLowerCase())}
                  required
                />
              </FieldShell>
              <button className="primary-button" type="submit" disabled={busy}>
                <span>{busy ? "Sending…" : "Send code"}</span>
              </button>
            </form>
          )}

          {stage === "verify" && (
            <form className="auth-form" onSubmit={submitCode}>
              <FieldShell>
                <label className="sr-only" htmlFor="recovery-otp">
                  Six-digit code
                </label>
                <input
                  id="recovery-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))}
                  placeholder="Six-digit code"
                  required
                />
              </FieldShell>
              <button className="primary-button" type="submit" disabled={busy}>
                <span>{busy ? "Verifying…" : "Verify code"}</span>
              </button>
              <div className="recovery-actions">
                <button
                  className="forgot-button"
                  type="button"
                  disabled={busy || cooldown > 0}
                  onClick={() => { void requestCode(fullName, email); }}
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                </button>
                <button
                  className="forgot-button"
                  type="button"
                  onClick={() => {
                    setStage("request");
                    setOtp("");
                    setError("");
                    setNotice("");
                  }}
                >
                  Use a different email
                </button>
              </div>
            </form>
          )}

          {stage === "reset" && (
            <form className="auth-form" onSubmit={submitPassword}>
              <FieldShell>
                <LockIcon />
                <label className="sr-only" htmlFor="recovery-password">
                  New password
                </label>
                <input
                  id="recovery-password"
                  type="password"
                  placeholder="New password"
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </FieldShell>
              <FieldShell>
                <LockIcon />
                <label className="sr-only" htmlFor="recovery-confirm-password">
                  Confirm new password
                </label>
                <input
                  id="recovery-confirm-password"
                  type="password"
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </FieldShell>
              <button className="primary-button" type="submit" disabled={busy}>
                <span>{busy ? "Saving…" : "Reset password"}</span>
              </button>
            </form>
          )}

          {(error || notice) && (
            <p className="form-status" role={error ? "alert" : "status"}>
              {error || notice}
            </p>
          )}

          <div className="auth-divider" aria-hidden="true">
            <span />
            <b>or</b>
            <span />
          </div>

          <button className="secondary-button" type="button" onClick={() => router.replace("/")}>
            Back to sign in
          </button>
        </div>
      </section>
    </main>
  );
}
