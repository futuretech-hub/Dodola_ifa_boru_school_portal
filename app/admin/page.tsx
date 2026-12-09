import { requireRole } from "@/lib/auth/guards";
import AcademicLeadershipClient from "./AcademicLeadershipClient";

export const metadata = { title: "Academic leadership" };

export default async function AcademicLeadershipPage() {
  await requireRole(["academic_leader"]);
  return <AcademicLeadershipClient />;
}
