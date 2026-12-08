"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const MIN_PASSWORD_LENGTH = 6;

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("Checking your recovery session…");
  const [error, setError] = useState("");

  useEffect(() => {
    const checkSession = async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        setReady(true);
        setMessage("");
      } else {
        setError("This recovery link is missing or has expired. Request a new six-digit code from the portal.");
        setMessage("");
      }
    };
    void checkSession();
  }, []);

  const savePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password.length < MIN_PASSWORD_LENGTH) { setError(`Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
    if (password !== confirmPassword) { setError("Passwords do not match."); return; }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) { setError(updateError.message); return; }
    await supabase.auth.signOut();
    setMessage("Password updated successfully. Returning to sign in…");
    window.setTimeout(() => router.replace("/"), 1200);
  };

  return (
    <main className="profile-shell">
      <section className="profile-card">
        <p className="dashboard-eyebrow">Dodola Ifa Boru School Portal</p>
        <h1>Reset your password</h1>
        {message && <p className="profile-intro">{message}</p>}
        {ready && (
          <form className="profile-form" onSubmit={savePassword}>
            <label>New password<input type="password" minLength={MIN_PASSWORD_LENGTH} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            <label>Confirm new password<input type="password" minLength={MIN_PASSWORD_LENGTH} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
            <button className="dashboard-button" type="submit">Save new password</button>
          </form>
        )}
        {error && <p className="profile-status" role="alert">{error}</p>}
        <button className="dashboard-back-link" type="button" onClick={() => router.replace("/")}>Return to sign in</button>
      </section>
    </main>
  );
}
