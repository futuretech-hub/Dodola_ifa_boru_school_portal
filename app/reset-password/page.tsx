import { redirect } from "next/navigation";

/**
 * The OTP recovery flow lives on the landing page, where the full name and the
 * recovery email are collected together. There is no session or email link to
 * finish here, so any old bookmark lands on the recovery panel instead of a
 * dead form. Keeping the route also keeps existing Supabase redirect URLs valid.
 */
export default function ResetPasswordPage() {
  redirect("/?recovery=start");
}
