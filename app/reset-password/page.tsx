import { redirect } from "next/navigation";

/**
 * Legacy recovery entry point. Password recovery now has its own page at
 * /forgot-password; this route stays so old bookmarks and the redirect URLs
 * already allow-listed in Supabase continue to land somewhere useful.
 */
export default function ResetPasswordPage() {
  redirect("/forgot-password");
}
