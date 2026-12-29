/**
 * Pure role catalog, MFA sensitivity rules, and dashboard routing helpers.
 * Zero DB / HTTP / framework dependencies so it is unit-testable directly in Node.
 */

export const ALL_ROLE_CODES = [
  "admin",
  "it_admin",
  "principal",
  "director",
  "accountant",
  "cashier",
  "receptionist",
  "admissions",
  "academic_coordinator",
  "teacher",
  "student",
  "guardian",
  "hr",
  "librarian",
  "transport_manager",
  "nurse",
  "counsellor",
  "warden",
  "driver",
  "guard",
  "cms_editor",
  "cms_publisher",
  "storekeeper",
  "procurement_officer",
] as const;

export type RoleCode = (typeof ALL_ROLE_CODES)[number];

/**
 * Staff roles carrying sensitive data or approval authority must complete TOTP MFA (AAL2).
 */
export const SENSITIVE_MFA_ROLES: ReadonlySet<string> = new Set([
  "admin",
  "it_admin",
  "principal",
  "director",
  "accountant",
  "cashier",
  "admissions",
  "hr",
  "academic_coordinator",
  "cms_publisher",
]);

export const STAFF_ROLE_SET: ReadonlySet<string> = new Set([
  "admin",
  "it_admin",
  "principal",
  "director",
  "accountant",
  "cashier",
  "receptionist",
  "admissions",
  "academic_coordinator",
  "teacher",
  "hr",
  "librarian",
  "transport_manager",
  "nurse",
  "counsellor",
  "warden",
  "driver",
  "guard",
  "cms_editor",
  "cms_publisher",
  "storekeeper",
  "procurement_officer",
]);

export interface RoleGrantSummary {
  roleCode: string;
}

export function isMfaRequiredForRoles(roles: string[]): boolean {
  return roles.some((r) => SENSITIVE_MFA_ROLES.has(r));
}

export function isStaffRoles(roles: string[]): boolean {
  return roles.some((r) => STAFF_ROLE_SET.has(r));
}

/**
 * Maps verified server-resolved active role codes to a live dashboard path in `frontend/`.
 * Never accepts client-supplied roles. Returns both the currently implemented route
 * and the target v2 route name so UI transitions stay honest (no 404 redirects!).
 */
export function resolveDashboardRoute(roles: string[]): {
  currentRoute: string;
  targetRoute: string;
} {
  const set = new Set(roles);
  if (set.has("admin") || set.has("it_admin")) {
    return { currentRoute: "/admin", targetRoute: "/settings" };
  }
  if (set.has("principal") || set.has("director")) {
    return { currentRoute: "/management", targetRoute: "/management" };
  }
  if (set.has("accountant") || set.has("cashier")) {
    return { currentRoute: "/staff/finance", targetRoute: "/staff/finance" };
  }
  if (set.has("admissions") || set.has("receptionist")) {
    return { currentRoute: "/admin/admissions", targetRoute: "/staff/admissions" };
  }
  if (set.has("academic_coordinator")) {
    return { currentRoute: "/staff/exams", targetRoute: "/staff/exams" };
  }
  if (set.has("hr")) {
    return { currentRoute: "/admin/teachers", targetRoute: "/staff/hr" };
  }
  if (set.has("cms_editor") || set.has("cms_publisher")) {
    return { currentRoute: "/admin/content", targetRoute: "/cms" };
  }
  if (
    set.has("librarian") ||
    set.has("transport_manager") ||
    set.has("nurse") ||
    set.has("counsellor") ||
    set.has("warden") ||
    set.has("driver") ||
    set.has("guard") ||
    set.has("storekeeper") ||
    set.has("procurement_officer")
  ) {
    return { currentRoute: "/dashboard", targetRoute: "/staff" };
  }
  if (set.has("teacher")) {
    return { currentRoute: "/teacher", targetRoute: "/teacher" };
  }
  if (set.has("guardian")) {
    return { currentRoute: "/parent", targetRoute: "/parent" };
  }
  if (set.has("student")) {
    return { currentRoute: "/student", targetRoute: "/student" };
  }
  return { currentRoute: "/dashboard", targetRoute: "/dashboard" };
}

export function isMembershipDateActive(
  validFrom: string,
  validTo: string | null,
  schoolTodayIso: string
): boolean {
  if (validFrom > schoolTodayIso) return false;
  if (validTo !== null && validTo < schoolTodayIso) return false;
  return true;
}

export function isGuardianLinkActive(
  link: { starts_at: string; ends_at: string | null; revoked_at: string | null },
  schoolTodayIso: string
): boolean {
  if (link.revoked_at !== null) return false;
  if (link.starts_at > schoolTodayIso) return false;
  if (link.ends_at !== null && link.ends_at < schoolTodayIso) return false;
  return true;
}
