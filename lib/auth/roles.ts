/**
 * The portal's role model, in one place.
 *
 * Four roles only. Anything else that used to exist in the database has been
 * removed from the enum, so these lists are the complete truth for the UI.
 */

export const APP_ROLES = ["student", "teacher", "academic_leader", "super_admin"] as const;

export type AppRole = (typeof APP_ROLES)[number];

export const ROLE_LABELS: Record<AppRole, string> = {
  student: "Student",
  teacher: "Teacher",
  academic_leader: "Academic leader",
  super_admin: "Super admin",
};

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  student: "Registers at the portal, approved by an academic leader, enrolled in one class.",
  teacher: "Registers at /teacher_registration, approved by an academic leader, then given subjects, classes and a homeroom.",
  academic_leader: "Approves students and teachers, assigns homerooms and subjects, and builds the timetable.",
  super_admin: "Creates academic leader accounts, can approve anyone who is stuck, and can enable or disable any account.",
};

/** What the super admin is allowed to create. Deliberately only these two. */
export const SUPER_ADMIN_CREATABLE_ROLES = ["academic_leader", "super_admin"] as const;
export type SuperAdminCreatableRole = (typeof SUPER_ADMIN_CREATABLE_ROLES)[number];

/** Everyone who may approve a registration or a teacher application. */
export function canApprove(role: AppRole | string | null | undefined) {
  return role === "academic_leader" || role === "super_admin";
}

/** Only the super admin creates staff accounts. */
export function canCreateStaff(role: AppRole | string | null | undefined) {
  return role === "super_admin";
}

/** Academic leaders run the teaching side: homerooms, subjects, timetable. */
export function canPlanTeaching(role: AppRole | string | null | undefined) {
  return role === "academic_leader" || role === "super_admin";
}

/** Where each role lands after signing in. */
export function homePathForRole(role: AppRole | string | null | undefined) {
  switch (role) {
    case "teacher":
      return "/teacher/dashboard";
    case "academic_leader":
      return "/admin";
    case "super_admin":
      return "/super-admin";
    default:
      return "/student/dashboard";
  }
}

/** The same internal address the portal has always derived from a full name. */
export function authEmailForName(fullName: string, domain = "students.dodola.local") {
  const normalized = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${normalized}@${domain}`;
}

export function roleLabel(role: string | null | undefined) {
  return ROLE_LABELS[(role ?? "") as AppRole] ?? (role ?? "Unknown");
}
