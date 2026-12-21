export interface RegistryStudentListItem {
  id: string;
  admission_no: string;
  sr_no: string | null;
  full_name: string;
  dob: string | null;
  gender: string | null;
  status: string;
  admission_date: string | null;
  version: number;
  current_enrolment: {
    id: string;
    academic_year_id: string;
    academic_year_code: string | null;
    class_id: string | null;
    class_name: string | null;
    section_id: string;
    section_name: string | null;
    roll_no: number | null;
    effective_from: string;
    status: string;
  } | null;
}

export interface RegistryOverviewResponse {
  success: boolean;
  schoolId: string;
  activeSession: { id: string; code: string; starts_on: string; ends_on: string } | null;
  branches: Array<{ id: string; code: string; name: string; is_default: boolean }>;
  counts: {
    totalStudents: number;
    activeStudents: number;
    archivedOrExited: number;
    pendingGuardians: number;
    verifiedGuardianLinks: number;
    pendingMergeReviews: number;
    migrationBatches: number;
  };
  capabilities: {
    canCreate: boolean;
    canUpdate: boolean;
    canArchive: boolean;
    canExport: boolean;
    canVerifyGuardians: boolean;
    canWriteRegistry: boolean;
    mfaSatisfied: boolean;
    isolatedImportEnabled: boolean;
  };
}

export interface RegistryReportRow {
  admission_no: string;
  sr_no?: string | null;
  full_name: string;
  class_name?: string | null;
  section_name?: string | null;
  roll_no?: number | null;
  effective_from?: string | null;
  effective_to?: string | null;
  status: string;
  detail?: string | null;
}
