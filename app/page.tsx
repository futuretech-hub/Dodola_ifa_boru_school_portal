"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DecorativeWaves } from "@/components/DecorativeWaves";
import { studentAuthEmail, supabase } from "@/lib/supabase";
import { describeQueryError } from "@/lib/query-errors";
import { EyeIcon, FieldShell, LockIcon, UserIcon } from "@/components/auth-fields";
import { OtpInput } from "@/components/OtpInput";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { homePathForRole, type AppRole } from "@/lib/auth/roles";

type Mode = "login" | "register" | "forgot";
type RecoveryStage = "request" | "verify" | "reset";

const MIN_PASSWORD_LENGTH = 6;




function ChevronIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="chevron-icon">
      <path d="m6.5 9 5.5 5.5L17.5 9" />
    </svg>
  );
}

function LoginIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="button-icon">
      <path d="M13.5 4.5H19v15h-5.5" />
      <path d="M3.5 12h11" />
      <path d="m10.5 8.5 3.5 3.5-3.5 3.5" />
    </svg>
  );
}

function RegisterIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="button-icon">
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20c.45-3.2 2.3-5 5.5-5s5.05 1.8 5.5 5" />
      <path d="M18 12v7M14.5 15.5h7" />
    </svg>
  );
}

function ArrowLeftIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="back-icon">
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </svg>
  );
}

function SchoolMark() {
  return (
    <div className="school-mark" aria-label="Ifa Boru school emblem">
      <div className="school-mark-fallback">IFB</div>
      <Image
        src="/images/school-logo.png"
        alt="Ifa Boru Boarding School emblem"
        fill
        sizes="(max-width: 880px) 112px, 182px"
      />
    </div>
  );
}


type SelectFieldProps = {
  label: string;
  name: string;
  options: string[];
};

