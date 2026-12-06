import { requireRole } from "@/lib/auth/guards";
import StudentProfileClient from "./StudentProfileClient";

export default async function StudentProfilePage() {
  await requireRole(["student"]);
  return <StudentProfileClient />;
}
