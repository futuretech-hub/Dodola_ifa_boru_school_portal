import { requireRole } from "@/lib/auth/guards";
import TeacherDashboardClient from "./TeacherDashboardClient";

export default async function TeacherDashboardPage() {
  await requireRole(["teacher"]);
  return <TeacherDashboardClient />;
}