function SelectField({ label, name, options }: SelectFieldProps) {
  const [selected, setSelected] = useState("");
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (fieldRef.current && !fieldRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  return (
    <div className="select-field" ref={fieldRef}>
      <input type="hidden" name={name} value={selected} required />
      <button
        className={`select-trigger${open ? " is-open" : ""}${selected ? " has-value" : ""}`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selected || label}</span>
        <ChevronIcon />
      </button>

      {open && (
        <div className="select-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              className={`select-option${selected === option ? " is-selected" : ""}`}
              key={option}
              type="button"
              role="option"
              aria-selected={selected === option}
              onClick={() => {
                setSelected(option);
                setOpen(false);
              }}
            >
              <span>{option}</span>
              {selected === option && <span className="option-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const router = useRouter();
  // /reset-password redirects here with ?recovery=start so an old bookmark opens
  // the recovery view. Read once during render to keep server and client markup
  // identical, and no effect needs to set state after mount.
  // /reset-password redirects here with ?recovery=start so an old bookmark opens
  // the recovery view. useSyncExternalStore reports false on the server and true
  // after hydration, which keeps the markup identical instead of mismatching.
  const recoveryDeepLink = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("recovery") === "start",
    () => false,
  );
  // Null means "the visitor has not picked a view yet", so a deep link can open
  // recovery without fighting an explicit click.
  const [chosenMode, setChosenMode] = useState<Mode | null>(null);
  const mode: Mode = chosenMode ?? (recoveryDeepLink ? "forgot" : "login");
  const setMode = setChosenMode;
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<RecoveryStage>("request");
  const [recoveryName, setRecoveryName] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState("");
  const [recoveryCooldown, setRecoveryCooldown] = useState(0);
  const [isRecovering, setIsRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [registrationTurnstileToken, setRegistrationTurnstileToken] = useState("");
  const [recoveryTurnstileToken, setRecoveryTurnstileToken] = useState("");
  // Bumped whenever a token has been spent server-side (a Turnstile token is single
  // use), which clears the box so the visitor ticks it again.
  const [registrationVerifyRound, setRegistrationVerifyRound] = useState(0);
  const [recoveryVerifyRound, setRecoveryVerifyRound] = useState(0);
  const setRegistrationToken = useCallback((token: string) => setRegistrationTurnstileToken(token), []);
  const setRecoveryToken = useCallback((token: string) => setRecoveryTurnstileToken(token), []);

  useEffect(() => {
    if (recoveryCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRecoveryCooldown((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recoveryCooldown]);

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setSubmitted(false);
    setStatusMessage("");
    setErrorMessage("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    if (nextMode !== "forgot") {
      setRecoveryStage("request");
      setRecoveryOtp("");
      setRecoveryPassword("");
      setRecoveryConfirmPassword("");
      setRecoveryError("");
      setRecoveryNotice("");
    }
  };

  const startRecovery = () => {
    const typed = (document.getElementById("full-name") as HTMLInputElement | null)?.value ?? "";
    switchMode("forgot");
    setRecoveryName(typed.trim());
  };

  const requestRecoveryCode = async (name: string, address: string, turnstileToken = recoveryTurnstileToken) => {
    setRecoveryError("");
    setRecoveryNotice("");
    if (name.trim().length < 3) {
      setRecoveryError("Enter the full name used during registration.");
      return;
    }
    if (!address || !address.includes("@")) {
      setRecoveryError("Enter the recovery email saved on the account.");
      return;
    }
    if (!turnstileToken) {
      setRecoveryError("Complete the human verification and try again.");
      return;
    }
    setIsRecovering(true);
    const response = await fetch("/api/auth/recovery/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: name.trim(), email: address.trim().toLowerCase(), turnstileToken }),
    });
    const result = await response.json().catch(() => ({}));
    setIsRecovering(false);
    // Single-use token: force a fresh tick before another send.
    setRecoveryVerifyRound((round) => round + 1);
    if (!response.ok) {
      setRecoveryError(result.error ?? "The reset code could not be sent. Try again in a minute.");
      if (response.status === 429) setRecoveryCooldown(60);
      return;
    }
    setRecoveryName(name.trim());
    setRecoveryEmail(address.trim().toLowerCase());
    setRecoveryStage("verify");
    setRecoveryCooldown(60);
    setRecoveryOtp("");
    setRecoveryNotice("A six-digit code was sent. Check your email and enter it below.");
  };

  const submitRecoveryRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestRecoveryCode(recoveryName, recoveryEmail);
  };

  const submitRecoveryCode = async (code: string) => {
    setRecoveryError("");
    setRecoveryNotice("");
    if (!/^\d{6}$/.test(code)) {
      setRecoveryError("Enter the six-digit code from your email.");
      return;
    }
    setIsRecovering(true);
    const response = await fetch("/api/auth/recovery/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: recoveryName, email: recoveryEmail, code }),
    });
    const result = await response.json().catch(() => ({}));
    setIsRecovering(false);
    if (!response.ok) {
      setRecoveryError(result.error ?? "That code is invalid or expired. Request a new code and try again.");
      return;
    }
    setRecoveryStage("reset");
    setRecoveryNotice("Code verified. Choose a new password.");
  };

  const submitRecoveryPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRecoveryError("");
    setRecoveryNotice("");
    if (recoveryPassword.length < 8) {
      setRecoveryError("Use a password with at least 8 characters.");
      return;
    }
    if (!/[a-z]/i.test(recoveryPassword) || !/\d/.test(recoveryPassword)) {
      setRecoveryError("Use at least one letter and one number in your password.");
      return;
    }
    if (recoveryPassword !== recoveryConfirmPassword) {
      setRecoveryError("Passwords do not match.");
      return;
    }
    setIsRecovering(true);
    const response = await fetch("/api/auth/recovery/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: recoveryPassword }),
    });
    const result = await response.json().catch(() => ({}));
    setIsRecovering(false);
    if (!response.ok) {
      setRecoveryError(result.error ?? "The password could not be saved. Request a new code and try again.");
      if (response.status === 401) setRecoveryStage("request");
      return;
    }
    switchMode("login");
    setRecoveryName("");
    setRecoveryEmail("");
    setStatusMessage("Password reset successfully. Sign in with your full name and the new password.");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setStatusMessage("");
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const fullName = String(formData.get("full-name") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const password = String(formData.get("password") ?? "");

    if (!fullName || fullName.length < 3) { setErrorMessage("Enter your full name (at least 3 characters)."); setIsSubmitting(false); return; }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(`Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`);
      setIsSubmitting(false);
      return;
    }

    if (isLogin) {
      const { data: signInData, error } = await supabase.auth.signInWithPassword({
        email: studentAuthEmail(fullName),
        password,
      });

      if (error) {
        const message = error.message.toLowerCase();
        setErrorMessage(
          message.includes("invalid login credentials")
            ? "Use the exact full name and password used during registration. Homeroom approval changes account status, not the login format. If you reset your password, sign in with the new one."
            : error.message,
        );
      } else {
        const { data: roleProfile, error: profileError } = await supabase.from("profiles").select("role").eq("id", signInData.user.id).maybeSingle();
        if (profileError) {
          setErrorMessage("Your account was authenticated, but we could not load your portal role. Please try again.");
          setIsSubmitting(false);
          return;
        }
        const role = roleProfile?.role;
        router.replace(homePathForRole(role as AppRole));
      }

      setIsSubmitting(false);
      return;
    }

    const gender = String(formData.get("gender") ?? "");
    const gradeLabel = String(formData.get("grade") ?? "");
    const sectionLabel = String(formData.get("section") ?? "");
    const grade = Number(gradeLabel.replace("Grade ", ""));
    const section = sectionLabel.replace("Section ", "");
    const confirmPassword = String(formData.get("confirm-password") ?? "");

    if (!gender || !grade || !section) { setErrorMessage("Choose a gender, grade, and section to continue."); setIsSubmitting(false); return; }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      setIsSubmitting(false);
      return;
    }

    if (email && !email.includes("@")) { setErrorMessage("Enter a valid email address, or leave it empty and add it later in your profile."); setIsSubmitting(false); return; }

    if (!registrationTurnstileToken) {
      setErrorMessage("Complete the human verification and try again.");
      setIsSubmitting(false);
      return;
    }
    const turnstileResponse = await fetch("/api/auth/turnstile/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: registrationTurnstileToken, action: "register" }),
    });
    // The token is spent either way, so require a fresh tick for the next attempt.
    setRegistrationVerifyRound((round) => round + 1);
    if (!turnstileResponse.ok) {
      const turnstileResult = await turnstileResponse.json().catch(() => ({}));
      setErrorMessage(turnstileResult.error ?? "Human verification failed. Please complete the checkbox again.");
      setIsSubmitting(false);
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: studentAuthEmail(fullName),
      password,
      options: { data: { full_name: fullName } },
    });

    if (signUpError || !data.user) {
      setErrorMessage(signUpError?.message ?? "We could not create your account.");
      setIsSubmitting(false);
      return;
    }

    if (!data.session) {
      setErrorMessage("Supabase email confirmation is enabled. Disable it for this test project, then register again.");
      setIsSubmitting(false);
      return;
    }

    const { error: profileError } = await supabase.from("student_profiles").upsert({
      id: data.user.id,
      gender,
      email: email || null,
    });

    const { error: applicationError } = await supabase.from("student_applications").upsert({
      user_id: data.user.id,
      full_name: fullName,
      gender,
      grade,
      section,
    }, { onConflict: "user_id" });

    if (profileError || applicationError) {
      setErrorMessage(describeQueryError(profileError ?? applicationError, "Your account was created, but the application could not be saved."));
      setIsSubmitting(false);
      return;
    }

    setSubmitted(true);
    setStatusMessage("Your registration request has been submitted for homeroom teacher approval.");
    setIsSubmitting(false);
  };

  const isLogin = mode === "login";
  const isForgot = mode === "forgot";
  const recoveryHeading =
    recoveryStage === "request"
      ? "Recover your password"
      : recoveryStage === "verify"
        ? "Enter your email code"
        : "Choose a new password";
  const recoveryIntro =
    recoveryStage === "request"
      ? "Confirm your full name and recovery email. We send a six-digit code to that address."
      : recoveryStage === "verify"
        ? "The code expires after ten minutes and works once."
        : "Pick a password you have not used before.";

  return (
    <main className="portal-landing">
      <section className="auth-stage" aria-label="Dodola Ifa Boru School Portal">
        <div className="hero-visual">
          <div className="hero-photo" role="img" aria-label="Dodola Ifa Boru school campus" />
          <div className="hero-sky-wash" />
          <div className="hero-copy">
            <SchoolMark />
            <h1>Dodola Ifa Boru</h1>
            <p className="hero-school-name">Special Boarding School</p>
          </div>
          <DecorativeWaves className="hero-waves" />
        </div>

        <div className="auth-panel">
          <div className="auth-heading">
            <p className="panel-kicker">{isForgot ? "Password recovery" : "School portal"}</p>
            <h2>{isForgot ? recoveryHeading : isLogin ? "Welcome back" : "Create your account"}</h2>
            <p>
              {isForgot
                ? recoveryIntro
                : isLogin
                  ? "Log in with your full name and password to continue."
                  : "Register with your full name and add a recovery email now or later."}
            </p>
          </div>

          {!isForgot && (
          <form className="auth-form" onSubmit={handleSubmit}>
            {mode === "register" && (
              <div className="form-row">
                <FieldShell>
                  <UserIcon />
                  <label className="sr-only" htmlFor="full-name">
                    Full Name
                  </label>
                  <input
                    id="full-name"
                    name="full-name"
                    type="text"
                    placeholder="Full Name"
                    autoComplete="name"
                    required
                  />
                </FieldShell>
                <SelectField label="Gender" name="gender" options={["Male", "Female"]} />
              </div>
            )}

            {mode === "register" && (
              <div className="form-row">
                <SelectField label="Grade" name="grade" options={["Grade 9", "Grade 10", "Grade 11", "Grade 12"]} />
                <SelectField
                  label="Section"
                  name="section"
                  options={["Section A", "Section B", "Section C", "Section D", "Section E", "Section F"]}
                />
              </div>
            )}

            {mode === "register" && (
              <FieldShell>
                <span className="field-icon" aria-hidden="true">@</span>
                <label className="sr-only" htmlFor="email">Email address</label>
                <input id="email" name="email" type="email" placeholder="Email address (optional)" autoComplete="email" />
              </FieldShell>
            )}

            {isLogin && (
              <>
                <label className="sr-only" htmlFor="full-name">
                  Full name
                </label>
                <FieldShell>
                  <UserIcon />
                  <input
                    id="full-name"
                    name="full-name"
                    type="text"
                    placeholder="Full name"
                    autoComplete="name"
                    required
                  />
                </FieldShell>
              </>
            )}

            <FieldShell>
              <LockIcon />
              <input
                id="password"
                name="password"
                className="password-input"
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                autoComplete={isLogin ? "current-password" : "new-password"}
                required
              />
              <button
                className="visibility-button"
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((current) => !current)}
              >
                <EyeIcon hidden={showPassword} />
              </button>
            </FieldShell>

            {mode === "register" && (
              <FieldShell>
                <LockIcon />
                <input
                  id="confirm-password"
                  name="confirm-password"
                  className="password-input"
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="Confirm Password"
                  autoComplete="new-password"
                  required
                />
                <button
                  className="visibility-button"
                  type="button"
                  aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                  onClick={() => setShowConfirmPassword((current) => !current)}
                >
                  <EyeIcon hidden={showConfirmPassword} />
                </button>
              </FieldShell>
            )}

            {mode === "register" && (
              <TurnstileWidget
                action="register"
                onTokenChange={setRegistrationToken}
                resetSignal={registrationVerifyRound}
              />
            )}

            {isLogin && (
              <button className="forgot-button" type="button" onClick={startRecovery}>
                Forgot password?
              </button>
            )}

            {isLogin && (
              <p className="staff-entry">
                Teacher? <Link href="/teacher_registration">Register here</Link> — an academic leader approves it.
              </p>
            )}

            <button className="primary-button" type="submit" disabled={isSubmitting || (!isLogin && !registrationTurnstileToken)}>
              {isLogin ? <LoginIcon /> : <RegisterIcon />}
              <span>{isLogin ? "Log In" : "Register"}</span>
            </button>

            {(submitted || errorMessage || statusMessage) && (
              <p className="form-status" role={errorMessage ? "alert" : "status"}>
                {errorMessage || statusMessage}
              </p>
            )}
          </form>
          )}

          {isForgot && (
            <>
              {recoveryStage === "request" && (
                <form className="auth-form" onSubmit={submitRecoveryRequest}>
                  <FieldShell>
                    <UserIcon />
                    <label className="sr-only" htmlFor="recovery-name">Full name</label>
                    <input
                      id="recovery-name"
                      type="text"
                      placeholder="Full name"
                      autoComplete="name"
                      value={recoveryName}
                      onChange={(event) => setRecoveryName(event.target.value)}
                      required
                    />
                  </FieldShell>
                  <FieldShell>
                    <span className="field-icon" aria-hidden="true">@</span>
                    <label className="sr-only" htmlFor="recovery-email">Recovery email</label>
                    <input
                      id="recovery-email"
                      type="email"
                      placeholder="Recovery email"
                      autoComplete="email"
                      value={recoveryEmail}
                      onChange={(event) => setRecoveryEmail(event.target.value.toLowerCase())}
                      required
                    />
                  </FieldShell>
                  <TurnstileWidget
                    action="password-recovery"
                    onTokenChange={setRecoveryToken}
                    resetSignal={recoveryVerifyRound}
                  />
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={isRecovering || !recoveryTurnstileToken}
                  >
                    <span>{isRecovering ? "Sending…" : "Send code"}</span>
                  </button>
                </form>
              )}

              {recoveryStage === "verify" && (
                <form
                  className="auth-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitRecoveryCode(recoveryOtp);
                  }}
                >
                  <OtpInput
                    value={recoveryOtp}
                    onChange={setRecoveryOtp}
                    onComplete={(code) => { if (!isRecovering) void submitRecoveryCode(code); }}
                    disabled={isRecovering}
                    autoFocus
                  />
                  <button className="primary-button" type="submit" disabled={isRecovering}>
                    <span>{isRecovering ? "Verifying…" : "Verify code"}</span>
                  </button>
                  <div className="recovery-actions">
                    <button
                      className="forgot-button"
                      type="button"
                      disabled={isRecovering || recoveryCooldown > 0}
                      onClick={() => {
                        setRecoveryStage("request");
                        setRecoveryOtp("");
                        setRecoveryError("");
                        setRecoveryNotice("");
                      }}
                    >
                      {recoveryCooldown > 0 ? `Resend code in ${recoveryCooldown}s` : "Resend code"}
                    </button>
                    <button
                      className="forgot-button"
                      type="button"
                      onClick={() => {
                        setRecoveryStage("request");
                        setRecoveryOtp("");
                        setRecoveryError("");
                        setRecoveryNotice("");
                      }}
                    >
                      Use a different email
                    </button>
                  </div>
                </form>
              )}

              {recoveryStage === "reset" && (
                <form className="auth-form" onSubmit={submitRecoveryPassword}>
                  <FieldShell>
                    <LockIcon />
                    <label className="sr-only" htmlFor="recovery-password">New password</label>
                    <input
                      id="recovery-password"
                      type="password"
                      placeholder="New password"
                      autoComplete="new-password"
                      minLength={8}
                      value={recoveryPassword}
                      onChange={(event) => setRecoveryPassword(event.target.value)}
                      required
                    />
                  </FieldShell>
                  <FieldShell>
                    <LockIcon />
                    <label className="sr-only" htmlFor="recovery-confirm-password">Confirm new password</label>
                    <input
                      id="recovery-confirm-password"
                      type="password"
                      placeholder="Confirm new password"
                      autoComplete="new-password"
                      minLength={8}
                      value={recoveryConfirmPassword}
                      onChange={(event) => setRecoveryConfirmPassword(event.target.value)}
                      required
                    />
                  </FieldShell>
                  <button className="primary-button" type="submit" disabled={isRecovering}>
                    <span>{isRecovering ? "Saving…" : "Reset password"}</span>
                  </button>
                </form>
              )}

              {(recoveryError || recoveryNotice) && (
                <p className="form-status" role={recoveryError ? "alert" : "status"}>
                  {recoveryError || recoveryNotice}
                </p>
              )}
            </>
          )}

          {!isForgot && (
          <div className="auth-divider" aria-hidden="true">
            <span />
            <b>or</b>
            <span />
          </div>
          )}

          {isLogin ? (
            <button className="secondary-button" type="button" onClick={() => switchMode("register")}>
              Register
            </button>
          ) : (
            <button className="secondary-button" type="button" onClick={() => switchMode("login")}>
              <ArrowLeftIcon />
              Back to Login
            </button>
          )}

        </div>
      </section>
    </main>
  );
}
