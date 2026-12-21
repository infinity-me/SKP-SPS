/**
 * Pure 12-step Institution Setup Checklist calculator.
 * Derives completion STRICTLY from actual validated database state —
 * visiting a page NEVER marks an item complete!
 */

export interface SetupDbSnapshot {
  hasSchoolRecord: boolean;
  hasPublicIdentity: boolean;
  hasContactDetails: boolean;
  activeAcademicYearCount: number;
  classCount: number;
  sectionCount: number;
  subjectCount: number;
  activeStaffCount: number;
  teachingAssignmentCount: number;
  feePlanCount: number;
  approvedDestinationCount: number;
  externalDeliveryEnabled: boolean;
  migrationBatchCount: number;
}

export interface SetupChecklistItem {
  step: number;
  key: string;
  title: string;
  completed: boolean;
  implemented: boolean;
  href: string | null;
  detail: string;
}

export function computeSetupChecklist(s: SetupDbSnapshot): {
  items: SetupChecklistItem[];
  completedCount: number;
  totalCount: number;
  percentComplete: number;
} {
  const items: SetupChecklistItem[] = [
    {
      step: 1,
      key: "verify_school_identity",
      title: "Verify school identity",
      completed: s.hasSchoolRecord && s.hasPublicIdentity,
      implemented: true,
      href: "/admin/institution",
      detail: s.hasPublicIdentity
        ? "Institution profile exists in database."
        : "Apply institution bootstrap and review draft school details.",
    },
    {
      step: 2,
      key: "configure_contact_details",
      title: "Configure school contact details",
      completed: s.hasContactDetails,
      implemented: true,
      href: "/admin/institution",
      detail: s.hasContactDetails
        ? "Official phone and email configured."
        : "Optional fields (phone, email, office hours) remain blank until confirmed by the owner.",
    },
    {
      step: 3,
      key: "configure_academic_session",
      title: "Configure academic session",
      completed: s.activeAcademicYearCount > 0,
      implemented: true,
      href: "/admin/academics",
      detail:
        s.activeAcademicYearCount > 0
          ? `${s.activeAcademicYearCount} active academic session configured.`
          : "No active academic session yet.",
    },
    {
      step: 4,
      key: "configure_classes",
      title: "Configure classes",
      completed: s.classCount > 0,
      implemented: true,
      href: "/admin/academics",
      detail: s.classCount > 0 ? `${s.classCount} class(es) configured.` : "Add Nursery–XII classes.",
    },
    {
      step: 5,
      key: "configure_sections",
      title: "Configure sections",
      completed: s.sectionCount > 0,
      implemented: true,
      href: "/admin/academics",
      detail:
        s.sectionCount > 0
          ? `${s.sectionCount} section(s) configured.`
          : "Create sections (e.g., A, B) inside classes.",
    },
    {
      step: 6,
      key: "configure_subjects",
      title: "Configure subjects",
      completed: s.subjectCount > 0,
      implemented: true,
      href: "/admin/academics",
      detail:
        s.subjectCount > 0
          ? `${s.subjectCount} subject(s) configured.`
          : "Add school subjects.",
    },
    {
      step: 7,
      key: "provision_staff",
      title: "Provision authorised staff",
      completed: s.activeStaffCount > 1,
      implemented: false,
      href: "/admin/roles",
      detail:
        s.activeStaffCount > 0
          ? `${s.activeStaffCount} active membership(s). Staff invitation UI arrives in Phase P2/P7.`
          : "No staff memberships provisioned yet.",
    },
    {
      step: 8,
      key: "assign_responsibilities",
      title: "Assign staff responsibilities",
      completed: s.teachingAssignmentCount > 0,
      implemented: false,
      href: "/admin/roles",
      detail:
        s.teachingAssignmentCount > 0
          ? `${s.teachingAssignmentCount} teaching assignment(s) recorded.`
          : "Class/subject assignment UI arrives in Phase P5.",
    },
    {
      step: 9,
      key: "configure_fee_structures",
      title: "Configure fee structures",
      completed: s.feePlanCount > 0,
      implemented: false,
      href: null,
      detail:
        s.feePlanCount > 0
          ? `${s.feePlanCount} fee plan(s) recorded.`
          : "Manual fee plans UI arrives in Phase P4 (no real billing active yet).",
    },
    {
      step: 10,
      key: "configure_payment_destinations",
      title: "Configure payment destinations",
      completed: s.approvedDestinationCount > 0,
      implemented: false,
      href: null,
      detail:
        s.approvedDestinationCount > 0
          ? `${s.approvedDestinationCount} approved receiving account(s).`
          : "Requires maker-checker approval in Phase P4 (no bank details stored yet).",
    },
    {
      step: 11,
      key: "configure_communications",
      title: "Configure communication settings",
      completed: s.externalDeliveryEnabled,
      implemented: true,
      href: "/admin/institution",
      detail: s.externalDeliveryEnabled
        ? "External delivery enabled."
        : "Staging keeps external delivery disabled (in-app notifications only).",
    },
    {
      step: 12,
      key: "prepare_student_migration",
      title: "Prepare student migration",
      completed: s.migrationBatchCount > 0,
      implemented: false,
      href: null,
      detail:
        s.migrationBatchCount > 0
          ? `${s.migrationBatchCount} migration batch(es) staged.`
          : "VIDYAOne/Neon dry-run import starts in Phase P2.",
    },
  ];

  const completedCount = items.filter((i) => i.completed).length;
  return {
    items,
    completedCount,
    totalCount: items.length,
    percentComplete: Math.round((completedCount / items.length) * 100),
  };
}
