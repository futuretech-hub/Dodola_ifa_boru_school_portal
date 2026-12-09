import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AppRole } from "@/lib/auth/roles";

export type { AppRole } from "@/lib/auth/roles";

/** Statuses that may never use a protected area. */
const BLOCKED_STATUSES = ["disabled", "suspended", "pending"];

/**
 * Guard a server component by role.
 *
 * `allowPending` exists for the student dashboard, which is allowed to render for
 * a student whose registration has not been approved yet so they can see that it
 * is waiting. Staff areas never allow it.
 */
export async function requireRole(allowedRoles: AppRole[], returnTo = "/", options: { allowPending?: boolean } = {}) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(returnTo);

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, account_status")
    .eq("id", user.id)
    .maybeSingle();

  const blocked = options.allowPending
    ? profile?.account_status === "disabled" || profile?.account_status === "suspended"
    : BLOCKED_STATUSES.includes(profile?.account_status ?? "disabled");

  if (error || !profile || !allowedRoles.includes(profile.role as AppRole) || blocked) {
    redirect(returnTo);
  }

  return { user, profile, supabase };
}
