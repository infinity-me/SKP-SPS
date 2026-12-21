/**
 * Pure Institution Setup Checklist calculator.
 * Derives completion STRICTLY from actual validated database state —
 * visiting a page, previewing a file, or viewing an unavailable feature NEVER counts!
 *
 * Keeps full 12-item readiness totals (`completedCount`, `totalCount`, `percentComplete`)
 * AND adds a separate required-now denominator (`requiredCompletedCount`, `requiredTotalCount`).
 */

export type SetupCategory = "required" | "optional" | "deferred" | "unavailable";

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
  category: SetupCategory;
  title: string;
  titleHi: string;
  completed: boolean;
  implemented: boolean;
  href: string | null;
  detail: string;
  detailHi: string;
  actionLabel?: string;
  actionLabelHi?: string;
}

export function computeSetupChecklist(s: SetupDbSnapshot): {
  items: SetupChecklistItem[];
  completedCount: number;
  totalCount: number;
  percentComplete: number;
  requiredCompletedCount: number;
  requiredTotalCount: number;
  requiredPercentComplete: number;
} {
  const items: SetupChecklistItem[] = [
    {
      step: 1,
      key: "verify_school_identity",
      category: "required",
      title: "Check school name and address",
      titleHi: "स्कूल का नाम और पता जाँचें",
      completed: s.hasSchoolRecord && s.hasPublicIdentity,
      implemented: true,
      href: "/admin/institution",
      detail: s.hasPublicIdentity
        ? "School name and confirmed address are saved as a draft."
        : "Open School profile to confirm your school name and address.",
      detailHi: s.hasPublicIdentity
        ? "स्कूल का नाम और पता ड्राफ़्ट के रूप में सहेजा गया है।"
        : "स्कूल विवरण खोलकर नाम और पता दर्ज करें।",
      actionLabel: s.hasPublicIdentity ? "Review school profile" : "Open school profile",
      actionLabelHi: s.hasPublicIdentity ? "विवरण देखें" : "स्कूल विवरण खोलें",
    },
    {
      step: 2,
      key: "configure_contact_details",
      category: "optional",
      title: "Add phone, email, and office hours",
      titleHi: "फ़ोन, ईमेल और कार्यालय समय जोड़ें",
      completed: s.hasContactDetails,
      implemented: true,
      href: "/admin/institution#contact",
      detail: s.hasContactDetails
        ? "Official phone and email are recorded."
        : "Left blank until the school office confirms official contact details.",
      detailHi: s.hasContactDetails
        ? "आधिकारिक फ़ोन और ईमेल सहेजे गए हैं।"
        : "जब तक आधिकारिक संपर्क तय न हो, इन्हें खाली छोड़ सकते हैं।",
      actionLabel: s.hasContactDetails ? "Update contact details" : "Add contact details",
      actionLabelHi: s.hasContactDetails ? "संपर्क बदलें" : "संपर्क जोड़ें",
    },
    {
      step: 3,
      key: "configure_academic_session",
      category: "required",
      title: "Set up the active school year",
      titleHi: "सक्रिय शैक्षणिक वर्ष तय करें",
      completed: s.activeAcademicYearCount > 0,
      implemented: true,
      href: "/admin/academics?tab=years",
      detail:
        s.activeAcademicYearCount > 0
          ? "An active school year is ready for classes and admissions."
          : "Set up the school year before adding students.",
      detailHi:
        s.activeAcademicYearCount > 0
          ? "सक्रिय शैक्षणिक वर्ष कक्षाओं और प्रवेश के लिए तैयार है।"
          : "छात्र जोड़ने से पहले शैक्षणिक वर्ष तय करें।",
      actionLabel: s.activeAcademicYearCount > 0 ? "View school year" : "Set up school year",
      actionLabelHi: s.activeAcademicYearCount > 0 ? "शैक्षणिक वर्ष देखें" : "शैक्षणिक वर्ष बनाएँ",
    },
    {
      step: 4,
      key: "configure_classes",
      category: "required",
      title: "Add classes",
      titleHi: "कक्षाएँ जोड़ें",
      completed: s.classCount > 0,
      implemented: true,
      href: "/admin/academics?tab=classes",
      detail:
        s.classCount > 0
          ? `${s.classCount} class${s.classCount === 1 ? "" : "es"} saved.`
          : "Add the classes taught at your school (for example, Nursery to Class XII).",
      detailHi:
        s.classCount > 0
          ? `${s.classCount} कक्षाएँ सहेजी गई हैं।`
          : "स्कूल में पढ़ाई जाने वाली कक्षाएँ जोड़ें (जैसे नर्सरी से कक्षा XII)।",
      actionLabel: s.classCount > 0 ? "Manage classes" : "Add classes",
      actionLabelHi: s.classCount > 0 ? "कक्षाएँ देखें" : "कक्षाएँ जोड़ें",
    },
    {
      step: 5,
      key: "configure_sections",
      category: "required",
      title: "Add sections",
      titleHi: "सेक्शन जोड़ें",
      completed: s.sectionCount > 0,
      implemented: true,
      href: "/admin/academics?tab=sections",
      detail:
        s.sectionCount > 0
          ? `${s.sectionCount} section${s.sectionCount === 1 ? "" : "s"} saved.`
          : "Add sections such as A or B inside your classes before enrolling students.",
      detailHi:
        s.sectionCount > 0
          ? `${s.sectionCount} सेक्शन सहेजे गए हैं।`
          : "छात्र जोड़ने से पहले कक्षाओं के भीतर सेक्शन (जैसे A, B) जोड़ें।",
      actionLabel: s.sectionCount > 0 ? "Manage sections" : "Add sections",
      actionLabelHi: s.sectionCount > 0 ? "सेक्शन देखें" : "सेक्शन जोड़ें",
    },
    {
      step: 6,
      key: "configure_subjects",
      category: "required",
      title: "Add subjects",
      titleHi: "विषय जोड़ें",
      completed: s.subjectCount > 0,
      implemented: true,
      href: "/admin/academics?tab=subjects",
      detail:
        s.subjectCount > 0
          ? `${s.subjectCount} subject${s.subjectCount === 1 ? "" : "s"} saved.`
          : "List the subjects taught at your school.",
      detailHi:
        s.subjectCount > 0
          ? `${s.subjectCount} विषय सहेजे गए हैं।`
          : "स्कूल में पढ़ाए जाने वाले विषयों की सूची जोड़ें।",
      actionLabel: s.subjectCount > 0 ? "Manage subjects" : "Add subjects",
      actionLabelHi: s.subjectCount > 0 ? "विषय देखें" : "विषय जोड़ें",
    },
    {
      step: 7,
      key: "provision_staff",
      category: "unavailable",
      title: "Invite office staff and teachers",
      titleHi: "स्टाफ़ और शिक्षकों को आमंत्रित करें",
      completed: s.activeStaffCount > 1,
      implemented: false,
      href: "/admin/roles",
      detail:
        s.activeStaffCount > 0
          ? `${s.activeStaffCount} active staff account${s.activeStaffCount === 1 ? "" : "s"}. Online staff invitations are not available yet.`
          : "Online staff invitations are not available yet.",
      detailHi:
        s.activeStaffCount > 0
          ? `${s.activeStaffCount} सक्रिय स्टाफ़ खाता। ऑनलाइन निमंत्रण सुविधा अभी उपलब्ध नहीं है।`
          : "ऑनलाइन निमंत्रण सुविधा अभी उपलब्ध नहीं है।",
      actionLabel: "View staff roles",
      actionLabelHi: "भूमिकाएँ देखें",
    },
    {
      step: 8,
      key: "assign_responsibilities",
      category: "unavailable",
      title: "Assign classes and subjects to teachers",
      titleHi: "शिक्षकों को कक्षा व विषय सौंपें",
      completed: s.teachingAssignmentCount > 0,
      implemented: false,
      href: "/admin/roles",
      detail:
        s.teachingAssignmentCount > 0
          ? `${s.teachingAssignmentCount} assignment${s.teachingAssignmentCount === 1 ? "" : "s"} recorded.`
          : "Teacher assignment tools are not available yet.",
      detailHi:
        s.teachingAssignmentCount > 0
          ? `${s.teachingAssignmentCount} कार्य सौंपे गए हैं।`
          : "शिक्षक कक्षा आवंटन सुविधा अभी उपलब्ध नहीं है।",
      actionLabel: "View staff roles",
      actionLabelHi: "भूमिकाएँ देखें",
    },
    {
      step: 9,
      key: "configure_fee_structures",
      category: "unavailable",
      title: "Set up fee plans",
      titleHi: "फ़ीस योजना तैयार करें",
      completed: s.feePlanCount > 0,
      implemented: false,
      href: null,
      detail:
        s.feePlanCount > 0
          ? `${s.feePlanCount} fee plan${s.feePlanCount === 1 ? "" : "s"} recorded.`
          : "Fee management is not turned on yet. No bills are created.",
      detailHi:
        s.feePlanCount > 0
          ? `${s.feePlanCount} फ़ीस योजना सहेजी गई है।`
          : "फ़ीस प्रबंधन अभी चालू नहीं है। कोई बिल नहीं बन रहा है।",
    },
    {
      step: 10,
      key: "configure_payment_destinations",
      category: "unavailable",
      title: "Approve school bank account or UPI",
      titleHi: "स्कूल बैंक खाता या UPI मंज़ूर करें",
      completed: s.approvedDestinationCount > 0,
      implemented: false,
      href: null,
      detail:
        s.approvedDestinationCount > 0
          ? `${s.approvedDestinationCount} approved receiving account${s.approvedDestinationCount === 1 ? "" : "s"}.`
          : "Bank receiving details are not stored yet and require two-person approval once enabled.",
      detailHi:
        s.approvedDestinationCount > 0
          ? `${s.approvedDestinationCount} मंज़ूर बैंक खाता।`
          : "बैंक विवरण अभी सहेजे नहीं गए हैं। चालू होने पर दो व्यक्तियों की मंज़ूरी लगेगी।",
    },
    {
      step: 11,
      key: "configure_communications",
      category: "optional",
      title: "Email and WhatsApp notifications",
      titleHi: "ईमेल और व्हाट्सएप संदेश",
      completed: s.externalDeliveryEnabled,
      implemented: true,
      href: "/admin/settings",
      detail: s.externalDeliveryEnabled
        ? "External message sending is turned on."
        : "Email and WhatsApp are turned off for testing.",
      detailHi: s.externalDeliveryEnabled
        ? "बाहरी संदेश भेजना चालू है।"
        : "परीक्षण के लिए ईमेल और व्हाट्सएप बंद हैं।",
      actionLabel: "Open settings",
      actionLabelHi: "सेटिंग्स खोलें",
    },
    {
      step: 12,
      key: "prepare_student_migration",
      category: "deferred",
      title: "Add students later",
      titleHi: "छात्र बाद में जोड़ें",
      completed: s.migrationBatchCount > 0,
      implemented: false,
      href: "/staff/registry/imports",
      detail:
        s.migrationBatchCount > 0
          ? `${s.migrationBatchCount} checked batch${s.migrationBatchCount === 1 ? "" : "es"} recorded.`
          : "Deferred by school decision. Real student onboarding will happen through the office panel later.",
      detailHi:
        s.migrationBatchCount > 0
          ? `${s.migrationBatchCount} जाँची गई सूची दर्ज है।`
          : "स्कूल के निर्णय से बाद के लिए टाला गया है। वास्तविक छात्र बाद में इसी पैनल से जोड़े जाएँगे।",
      actionLabel: "Preview sample file",
      actionLabelHi: "नमूना फ़ाइल जाँचें",
    },
  ];

  const completedCount = items.filter((i) => i.completed).length;
  const requiredItems = items.filter((i) => i.category === "required");
  const requiredCompletedCount = requiredItems.filter((i) => i.completed).length;

  return {
    items,
    completedCount,
    totalCount: items.length,
    percentComplete: Math.round((completedCount / items.length) * 100),
    requiredCompletedCount,
    requiredTotalCount: requiredItems.length,
    requiredPercentComplete: requiredItems.length
      ? Math.round((requiredCompletedCount / requiredItems.length) * 100)
      : 0,
  };
}
