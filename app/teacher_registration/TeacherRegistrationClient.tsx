"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { authEmailForName } from "@/lib/auth/roles";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { describeQueryError } from "@/lib/query-errors";

const MIN_PASSWORD_LENGTH = 8;

/** Same rules the student form uses, so both forms behave alike. */
function passwordProblem(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (!/[a-z]/i.test(password)) return "Add at least one letter.";
  if (!/\d/.test(password)) return "Add at least one number.";
  return "";
}

export default function TeacherRegistrationClient() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [verifyRound, setVerifyRound] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("full-name") ?? "").trim().replace(/\s+/g, " ");
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const phone = String(form.get("phone") ?? "").trim();
    const qualification = String(form.get("qualification") ?? "").trim();
    const subjectInterest = String(form.get("subject") ?? "").trim();
    const experience = String(form.get("experience") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirm-password") ?? "");

    const stop = (message: string) => {
      setError(message);
      setSubmitting(false);
    };

    if (fullName.length < 3) return stop("Enter your full name as it appears on your documents.");
    if (!/^[a-z0-9 .'-]+$/i.test(fullName)) return stop("Use letters, spaces, apostrophes, dots and hyphens in your name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return stop("Enter a real email address. Your approval and password recovery go there.");
    if (phone && !/^[+\d][\d\s-]{6,}$/.test(phone)) return stop("Enter a valid phone number, or leave it empty.");
    if (qualification.length < 2) return stop("Tell us your qualification, for example BEd Mathematics.");
    if (subjectInterest.length < 2) return stop("Tell us the subject you can teach.");
    const passwordIssue = passwordProblem(password);
    if (passwordIssue) return stop(passwordIssue);
    if (password !== confirmPassword) return stop("Passwords do not match.");
    if (!turnstileToken) return stop("Human verification is still running. Wait a moment and try again.");

    const verify = await fetch("/api/auth/turnstile/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: turnstileToken, action: "teacher-registration" }),
    });
    setVerifyRound((round) => round + 1);
    if (!verify.ok) {
      const result = await verify.json().catch(() => ({}));
      return stop(result.error ?? "Human verification failed. Reload the page and try again.");
    }

    // Login is by full name, so the Auth address is derived from it, exactly as
    // for students. The real email is kept on the application for approval and
    // password recovery.
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: authEmailForName(fullName),
      password,
      options: { data: { full_name: fullName } },
    });

    if (signUpError || !data.user) {
      const message = signUpError?.message ?? "";
      return stop(
        message.toLowerCase().includes("already")
          ? "An account with that full name already exists. Sign in instead, or ask an academic leader to approve you."
          : message || "Your application could not be saved.",
      );
    }

    if (!data.session) {
      return stop("Email confirmation is enabled for this project. Disable it, then register again.");
    }

    // The signup trigger creates a pending student profile. Move it to teacher;
    // the application row below is what an academic leader reviews.
    const { error: profileError } = await supabase
      .from("profiles")
      .update({ role: "teacher", account_status: "pending", full_name: fullName })
      .eq("id", data.user.id);

    const { error: applicationError } = await supabase.from("teacher_applications").insert({
      user_id: data.user.id,
      full_name: fullName,
      recovery_email: email,
      phone: phone || null,
      qualification,
      subject_interest: subjectInterest,
      experience_note: experience || null,
    });

    if (profileError || applicationError) {
      return stop(
        describeQueryError(
          profileError ?? applicationError,
          "Your account was created but the application was not saved. Sign in and contact an academic leader.",
        ),
      );
    }

    setSubmitting(false);
    setDone(true);
  };

  if (done) {
    return (
      <main className="portal-landing teacher-registration-page">
        <section className="auth-stage" aria-label="Teacher registration received">
          <div className="auth-panel">
            <div className="auth-heading">
              <p className="panel-kicker">Teacher registration</p>
              <h2>Application submitted</h2>
              <p>
                An academic leader will review it. You will be able to sign in with your full name and password once it is approved.
              </p>
            </div>
            <div className="teacher-next-steps">
              <p><strong>What happens next</strong></p>
              <ol>
                <li>An academic leader checks your qualification and subject.</li>
                <li>They approve you and give you your subjects and classes.</li>
                <li>You sign in here and get your teacher workspace.</li>
              </ol>
            </div>
            <button className="primary-button" type="button" onClick={async () => { await supabase.auth.signOut(); router.replace("/"); }}>
              <span>Back to sign in</span>
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="portal-landing teacher-registration-page">
      <section className="auth-stage" aria-label="Teacher registration">
        <div className="hero-visual teacher-registration-hero">
          <div className="hero-copy">
            <p className="panel-kicker">Dodola Ifa Boru</p>
            <h1>Teacher registration</h1>
            <p className="hero-school-name">Special Boarding School</p>
            <p className="teacher-hero-note">
              Register once. An academic leader reviews your application and gives you your classes.
            </p>
          </div>
        </div>

        <div className="auth-panel auth-panel-wide">
          <div className="auth-heading">
            <p className="panel-kicker">Staff application</p>
            <h2>Create your teacher account</h2>
            <p>Your full name is your sign-in name afterwards, so type it exactly.</p>
          </div>

          {error && <p className="form-feedback is-error" role="alert">{error}</p>}

          <form className="auth-form teacher-form" onSubmit={submit} noValidate>
            <label className="teacher-field">
              <span>Full name</span>
              <input name="full-name" type="text" autoComplete="name" placeholder="e.g. Abebe Bekele" required />
            </label>

            <label className="teacher-field">
              <span>Email address</span>
              <input name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
              <small>Used for approval and password recovery. It never replaces your full-name sign-in.</small>
            </label>

            <label className="teacher-field">
              <span>Phone (optional)</span>
              <input name="phone" type="tel" autoComplete="tel" placeholder="+251 ..." />
            </label>

            <label className="teacher-field">
              <span>Qualification</span>
              <input name="qualification" type="text" placeholder="e.g. BEd Mathematics" required />
            </label>

            <label className="teacher-field">
              <span>Subject you can teach</span>
              <input name="subject" type="text" placeholder="e.g. Mathematics" required />
            </label>

            <label className="teacher-field">
              <span>Experience or note (optional)</span>
              <textarea name="experience" rows={3} placeholder="Where you have taught, and for how long." />
            </label>

            <label className="teacher-field">
              <span>Password</span>
              <div className="teacher-password-row">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                />
                <button type="button" className="teacher-show-password" onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <small>At least {MIN_PASSWORD_LENGTH} characters, with a letter and a number.</small>
            </label>

            <label className="teacher-field">
              <span>Confirm password</span>
              <input name="confirm-password" type="password" autoComplete="new-password" required />
            </label>

            <TurnstileWidget action="teacher-registration" onTokenChange={setTurnstileToken} resetSignal={verifyRound} />

            <button className="primary-button" type="submit" disabled={submitting || !turnstileToken}>
              <span>{submitting ? "Submitting…" : "Submit application"}</span>
            </button>
          </form>

          <p className="teacher-back-link">
            Already registered? <Link href="/">Sign in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
