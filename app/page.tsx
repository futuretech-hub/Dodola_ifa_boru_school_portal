"use client";

import Image from "next/image";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DecorativeWaves } from "@/components/DecorativeWaves";
import { studentAuthEmail, supabase } from "@/lib/supabase";
import { describeQueryError } from "@/lib/query-errors";
import { EyeIcon, FieldShell, LockIcon, UserIcon } from "@/components/auth-fields";

type Mode = "login" | "register";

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
  const [mode, setMode] = useState<Mode>("login");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // The recovery page redirects here with ?reset=success. The flag is read during
  // render (not from an effect) so the message is part of the first paint, and the
  // query string is cleared once so a refresh does not show it again.
  const [resetJustCompleted] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("reset") === "success",
  );

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setSubmitted(false);
    setStatusMessage("");
    setErrorMessage("");
    setShowPassword(false);
    setShowConfirmPassword(false);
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
        router.replace(role === "teacher" ? "/teacher/dashboard" : ["academic_leader", "school_director", "super_admin"].includes(role ?? "") ? "/admin" : "/student/dashboard");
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
            <p className="panel-kicker">School portal</p>
            <h2>{isLogin ? "Welcome back" : "Create your account"}</h2>
            <p>
              {isLogin
                ? "Log in with your full name and password to continue."
                : "Register with your full name and add a recovery email now or later."}
            </p>
          </div>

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

            {isLogin && (
              <button className="forgot-button" type="button" onClick={() => router.push("/forgot-password")}>
                Forgot password?
              </button>
            )}

            <button className="primary-button" type="submit" disabled={isSubmitting}>
              {isLogin ? <LoginIcon /> : <RegisterIcon />}
              <span>{isLogin ? "Log In" : "Register"}</span>
            </button>

            {(submitted || errorMessage || statusMessage || (isLogin && resetJustCompleted)) && (
              <p className="form-status" role={errorMessage ? "alert" : "status"}>
                {errorMessage
                  || statusMessage
                  || (isLogin
                    ? "Password reset successfully. Sign in with your full name and the new password."
                    : "")}
              </p>
            )}
          </form>

          <div className="auth-divider" aria-hidden="true">
            <span />
            <b>or</b>
            <span />
          </div>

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
