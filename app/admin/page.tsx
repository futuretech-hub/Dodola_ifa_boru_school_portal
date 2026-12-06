import { requireRole } from "@/lib/auth/guards";
import AcademicLeadershipClient from "./AcademicLeadershipClient";

export default async function AcademicLeadershipPage() {
  const { profile } = await requireRole(["academic_leader", "school_director", "super_admin"]);
  return <AcademicLeadershipClient role={profile.role} />;
}
