/**
 * Cohesive offline-safe metadata binding & attendance draft summary helpers.
 * Never persists tokens, passwords, MFA assurance, or unrelated school data.
 */

export const MAX_OFFLINE_CAPS_AGE_MS = 12 * 60 * 60 * 1000;

export interface CachedStaffCapsPayload {
  schoolId: string | null;
  schoolName: string;
  profileId: string;
  displayName: string;
  staffRoles: string[];
  selectedRoleCode: string | null;
  requiresRoleSelection: boolean;
  permissions: string[];
  mfaRequired: boolean;
  featureFlags: Record<string, boolean>;
}

export interface OfflineCapsBinding {
  appEnv: string;
  apiBaseUrl: string;
}

interface StoredOfflineCapsEnvelope extends CachedStaffCapsPayload {
  appEnv: string;
  apiBaseUrl: string;
  savedAtIso: string;
}

export function serializeCachedStaffCaps(
  caps: CachedStaffCapsPayload,
  binding: OfflineCapsBinding,
  nowIso = new Date().toISOString()
): string {
  const env: StoredOfflineCapsEnvelope = {
    schoolId: caps.schoolId,
    schoolName: caps.schoolName,
    profileId: caps.profileId,
    displayName: caps.displayName,
    staffRoles: [...caps.staffRoles],
    selectedRoleCode: caps.selectedRoleCode,
    requiresRoleSelection: caps.requiresRoleSelection,
    permissions: [...caps.permissions],
    mfaRequired: caps.mfaRequired,
    featureFlags: { ...caps.featureFlags },
    appEnv: binding.appEnv,
    apiBaseUrl: binding.apiBaseUrl.replace(/\/$/, ""),
    savedAtIso: nowIso,
  };
  return JSON.stringify(env);
}

export function parseCachedStaffCaps(
  raw: string | null,
  expected: OfflineCapsBinding,
  nowMs = Date.now(),
  maxAgeMs = MAX_OFFLINE_CAPS_AGE_MS
): (CachedStaffCapsPayload & { mfaLevel: null; mfaSatisfied: false; savedAtIso: string }) | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<StoredOfflineCapsEnvelope>;
    if (!p || typeof p.profileId !== "string" || !p.profileId) return null;
    if (!Array.isArray(p.staffRoles) || !Array.isArray(p.permissions)) return null;
    if (p.appEnv !== expected.appEnv) return null;
    if ((p.apiBaseUrl || "").replace(/\/$/, "") !== expected.apiBaseUrl.replace(/\/$/, "")) return null;
    const savedMs = typeof p.savedAtIso === "string" ? Date.parse(p.savedAtIso) : NaN;
    if (!Number.isFinite(savedMs) || nowMs - savedMs > maxAgeMs || savedMs - nowMs > 5 * 60_000) return null;
    return {
      schoolId: typeof p.schoolId === "string" ? p.schoolId : null,
      schoolName: typeof p.schoolName === "string" ? p.schoolName : "SKP Sainik Public School",
      profileId: p.profileId,
      displayName: typeof p.displayName === "string" ? p.displayName : "Staff Member",
      staffRoles: p.staffRoles.filter((r): r is string => typeof r === "string"),
      selectedRoleCode: typeof p.selectedRoleCode === "string" ? p.selectedRoleCode : null,
      requiresRoleSelection: Boolean(p.requiresRoleSelection),
      permissions: p.permissions.filter((perm): perm is string => typeof perm === "string"),
      mfaRequired: Boolean(p.mfaRequired),
      featureFlags: p.featureFlags && typeof p.featureFlags === "object" ? p.featureFlags : {},
      // Strictly never treat offline cache as MFA-satisfied!
      mfaLevel: null,
      mfaSatisfied: false,
      savedAtIso: p.savedAtIso!,
    };
  } catch {
    return null;
  }
}

export interface AttendanceMarkCounts {
  present: number;
  absent: number;
  late: number;
  leave: number;
  total: number;
}

export function summarizeAttendanceMarks(entries: Record<string, string>): AttendanceMarkCounts {
  const counts: AttendanceMarkCounts = { present: 0, absent: 0, late: 0, leave: 0, total: 0 };
  for (const status of Object.values(entries)) {
    if (status === "present" || status === "absent" || status === "late" || status === "leave") {
      counts[status] += 1;
      counts.total += 1;
    }
  }
  return counts;
}
