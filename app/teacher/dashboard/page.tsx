import { requireRole } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import TeacherDashboardClient from "./TeacherDashboardClient";
import TeacherPendingClient from "./TeacherPendingClient";

export default async function TeacherDashboardPage() {
  // Pending teachers are allowed through the guard so they can be told that
  // their application is still waiting, instead of being bounced to the login.
  const { profile } = await requireRole(["teacher"], "/", { allowPending: true });

  if (profile?.account_status !== "active") {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    const { data: person } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user?.id ?? "")
      .maybeSingle();
    return <TeacherPendingClient name={person?.full_name ?? "Teacher"} />;
  }

  return <TeacherDashboardClient />;
}
