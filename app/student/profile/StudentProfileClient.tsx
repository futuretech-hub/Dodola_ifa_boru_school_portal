"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";

export default function StudentProfilePage() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [phone, setPhone] = useState("");
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    async function loadProfile() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        router.replace("/");
        return;
      }

      setUserId(userData.user.id);
      const [profileResult, studentProfileResult] = await Promise.all([
        supabase.from("profiles").select("full_name, recovery_email").eq("id", userData.user.id).single(),
        supabase.from("student_profiles").select("email, gender, date_of_birth, phone, emergency_contact_name, emergency_contact_phone").eq("id", userData.user.id).maybeSingle(),
      ]);

      const loadError = firstQueryError([profileResult, studentProfileResult]);
      if (loadError) { setErrorMessage(describeQueryError(loadError, "We could not load your profile.")); return; }
      const profile = profileResult.data;
      const studentProfile = studentProfileResult.data;
      setFullName(profile?.full_name ?? "");
      setEmail(profile?.recovery_email ?? studentProfile?.email ?? "");
      setGender(studentProfile?.gender ?? "");
      setDateOfBirth(studentProfile?.date_of_birth ?? "");
      setPhone(studentProfile?.phone ?? "");
      setEmergencyName(studentProfile?.emergency_contact_name ?? "");
      setEmergencyPhone(studentProfile?.emergency_contact_phone ?? "");
    }

    void loadProfile();
  }, [router]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    setErrorMessage("");

    if (email.trim() && !email.includes("@")) {
      setErrorMessage("Enter a valid email address. It is used for password recovery.");
      return;
    }

    const recoveryEmail = email.trim().toLowerCase() || null;

    // profiles.recovery_email is the address the recovery API reads for every
    // role; student_profiles.email is kept in step for existing reports.
    const [studentProfileResult, recoveryEmailResult] = await Promise.all([
      supabase.from("student_profiles").upsert({
        id: userId,
        email: recoveryEmail,
        gender: gender || null,
        date_of_birth: dateOfBirth || null,
        phone: phone || null,
        emergency_contact_name: emergencyName || null,
        emergency_contact_phone: emergencyPhone || null,
        profile_completed: Boolean(dateOfBirth && phone && emergencyName && emergencyPhone),
        updated_at: new Date().toISOString(),
      }),
      supabase.from("profiles").update({ recovery_email: recoveryEmail }).eq("id", userId),
    ]);

    const error = firstQueryError([studentProfileResult, recoveryEmailResult]);
    if (error) {
      setErrorMessage(describeQueryError(error, "We could not save your profile."));
      return;
    }

    setMessage(email.trim() ? "Your profile has been saved. This email will be used for password recovery." : "Your profile has been saved. Add an email before using password recovery.");
  };

  return (
    <main className="profile-shell">
      <section className="profile-card">
        <button className="dashboard-back-link" type="button" onClick={() => router.push("/student/dashboard")}>← Back to dashboard</button>
        <p className="dashboard-eyebrow">Student profile</p>
        <h1>Complete your profile</h1>
        <p className="profile-intro">Add the remaining information the school needs after your registration is approved.</p>
        <form className="profile-form" onSubmit={saveProfile}>
          <label>
            Full Name
            <input value={fullName} readOnly />
          </label>
          <label>
            Email address
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            <small>Optional during registration, but required for password recovery. This does not change full-name login.</small>
          </label>
          <label>
            Gender
            <input value={gender} readOnly />
          </label>
          <label>
            Date of birth
            <input type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} />
          </label>
          <label>
            Phone number
            <input type="tel" placeholder="Your phone number" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
          <label>
            Emergency contact name
            <input placeholder="Full name" value={emergencyName} onChange={(event) => setEmergencyName(event.target.value)} />
          </label>
          <label>
            Emergency contact phone
            <input type="tel" placeholder="Phone number" value={emergencyPhone} onChange={(event) => setEmergencyPhone(event.target.value)} />
          </label>
          <button className="dashboard-button" type="submit">Save profile</button>
          {(message || errorMessage) && <p className="profile-status" role="status">{errorMessage || message}</p>}
        </form>
      </section>
    </main>
  );
}
