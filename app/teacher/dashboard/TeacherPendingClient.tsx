"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

/**
 * Pending teacher: registration is in, approval is not.
 *
 * The guard blocks a pending account from the whole teacher workspace, so
 * without this screen a teacher who just registered would sign in, be bounced
 * to the landing page, and have no idea whether their application arrived.
 * This shows the status and a button back to the log-in page.
 */
export default function TeacherPendingClient({ name }: { name: string }) {
  const router = useRouter();
  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };
  useEffect(() => {
    // Keep the tab title honest while this screen is open.
    document.title = "Application under review · Dodola Ifa Boru";
  }, []);
  return (
    <main className="dashboard-shell">
      <section className="dashboard-message-card pending-approval-card">
        <span className="pending-approval-badge" aria-hidden="true">✓</span>
        <h1>Your application is under review</h1>
        <p>
          Thank you, {name.split(" ")[0]}. Your teacher registration is saved and waiting for an academic leader to
          approve it.
        </p>
        <ul className="pending-approval-steps">
          <li>An academic leader checks the subjects you listed.</li>
          <li>Once approved, sign in with your full name and password.</li>
          <li>Your teacher workspace opens with your classes.</li>
        </ul>
        <button className="dashboard-button" type="button" onClick={() => void signOut()}>
          Back to log in
        </button>
      </section>
    </main>
  );
}
