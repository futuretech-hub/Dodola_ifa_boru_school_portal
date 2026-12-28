import { requireRole } from "@/lib/auth/guards";
import AcademicLeadershipClient from "./AcademicLeadershipClient";

export const metadata = { title: "Academic leadership" };

export default async function AcademicLeadershipPage() {
  // Super admins also enter here: the README promises they can approve
  // students a homeroom teacher has not handled, `canApprove()` includes
  // them, and the `is_academic_leader()` SQL helper treats super_admin as a
  // leader. This guard previously locked them out and bounced them to `/`.
  await requireRole(["academic_leader", "super_admin"]);
  return <AcademicLeadershipClient />;
}
