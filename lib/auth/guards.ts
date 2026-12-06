import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AppRole = "student" | "teacher" | "admission_officer" | "academic_leader" | "school_director" | "super_admin";

export async function requireRole(allowedRoles: AppRole[], returnTo = "/") {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(returnTo);

  const { data: profile, error } = await supabase.from("profiles").select("role, account_status").eq("id", user.id).maybeSingle();
  if (error || !profile || !allowedRoles.includes(profile.role as AppRole) || profile.account_status === "disabled" || profile.account_status === "suspended") {
    redirect(returnTo);
  }

  return { user, profile, supabase };
}
