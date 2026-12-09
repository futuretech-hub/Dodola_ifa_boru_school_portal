import { requireRole } from "@/lib/auth/guards";
import SuperAdminClient from "./SuperAdminClient";

export const metadata = { title: "Super admin" };

export default async function SuperAdminPage() {
  const { profile } = await requireRole(["super_admin"]);
  return <SuperAdminClient role={profile.role as "super_admin"} />;
}
