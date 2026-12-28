import { requireRole } from "@/lib/auth/guards";
import TimetableClient from "./TimetableClient";

export const metadata = { title: "Timetable" };

/**
 * Weekly timetable for students and teachers. Staff who run the school
 * (academic leaders and super admins) may also open it read-only.
 */
export default async function TimetablePage() {
  await requireRole(["student", "teacher", "academic_leader", "super_admin"]);
  return <TimetableClient />;
}
