"use client";

import { FormEvent, KeyboardEvent, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DecorativeWaves } from "@/components/DecorativeWaves";
import { SchoolMark } from "@/components/SchoolMark";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { supabase } from "@/lib/supabase";
import { authEmailForName } from "@/lib/auth/roles";
import { describeQueryError } from "@/lib/query-errors";
import { EyeIcon, FieldShell, LockIcon, MailIcon, UserIcon } from "@/components/auth-fields";

const MIN_PASSWORD_LENGTH = 8;
const MAX_SUBJECTS = 12;
const MAX_SUBJECT_LENGTH = 60;

/** Same rules the student form uses, so both forms behave alike. */
function passwordProblem(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (!/[a-z]/i.test(password)) return "Add at least one letter.";
  if (!/\d/.test(password)) return "Add at least one number.";
  return "";
}

/** Tidy one subject: collapse spaces, trim, refuse markup-ish length. */
function cleanSubject(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_SUBJECT_LENGTH);
}

export default function TeacherRegistrationClient() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [verifyRound, setVerifyRound] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Subjects are chips, not a text field: type one, press space or Enter, and it
  // becomes a small tag with an × on its right. The whole list lives in a
  // container so a teacher can see everything they added at once.
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subjectDraft, setSubjectDraft] = useState("");
  const [subjectNotice, setSubjectNotice] = useState("");
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const addSubject = (raw: string) => {
    const candidate = cleanSubject(raw);
    if (!candidate) return;
    if (subjects.some((subject) => subject.toLowerCase() === candidate.toLowerCase())) {
      setSubjectNotice(`"${candidate}" is already in your list.`);
      setSubjectDraft("");
      return;
    }
    if (subjects.length >= MAX_SUBJECTS) {
      setSubjectNotice(`You can list up to ${MAX_SUBJECTS} subjects.`);
      return;
    }
    setSubjects((current) => [...current, candidate]);
    setSubjectDraft("");
    setSubjectNotice("");
  };

  const removeSubject = (subject: string) => {
    setSubjects((current) => current.filter((item) => item !== subject));
    setSubjectNotice("");
  };

  const onSubjectKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Space commits a subject, which is what the teacher expects while typing a list.
    if (event.key === " " || event.key === "Enter" || event.key === "," || event.key === "Tab") {
      if (!subjectDraft.trim()) {
        if (event.key === "Tab") return;
        event.preventDefault();
        return;
      }
      event.preventDefault();
      addSubject(subjectDraft);
      return;
    }
    if (event.key === "Backspace" && !subjectDraft && subjects.length) {
      removeSubject(subjects[subjects.length - 1]);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubjectNotice("");

    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("full-name") ?? "").trim().replace(/\s+/g, " ");
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const phone = String(form.get("phone") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirm-password") ?? "");

    // A subject still sitting in the input is added, not silently dropped.
    const pendingSubject = cleanSubject(subjectDraft);
    const finalSubjects = pendingSubject
      ? [...subjects, ...(subjects.some((item) => item.toLowerCase() === pendingSubject.toLowerCase()) ? [] : [pendingSubject])]
      : subjects;

    const stop = (message: string) => {
      setError(message);
      setSubmitting(false);
    };

    if (fullName.length < 3) return stop("Enter your full name as it appears on your documents.");
    if (!/^[a-z0-9 .'-]+$/i.test(fullName)) return stop("Use letters, spaces, apostrophes, dots and hyphens in your name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return stop("Enter a real email address. Your approval and password recovery go there.");
    if (phone && !/^[+\d][\d\s-]{6,}$/.test(phone)) return stop("Enter a valid phone number, or leave it empty.");
    if (!finalSubjects.length) return stop("Add at least one subject you can teach.");
    const passwordIssue = passwordProblem(password);
    if (passwordIssue) return stop(passwordIssue);
    if (password !== confirmPassword) return stop("Passwords do not match.");
    if (!turnstileToken) return stop("Human verification is still running. Wait a moment and try again.");

    setSubmitting(true);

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
        message.toLowerCase().includes("already") || message.toLowerCase().includes("registered")
          ? "An account with that full name already exists. Sign in instead, or ask an academic leader to approve you."
          : message || "Your application could not be saved.",
      );
    }

    if (!data.session) {
      return stop("Email confirmation is enabled for this project. Disable it, then register again.");
    }

    // One call does the rest. The database promotes the profile to a pending
    // teacher, stores the application and audits it, so the browser never needs
    // write access to public.profiles.
    const { error: registerError } = await supabase.rpc("register_teacher", {
      p_full_name: fullName,
      p_recovery_email: email,
      p_subjects: finalSubjects,
      p_phone: phone || null,
    });

    if (registerError) {
      await supabase.auth.signOut();
      const message = registerError.message ?? "";
      return stop(
        message.includes("already has a teacher application")
          ? "That full name is already registered. Sign in with it, or ask an academic leader to approve you."
          : message.includes("already in use")
            ? "That full name is already taken. Sign in instead, or use the name on your documents exactly."
            : describeQueryError(registerError, "Your account was created but the application was not saved. Sign in and contact an academic leader."),
      );
    }

    setSubmitting(false);
    setDone(true);
  };

  const goToLogin = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  if (done) {
    return (
      <main className="portal-landing teacher-registration-page">
        <section className="auth-stage" aria-label="Teacher registration received">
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
              <p className="panel-kicker">Teacher registration</p>
              <h2>Application submitted</h2>
              <p>
                An academic leader will review it. You will be able to sign in with your full name and password once it is
                approved.
              </p>
            </div>
            <div className="teacher-next-steps">
              <p><strong>What happens next</strong></p>
              <ol>
                <li>An academic leader checks your subjects.</li>
                <li>They approve you and give you your classes.</li>
                <li>You sign in here and get your teacher workspace.</li>
              </ol>
            </div>
            <button className="primary-button" type="button" onClick={() => void goToLogin()}>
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
            <p className="panel-kicker">Teacher registration</p>
            <h2>Create your teacher account</h2>
            <p>Your full name is your sign-in name afterwards, so type it exactly.</p>
          </div>

          {error && <p className="form-feedback is-error" role="alert">{error}</p>}

          <form className="auth-form" onSubmit={submit} noValidate>
            <FieldShell>
              <UserIcon />
              <label className="sr-only" htmlFor="full-name">Full name</label>
              <input
                id="full-name"
                name="full-name"
                type="text"
                placeholder="Full name"
                autoComplete="name"
                required
              />
            </FieldShell>

            <FieldShell>
              <MailIcon />
              <label className="sr-only" htmlFor="email">Email address</label>
              <input
                id="email"
                name="email"
                type="email"
                placeholder="Email address"
                autoComplete="email"
                required
              />
            </FieldShell>

            <div className="subject-field">
              <span className="subject-field-label">Teaching subjects</span>
              <div
                className={`subject-box${subjects.length ? " has-subjects" : ""}`}
                onClick={() => subjectInputRef.current?.focus()}
                role="group"
                aria-label="Teaching subjects"
              >
                {subjects.map((subject) => (
                  <span className="subject-chip" key={subject}>
                    {subject}
                    <button
                      type="button"
                      className="subject-chip-remove"
                      aria-label={`Remove ${subject}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        removeSubject(subject);
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  ref={subjectInputRef}
                  id="subjects"
                  className="subject-input"
                  type="text"
                  placeholder={subjects.length ? "Add another subject…" : "Type a subject, press space"}
                  value={subjectDraft}
                  maxLength={MAX_SUBJECT_LENGTH}
                  autoComplete="off"
                  onChange={(event) => setSubjectDraft(event.target.value)}
                  onKeyDown={onSubjectKeyDown}
                  onBlur={() => { if (subjectDraft.trim()) addSubject(subjectDraft); }}
                  aria-describedby="subject-help"
                />
              </div>
              <small id="subject-help" className="subject-help">
                Add one subject at a time. Press space or Enter to add it, and × to take it out.
              </small>
              {subjectNotice && <small className="subject-notice" role="status">{subjectNotice}</small>}
            </div>

            <FieldShell>
              <span className="field-icon" aria-hidden="true">☎</span>
              <label className="sr-only" htmlFor="phone">Phone (optional)</label>
              <input id="phone" name="phone" type="tel" placeholder="Phone (optional)" autoComplete="tel" />
            </FieldShell>

            <FieldShell>
              <LockIcon />
              <label className="sr-only" htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                className="password-input"
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
              />
              <button
                className="visibility-button"
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((value) => !value)}
              >
                <EyeIcon hidden={showPassword} />
              </button>
            </FieldShell>

            <FieldShell>
              <LockIcon />
              <label className="sr-only" htmlFor="confirm-password">Confirm password</label>
              <input
                id="confirm-password"
                name="confirm-password"
                className="password-input"
                type={showConfirmPassword ? "text" : "password"}
                placeholder="Confirm password"
                autoComplete="new-password"
                required
              />
              <button
                className="visibility-button"
                type="button"
                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                onClick={() => setShowConfirmPassword((value) => !value)}
              >
                <EyeIcon hidden={showConfirmPassword} />
              </button>
            </FieldShell>

            <p className="teacher-password-hint">
              At least {MIN_PASSWORD_LENGTH} characters, with a letter and a number.
            </p>

            <TurnstileWidget action="teacher-registration" onTokenChange={setTurnstileToken} resetSignal={verifyRound} />

            <button className="primary-button" type="submit" disabled={submitting || !turnstileToken}>
              <span>{submitting ? "Submitting…" : "Submit application"}</span>
            </button>
          </form>

          <p className="staff-entry teacher-login-entry">
            <Link href="/">Log in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
