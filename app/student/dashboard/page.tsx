import { requireRole } from "@/lib/auth/guards";
import StudentDashboardClient from "./StudentDashboardClient";

export default async function StudentDashboardPage() {
  await requireRole(["student"]);
  return <StudentDashboardClient />;
}
