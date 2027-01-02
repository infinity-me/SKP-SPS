/**
 * Plain-language display labels, translations (English / Hindi), and Indian date/time formatters
 * for SKP Sainik Public School's Admin & Student Registry workspace.
 *
 * Rules:
 *  - Display ONE language at a time (`en` OR `hi`).
 *  - Never translate person names, admission numbers, session codes, or class identifiers.
 *  - Never leak internal codes, table names, UUIDs, SQL errors, or phase labels to staff.
 *  - Date-only values (`YYYY-MM-DD`) are formatted WITHOUT timezone shifting!
 */

export type OfficeLocale = "en" | "hi";

export interface BiText {
  en: string;
  hi: string;
}

export function pickText(locale: OfficeLocale, pair: BiText): string {
  return locale === "hi" ? pair.hi : pair.en;
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_HI = ["जन.", "फ़र.", "मार्च", "अप्रै.", "मई", "जून", "जुल.", "अग.", "सित.", "अक्टू.", "नव.", "दिस."];

/**
 * Formats a date-only string (`YYYY-MM-DD`) without timezone conversion.
 */
export function formatIndiaDate(raw: string | null | undefined, locale: OfficeLocale = "en"): string {
  if (!raw) return "—";
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "—";
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return "—";
  const month = locale === "hi" ? MONTHS_HI[monthIdx] : MONTHS_EN[monthIdx];
  return `${day} ${month} ${year}`;
}

/**
 * Formats an ISO timestamp strictly in Asia/Kolkata (IST).
 */
export function formatIndiaDateTime(raw: string | null | undefined, locale: OfficeLocale = "en"): string {
  if (!raw) return "—";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(dt) + (locale === "hi" ? " (IST)" : " IST");
  } catch {
    return dt.toISOString().slice(0, 16).replace("T", " ") + " IST";
  }
}

export const NAV_LABELS = {
  home: { en: "Home", hi: "होम" },
  students: { en: "Students", hi: "छात्र" },
  directory: { en: "Student list", hi: "छात्र सूची" },
  addStudent: { en: "Add student", hi: "नया छात्र जोड़ें" },
  guardians: { en: "Parents & guardians", hi: "माता-पिता व अभिभावक" },
  transitions: { en: "Promotions & transfers", hi: "प्रोन्नति व स्थानांतरण" },
  imports: { en: "Import students", hi: "छात्र फ़ाइल जाँच" },
  reports: { en: "Reports", hi: "रिपोर्ट" },
  schoolSetup: { en: "School setup", hi: "स्कूल सेटअप" },
  setupChecklist: { en: "Setup checklist", hi: "सेटअप सूची" },
  schoolProfile: { en: "School profile", hi: "स्कूल विवरण" },
  academics: { en: "School year & classes", hi: "शैक्षणिक वर्ष व कक्षाएँ" },
  staffAccess: { en: "Staff access", hi: "स्टाफ़ अधिकार" },
  activity: { en: "Activity", hi: "गतिविधि" },
  settings: { en: "Settings", hi: "सेटिंग्स" },
  viewWebsite: { en: "View website", hi: "वेबसाइट देखें" },
  testSite: { en: "Test site", hi: "परीक्षण साइट" },
  signOut: { en: "Sign out", hi: "साइन आउट" },
  signOutAll: { en: "Sign out on all devices", hi: "सभी डिवाइस से साइन आउट" },
  accountSecurity: { en: "Account verification", hi: "खाता सत्यापन" },
  changePassword: { en: "Change password", hi: "पासवर्ड बदलें" },
  menu: { en: "Open menu", hi: "मेनू खोलें" },
  closeMenu: { en: "Close menu", hi: "मेनू बंद करें" },
} as const;

export const COMMON_LABELS = {
  loading: { en: "Loading…", hi: "लोड हो रहा है…" },
  retry: { en: "Try again", hi: "फिर से कोशिश करें" },
  refresh: { en: "Refresh", hi: "ताज़ा करें" },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  save: { en: "Save changes", hi: "बदलाव सहेजें" },
  saving: { en: "Saving…", hi: "सहेजा जा रहा है…" },
  confirm: { en: "Confirm", hi: "पुष्टि करें" },
  verifyNow: { en: "Verify now", hi: "अभी सत्यापित करें" },
  backHome: { en: "Back to Home", hi: "होम पर वापस जाएँ" },
  supportRef: { en: "Support reference", hi: "सहायता संदर्भ" },
  search: { en: "Search", hi: "खोजें" },
  reset: { en: "Clear filters", hi: "फ़िल्टर हटाएँ" },
  previous: { en: "Previous", hi: "पिछला" },
  next: { en: "Next", hi: "अगला" },
  close: { en: "Close", hi: "बंद करें" },
  optional: { en: "Optional", hi: "वैकल्पिक" },
  required: { en: "Required", hi: "आवश्यक" },
  notProvided: { en: "Not set yet", hi: "अभी दर्ज नहीं" },
} as const;

export const ROLE_LABELS: Record<string, { name: BiText; summary: BiText }> = {
  admin: {
    name: { en: "School Administrator", hi: "विद्यालय प्रशासक" },
    summary: {
      en: "Manages school setup, student records, website content, and staff access. Does not view private health or counselling notes.",
      hi: "स्कूल सेटअप, छात्र रिकॉर्ड, वेबसाइट सामग्री और स्टाफ़ अधिकार सँभालते हैं। निजी स्वास्थ्य या काउंसलिंग नोट नहीं देखते।",
    },
  },
  it_admin: {
    name: { en: "IT Administrator", hi: "आईटी प्रशासक" },
    summary: {
      en: "Manages accounts, verification rules, settings, and activity logs. Cannot routinely view student lists or fee records.",
      hi: "खाते, सत्यापन नियम, सेटिंग्स और गतिविधि लॉग सँभालते हैं। छात्र सूची या फ़ीस रिकॉर्ड नहीं देखते।",
    },
  },
  principal: {
    name: { en: "Principal", hi: "प्रधानाचार्य" },
    summary: {
      en: "Reviews school records, approves exam results, admissions, refunds, and receiving bank accounts, and publishes notices.",
      hi: "स्कूल रिकॉर्ड की समीक्षा, परीक्षा परिणाम, प्रवेश, रिफ़ंड व बैंक खाते की मंज़ूरी और सूचना प्रकाशन करते हैं।",
    },
  },
  director: {
    name: { en: "Director", hi: "निदेशक" },
    summary: {
      en: "Oversees the school, reviews reports and admissions, and approves refunds, reversals, and receiving bank accounts.",
      hi: "विद्यालय की निगरानी, रिपोर्ट व प्रवेश की समीक्षा तथा रिफ़ंड व बैंक खाते की अंतिम मंज़ूरी देते हैं।",
    },
  },
  accountant: {
    name: { en: "Accountant", hi: "लेखाकार" },
    summary: {
      en: "Prepares fee plans and bills, checks bank transfers, closes monthly accounts, and proposes bank account changes for separate approval.",
      hi: "फ़ीस योजना व बिल तैयार करते हैं, बैंक ट्रांसफ़र जाँचते हैं, मासिक खाता बंद करते हैं और बैंक बदलाव का प्रस्ताव देते हैं।",
    },
  },
  cashier: {
    name: { en: "Cashier", hi: "कैशियर" },
    summary: {
      en: "Records counter fee collections and verifies transfer claims submitted by another person.",
      hi: "काउंटर फ़ीस जमा करते हैं और दूसरे व्यक्ति द्वारा जमा किए गए भुगतान दावों की जाँच करते हैं।",
    },
  },
  receptionist: {
    name: { en: "Receptionist", hi: "रिसेप्शनिस्ट" },
    summary: {
      en: "Handles front-desk admission enquiries, basic student lookup, and campus gate visitor logs.",
      hi: "फ़्रंट डेस्क प्रवेश पूछताछ, सामान्य छात्र खोज और गेट आगंतुक रजिस्टर सँभालते हैं।",
    },
  },
  admissions: {
    name: { en: "Admissions Officer", hi: "प्रवेश अधिकारी" },
    summary: {
      en: "Reviews applications, makes admission decisions, enrols accepted students, and checks parent relationships.",
      hi: "आवेदन जाँचते हैं, प्रवेश निर्णय लेते हैं, चयनित छात्रों का प्रवेश करते हैं और अभिभावक संबंध सत्यापित करते हैं।",
    },
  },
  academic_coordinator: {
    name: { en: "Academic Coordinator", hi: "शैक्षणिक समन्वयक" },
    summary: {
      en: "Oversees attendance corrections, reviews marks, publishes report cards, and views academic reports.",
      hi: "उपस्थिति सुधार, अंकों की समीक्षा, रिपोर्ट कार्ड प्रकाशन और शैक्षणिक रिपोर्ट देखते हैं।",
    },
  },
  teacher: {
    name: { en: "Teacher", hi: "शिक्षक" },
    summary: {
      en: "Views only assigned classes, marks attendance, and enters marks for assigned subjects.",
      hi: "केवल सौंपे गए वर्गों के छात्र देखते हैं, उपस्थिति लगाते हैं और अपने विषयों के अंक दर्ज करते हैं।",
    },
  },
  student: {
    name: { en: "Student", hi: "छात्र" },
    summary: {
      en: "Views only their own profile, attendance, and published results.",
      hi: "केवल अपना विवरण, उपस्थिति और प्रकाशित परिणाम देखते हैं।",
    },
  },
  guardian: {
    name: { en: "Parent / Guardian", hi: "माता-पिता / अभिभावक" },
    summary: {
      en: "Views only verified, actively linked children according to granted access areas.",
      hi: "केवल सत्यापित व सक्रिय रूप से जुड़े बच्चों की अनुमत जानकारी देखते हैं।",
    },
  },
  hr: {
    name: { en: "HR Officer", hi: "मानव संसाधन अधिकारी" },
    summary: {
      en: "Manages staff applications, employee records, leave, and payroll drafts.",
      hi: "स्टाफ़ आवेदन, कर्मचारी रिकॉर्ड, अवकाश और वेतन ड्राफ़्ट सँभालते हैं।",
    },
  },
  librarian: {
    name: { en: "Librarian", hi: "पुस्तकालयाध्यक्ष" },
    summary: {
      en: "Manages library books, copies, and borrowing records.",
      hi: "पुस्तकालय की किताबें, प्रतियाँ और लेन-देन रिकॉर्ड सँभालते हैं।",
    },
  },
  transport_manager: {
    name: { en: "Transport Manager", hi: "परिवहन प्रबंधक" },
    summary: {
      en: "Manages school vehicles, routes, stops, and trip lists.",
      hi: "स्कूल वाहन, रूट, स्टॉप और यात्रा सूचियाँ सँभालते हैं।",
    },
  },
  nurse: {
    name: { en: "School Nurse", hi: "विद्यालय नर्स" },
    summary: {
      en: "Records and views restricted student medical visit notes. General admins cannot read these notes.",
      hi: "सीमित छात्र स्वास्थ्य नोट दर्ज व पढ़ते हैं। सामान्य प्रशासक इन्हें नहीं देख सकते।",
    },
  },
  counsellor: {
    name: { en: "Counsellor", hi: "परामर्शदाता" },
    summary: {
      en: "Records and views restricted student counselling notes. General admins cannot read these notes.",
      hi: "सीमित काउंसलिंग नोट दर्ज व पढ़ते हैं। सामान्य प्रशासक इन्हें नहीं देख सकते।",
    },
  },
  warden: {
    name: { en: "Hostel Warden", hi: "छात्रावास वार्डन" },
    summary: {
      en: "Manages hostel rooms, roll-call, and attendance view for residents.",
      hi: "छात्रावास कमरे, उपस्थिति और घटनाएँ सँभालते हैं।",
    },
  },
  driver: {
    name: { en: "Driver", hi: "वाहन चालक" },
    summary: {
      en: "Views only their assigned bus route and student pickup list.",
      hi: "केवल अपने निर्धारित रूट और छात्र सूची को देखते हैं।",
    },
  },
  guard: {
    name: { en: "Security Guard", hi: "सुरक्षा गार्ड" },
    summary: {
      en: "Records campus gate entries, exits, and visitor check-ins.",
      hi: "गेट प्रवेश-निकास और आगंतुक विवरण दर्ज करते हैं।",
    },
  },
  cms_editor: {
    name: { en: "Website Editor", hi: "वेबसाइट संपादक" },
    summary: {
      en: "Prepares draft pages, notices, calendar items, and assistant answers for review.",
      hi: "समीक्षा के लिए पेज, सूचनाएँ, कैलेंडर और सहायक उत्तर का ड्राफ़्ट बनाते हैं।",
    },
  },
  cms_publisher: {
    name: { en: "Website Publisher", hi: "वेबसाइट प्रकाशक" },
    summary: {
      en: "Drafts, reviews, and publishes approved website pages, notices, and calendar items.",
      hi: "मंज़ूर वेबसाइट पेज, सूचनाएँ और कैलेंडर की समीक्षा व प्रकाशन करते हैं।",
    },
  },
  storekeeper: {
    name: { en: "Storekeeper", hi: "भंडारपाल" },
    summary: {
      en: "Manages stock movements, stationery orders, and asset custody without approving purchases.",
      hi: "स्टॉक गतिविधि, स्टेशनरी ऑर्डर और संपत्ति निगरानी सँभालते हैं (ख़रीद मंज़ूरी नहीं)।",
    },
  },
  procurement_officer: {
    name: { en: "Procurement Officer", hi: "ख़रीद अधिकारी" },
    summary: {
      en: "Prepares purchase requisitions, quotes, orders, and goods receipts without self-approval.",
      hi: "ख़रीद माँग, कोटेशन, ऑर्डर और माल प्राप्ति जाँच सँभालते हैं।",
    },
  },
};

export interface PermissionDisplayMeta {
  group: "students" | "attendance" | "fees" | "results" | "admissions" | "website" | "admin" | "departments" | "care";
  label: BiText;
}

export const PERMISSION_GROUP_LABELS: Record<PermissionDisplayMeta["group"], BiText> = {
  students: { en: "Students & guardians", hi: "छात्र व अभिभावक" },
  attendance: { en: "Attendance", hi: "उपस्थिति" },
  fees: { en: "Fees & payments", hi: "फ़ीस व भुगतान" },
  results: { en: "Exams & results", hi: "परीक्षा व परिणाम" },
  admissions: { en: "Admissions", hi: "प्रवेश" },
  website: { en: "Website & notices", hi: "वेबसाइट व सूचनाएँ" },
  admin: { en: "School setup & access", hi: "स्कूल सेटअप व अधिकार" },
  departments: { en: "School departments", hi: "स्कूल विभाग" },
  care: { en: "Private health & counselling", hi: "निजी स्वास्थ्य व परामर्श" },
};

export const PERMISSION_LABELS: Record<string, PermissionDisplayMeta> = {
  "students.read": { group: "students", label: { en: "View student list in assigned scope", hi: "अनुमत छात्र सूची देखें" } },
  "students.read_own": { group: "students", label: { en: "View their own student record", hi: "केवल अपना छात्र रिकॉर्ड देखें" } },
  "students.read_linked": { group: "students", label: { en: "View verified linked children only", hi: "केवल सत्यापित बच्चों की जानकारी देखें" } },
  "students.create": { group: "students", label: { en: "Add new students", hi: "नए छात्र जोड़ें" } },
  "students.update": { group: "students", label: { en: "Correct student details", hi: "छात्र विवरण सुधारें" } },
  "students.archive": { group: "students", label: { en: "Withdraw, transfer, graduate, or archive students", hi: "छात्र निकालें, स्थानांतरित या संग्रहीत करें" } },
  "students.export": { group: "students", label: { en: "Download masked student reports as CSV", hi: "सुरक्षित CSV रिपोर्ट डाउनलोड करें" } },
  "records.read_all": { group: "students", label: { en: "View all school student records", hi: "सभी छात्र रिकॉर्ड देखें" } },
  "records.write_registry": { group: "students", label: { en: "Add and update student records", hi: "छात्र रिकॉर्ड जोड़ें और बदलें" } },
  "guardians.verify": { group: "students", label: { en: "Verify or remove parent and guardian access", hi: "माता-पिता व अभिभावक का सत्यापन या रोक करें" } },

  "attendance.read": { group: "attendance", label: { en: "View attendance registers", hi: "उपस्थिति रजिस्टर देखें" } },
  "attendance.mark": { group: "attendance", label: { en: "Mark daily attendance for assigned classes", hi: "अपनी कक्षाओं की उपस्थिति लगाएँ" } },
  "attendance.finalise": { group: "attendance", label: { en: "Finalise daily attendance registers", hi: "दैनिक उपस्थिति पक्की करें" } },
  "attendance.correct": { group: "attendance", label: { en: "Correct finalised attendance with a reason", hi: "कारण सहित उपस्थिति सुधारें" } },

  "fees.read": { group: "fees", label: { en: "View fee plans, bills, and payment status", hi: "फ़ीस योजना, बिल व स्थिति देखें" } },
  "fees.generate": { group: "fees", label: { en: "Prepare draft fee bills", hi: "फ़ीस बिल तैयार करें" } },
  "fees.collect": { group: "fees", label: { en: "Record counter receipts and bank credits", hi: "काउंटर रसीद व बैंक जमा दर्ज करें" } },
  "fees.verify": { group: "fees", label: { en: "Check submitted bank transfer claims", hi: "बैंक ट्रांसफ़र दावों की जाँच करें" } },
  "fees.refund": { group: "fees", label: { en: "Request or approve fee refunds (separate approver)", hi: "फ़ीस वापसी का अनुरोध या मंज़ूरी दें" } },
  "fees.reverse": { group: "fees", label: { en: "Propose or approve payment reversals", hi: "भुगतान उलटने का प्रस्ताव या मंज़ूरी दें" } },
  "fees.close_period": { group: "fees", label: { en: "Close monthly accounts after reconciliation", hi: "मासिक हिसाब बंद करें" } },
  "finance.plan.manage": { group: "fees", label: { en: "Draft and update fee plans", hi: "फ़ीस योजना बनाएँ व बदलें" } },
  "finance.claim.review": { group: "fees", label: { en: "Review parent payment claims", hi: "अभिभावक भुगतान दावे जाँचें" } },
  "finance.destination.change": { group: "fees", label: { en: "Propose a bank account or UPI change", hi: "बैंक खाता या UPI बदलने का प्रस्ताव दें" } },
  "finance.destination.approve": { group: "fees", label: { en: "Approve another person's bank account change", hi: "दूसरे व्यक्ति के बैंक बदलाव को मंज़ूरी दें" } },

  "results.read": { group: "results", label: { en: "View published exam results", hi: "प्रकाशित परीक्षा परिणाम देखें" } },
  "results.enter": { group: "results", label: { en: "Enter draft marks for assigned subjects", hi: "अपने विषयों के अंक भरें" } },
  "results.review": { group: "results", label: { en: "Review and moderate submitted marks", hi: "जमा किए गए अंकों की समीक्षा करें" } },
  "results.publish": { group: "results", label: { en: "Publish approved report cards", hi: "मंज़ूर रिपोर्ट कार्ड प्रकाशित करें" } },
  "results.correct": { group: "results", label: { en: "Issue revised marks after publication", hi: "प्रकाशन के बाद अंक सुधारें" } },
  "marks.publish": { group: "results", label: { en: "Lock and publish exam results", hi: "परीक्षा परिणाम लॉक व प्रकाशित करें" } },

  "admission.review": { group: "admissions", label: { en: "Review admission enquiries and applications", hi: "प्रवेश पूछताछ और आवेदन देखें" } },
  "admission.decide": { group: "admissions", label: { en: "Offer, waitlist, or decline applications", hi: "प्रवेश मंज़ूर, प्रतीक्षा सूची या अस्वीकार करें" } },
  "admission.enrol": { group: "admissions", label: { en: "Convert an accepted application into a student", hi: "स्वीकृत आवेदन को छात्र रिकॉर्ड में बदलें" } },

  "cms.edit": { group: "website", label: { en: "Draft website pages, notices, and calendar items", hi: "वेबसाइट पेज, सूचनाएँ व कैलेंडर ड्राफ़्ट करें" } },
  "cms.review": { group: "website", label: { en: "Review website drafts before publishing", hi: "प्रकाशन से पहले वेबसाइट ड्राफ़्ट जाँचें" } },
  "cms.publish": { group: "website", label: { en: "Publish approved website updates and notices", hi: "मंज़ूर वेबसाइट अपडेट व सूचनाएँ प्रकाशित करें" } },

  "settings.manage": { group: "admin", label: { en: "Manage school details, sessions, classes, and settings", hi: "स्कूल विवरण, वर्ष, कक्षाएँ व सेटिंग्स बदलें" } },
  "roles.assign": { group: "admin", label: { en: "Assign or remove staff access roles", hi: "स्टाफ़ अधिकार दें या हटाएँ" } },
  "permissions.grant": { group: "admin", label: { en: "Manage staff invitations and memberships", hi: "स्टाफ़ निमंत्रण व सदस्यता सँभालें" } },
  "audit.read": { group: "admin", label: { en: "View the school activity history", hi: "स्कूल गतिविधि इतिहास देखें" } },
  "reports.management": { group: "admin", label: { en: "View school summary and exception reports", hi: "स्कूल सारांश व अपवाद रिपोर्ट देखें" } },

  "hr.read": { group: "departments", label: { en: "View staff profiles and job applications", hi: "स्टाफ़ विवरण और नौकरी आवेदन देखें" } },
  "hr.manage": { group: "departments", label: { en: "Manage hiring, staff records, leave, and payroll drafts", hi: "भर्ती, स्टाफ़ रिकॉर्ड, अवकाश व वेतन ड्राफ़्ट सँभालें" } },
  "library.manage": { group: "departments", label: { en: "Manage library books and loans", hi: "पुस्तकालय किताबें व लेन-देन सँभालें" } },
  "transport.manage": { group: "departments", label: { en: "Manage buses, routes, stops, and trips", hi: "बस, रूट, स्टॉप व यात्रा सँभालें" } },
  "transport.read_assigned": { group: "departments", label: { en: "View assigned bus route roster only", hi: "केवल अपने रूट की सूची देखें" } },
  "hostel.manage": { group: "departments", label: { en: "Manage hostel rooms and roll-call", hi: "छात्रावास कमरे व उपस्थिति सँभालें" } },
  "security.gate": { group: "departments", label: { en: "Record gate entries and visitor check-ins", hi: "गेट प्रवेश व आगंतुक रिकॉर्ड करें" } },

  "health.notes.read": { group: "care", label: { en: "View private student medical notes", hi: "निजी स्वास्थ्य नोट देखें" } },
  "health.notes.write": { group: "care", label: { en: "Add private student medical visit notes", hi: "निजी स्वास्थ्य नोट लिखें" } },
  "counselling.read": { group: "care", label: { en: "View private counselling notes", hi: "निजी परामर्श नोट देखें" } },
  "counselling.write": { group: "care", label: { en: "Add private counselling notes", hi: "निजी परामर्श नोट लिखें" } },

  "academics.timetable.manage": { group: "results", label: { en: "Manage rooms, periods, and school timetables", hi: "कमरे, कालांश और समय सारिणी सँभालें" } },
  "academics.substitute.manage": { group: "results", label: { en: "Review teacher leave and assign substitute covers", hi: "शिक्षक अवकाश देखें और विकल्प तय करें" } },
  "learning.manage": { group: "results", label: { en: "Manage lesson plans, homework, and practice quizzes", hi: "पाठ योजना, गृहकार्य और अभ्यास क्विज़ सँभालें" } },
  "learning.submit": { group: "results", label: { en: "Submit own homework and practice quiz attempts", hi: "अपना गृहकार्य और अभ्यास क्विज़ जमा करें" } },
  "family.leave.request": { group: "attendance", label: { en: "Send or withdraw student leave requests", hi: "छात्र अवकाश अनुरोध भेजें या वापस लें" } },
  "family.leave.review": { group: "attendance", label: { en: "Approve or decline student leave requests", hi: "छात्र अवकाश अनुरोध मंज़ूर या अस्वीकार करें" } },
  "family.consent.respond": { group: "students", label: { en: "Respond to school activity consent forms", hi: "गतिविधि सहमति प्रपत्र का उत्तर दें" } },
  "family.ptm.manage": { group: "students", label: { en: "Publish and view parent-teacher meeting slots", hi: "अभिभावक-शिक्षक बैठक समय जारी करें व देखें" } },
  "family.ptm.book": { group: "students", label: { en: "Book parent-teacher meeting slots for linked children", hi: "जुड़े बच्चों के लिए PTM समय बुक करें" } },
  "cases.family.submit": { group: "students", label: { en: "Send feedback, help requests, or confidential grievances", hi: "सहायता अनुरोध या गोपनीय शिकायत भेजें" } },
  "cases.family.handle": { group: "care", label: { en: "Review and respond to confidential family grievances", hi: "गोपनीय पारिवारिक शिकायतों की समीक्षा करें" } },
  "reports.reissue": { group: "results", label: { en: "Approve and reissue corrected report card revisions", hi: "संशोधित रिपोर्ट कार्ड पुनः जारी करें" } },
  "bot.draft": { group: "website", label: { en: "Draft assistant answers and preview replies", hi: "सहायक उत्तर का ड्राफ़्ट बनाएँ और पूर्वावलोकन करें" } },
  "bot.approve": { group: "website", label: { en: "Approve, publish, or withdraw assistant answers", hi: "सहायक उत्तर मंज़ूर, प्रकाशित या वापस लें" } },
  "comms.author": { group: "website", label: { en: "Draft school notices, broadcasts, and message templates", hi: "स्कूल सूचनाएँ, प्रसारण व संदेश टेम्पलेट ड्राफ़्ट करें" } },
  "comms.approve": { group: "website", label: { en: "Approve school broadcasts and message templates", hi: "स्कूल प्रसारण व संदेश टेम्पलेट मंज़ूर करें" } },
  "comms.delivery.read": { group: "website", label: { en: "View message delivery queues and log manual actions", hi: "संदेश वितरण कतार देखें व मैनुअल कार्रवाई दर्ज करें" } },
  "comms.preferences.manage": { group: "admin", label: { en: "Manage school notification settings and quiet hours", hi: "स्कूल सूचना सेटिंग्स व शांत समय सँभालें" } },
  "handoffs.manage": { group: "website", label: { en: "Claim and resolve visitor office follow-up requests", hi: "आगंतुक कार्यालय सहायता अनुरोध सँभालें" } },
  "front_office.read": { group: "departments", label: { en: "View front-desk enquiries, visits, and visitor register", hi: "फ़्रंट डेस्क पूछताछ, विज़िट और आगंतुक रजिस्टर देखें" } },
  "front_office.manage": { group: "departments", label: { en: "Check in visitors, issue badges, and print evacuation register", hi: "आगंतुक चेक-इन, बैज और आपात सूची सँभालें" } },
  "gate.pickup.verify": { group: "departments", label: { en: "Verify authorised child pickup at the gate", hi: "गेट पर अधिकृत छात्र पिकअप सत्यापित करें" } },
  "gate.pickup.resolve": { group: "departments", label: { en: "Resolve restricted pickup holds and conflicts", hi: "प्रतिबंधित पिकअप रोक व विवाद हल करें" } },
  "hr.employee.read": { group: "departments", label: { en: "View staff directory and service records", hi: "स्टाफ़ सूची और सेवा रिकॉर्ड देखें" } },
  "hr.employee.manage": { group: "departments", label: { en: "Manage hiring conversion, employee records, and documents", hi: "भर्ती, कर्मचारी रिकॉर्ड और दस्तावेज़ सँभालें" } },
  "hr.attendance.manage": { group: "departments", label: { en: "Manage staff shifts, attendance, and corrections", hi: "स्टाफ़ शिफ़्ट, उपस्थिति और सुधार सँभालें" } },
  "hr.leave.approve": { group: "departments", label: { en: "Approve staff leave and coverage reconciliation", hi: "स्टाफ़ अवकाश और विकल्प तय करें" } },
  "hr.exit.manage": { group: "departments", label: { en: "Complete staff exit checklists and access revocation", hi: "स्टाफ़ निकास सूची व अधिकार समाप्ति पूरी करें" } },
  "payroll.prepare": { group: "departments", label: { en: "Draft payroll runs and salary components", hi: "वेतन ड्राफ़्ट और घटक तैयार करें" } },
  "payroll.review": { group: "departments", label: { en: "Independently review drafted payroll runs", hi: "वेतन ड्राफ़्ट की स्वतंत्र समीक्षा करें" } },
  "payroll.approve": { group: "departments", label: { en: "Approve reviewed payroll runs within limit", hi: "सीमा के भीतर वेतन रन मंज़ूर करें" } },
  "payroll.release": { group: "departments", label: { en: "Lock and release payslips and test bank export", hi: "पेस्लिप जारी व परीक्षण बैंक फ़ाइल बनाएँ" } },
  "payroll.read_self": { group: "departments", label: { en: "View own released payslips only", hi: "केवल अपनी जारी पेस्लिप देखें" } },
  "library.read": { group: "departments", label: { en: "View library catalogue and borrowing records", hi: "पुस्तकालय सूची व लेन-देन देखें" } },
  "library.circulate": { group: "departments", label: { en: "Issue, renew, return, and hold books", hi: "किताब जारी, नवीनीकरण, वापसी व आरक्षण करें" } },
  "library.catalog": { group: "departments", label: { en: "Manage book titles, barcodes, and stocktakes", hi: "पुस्तक शीर्षक, बारकोड व स्टॉक जांच सँभालें" } },
  "transport.read": { group: "departments", label: { en: "View vehicles, stops, routes, and transport reports", hi: "वाहन, स्टॉप, रूट और परिवहन रिपोर्ट देखें" } },
  "transport.operate": { group: "departments", label: { en: "Record assigned trip boarding, drop, and exceptions", hi: "निर्धारित यात्रा बोर्डिंग, ड्रॉप व अपवाद दर्ज करें" } },
  "transport.assign": { group: "departments", label: { en: "Assign pupils to routes and trips within capacity", hi: "क्षमता के भीतर छात्रों को रूट व यात्रा दें" } },
  "transport.location.manage": { group: "departments", label: { en: "Manage optional consented trip-only vehicle location", hi: "वैकल्पिक सहमति-आधारित यात्रा वाहन लोकेशन सँभालें" } },
  "inventory.read": { group: "departments", label: { en: "View inventory stock, assets, and movement history", hi: "स्टॉक, संपत्ति और गतिविधि इतिहास देखें" } },
  "inventory.move": { group: "departments", label: { en: "Record receipts, transfers, issues, returns, and repairs", hi: "प्राप्ति, ट्रांसफ़र, जारी, वापसी और मरम्मत दर्ज करें" } },
  "inventory.adjust": { group: "departments", label: { en: "Approve stocktake variances and write-offs", hi: "स्टॉक अंतर और राइट-ऑफ़ मंज़ूर करें" } },
  "purchasing.request": { group: "departments", label: { en: "Create purchase requisitions and upload quotes", hi: "ख़रीद माँग और कोटेशन जोड़ें" } },
  "purchasing.approve": { group: "departments", label: { en: "Approve requisitions and purchase orders under budget", hi: "बजट सीमा में ख़रीद ऑर्डर मंज़ूर करें" } },
  "purchasing.receive": { group: "departments", label: { en: "Receive goods and match vendor invoices", hi: "माल प्राप्त करें और विक्रेता बिल मिलान करें" } },
  "store.manage": { group: "departments", label: { en: "Manage stationery store catalogue and orders via ledger", hi: "स्टेशनरी स्टोर कैटलॉग व ऑर्डर लेज़र सँभालें" } },
  "hostel.read": { group: "departments", label: { en: "View hostel buildings, rooms, and shift occupancy", hi: "छात्रावास भवन, कमरे और उपस्थिति देखें" } },
  "hostel.warden": { group: "departments", label: { en: "Record hostel roll call, leave passes, and gate out/in", hi: "रोल कॉल, अवकाश पास व गेट आवागमन दर्ज करें" } },
  "hostel.allocate": { group: "departments", label: { en: "Allocate, transfer, and close out hostel beds", hi: "छात्रावास बिस्तर आवंटन, बदलाव व निकास करें" } },
  "health.emergency.read": { group: "care", label: { en: "View minimum approved emergency contacts only", hi: "केवल न्यूनतम आपातकालीन संपर्क देखें" } },
  "counselling.intake": { group: "care", label: { en: "Route confidential counselling intake without reading notes", hi: "नोट पढ़े बिना गोपनीय परामर्श इनटेक भेजें" } },
  "certificates.read": { group: "departments", label: { en: "View certificate requests and issued records", hi: "प्रमाणपत्र अनुरोध और जारी रिकॉर्ड देखें" } },
  "certificates.draft": { group: "departments", label: { en: "Draft certificate templates and eligible requests", hi: "प्रमाणपत्र टेम्पलेट और पात्र अनुरोध तैयार करें" } },
  "certificates.approve": { group: "departments", label: { en: "Approve and issue numbered certificates", hi: "क्रमांकित प्रमाणपत्र मंज़ूर व जारी करें" } },
  "certificates.revoke": { group: "departments", label: { en: "Revoke or reissue certificates with reason", hi: "कारण सहित प्रमाणपत्र रद्द या पुनः जारी करें" } },
  "activities.manage": { group: "departments", label: { en: "Manage clubs, events, waitlists, and attendance", hi: "क्लब, कार्यक्रम, प्रतीक्षा सूची व उपस्थिति सँभालें" } },
  "alumni.manage": { group: "departments", label: { en: "Review alumni registrations and listing consent", hi: "पूर्व छात्र पंजीकरण व प्रकाशन सहमति जाँचें" } },
  "approvals.decide": { group: "admin", label: { en: "Decide assigned management approval items within limit", hi: "सीमा के भीतर प्रबंधन मंज़ूरी निर्णय लें" } },
  "approvals.delegate": { group: "admin", label: { en: "Create bounded, expiring approval delegations", hi: "सीमित समय के मंज़ूरी प्रतिनिधि तय करें" } },
  "reports.export": { group: "admin", label: { en: "Export audited, formula-safe reports within scope", hi: "सीमा के भीतर सुरक्षित रिपोर्ट एक्सपोर्ट करें" } },
  "finance.budget.manage": { group: "fees", label: { en: "Allocate and adjust department budgets", hi: "विभागीय बजट आवंटित व समायोजित करें" } },
  "finance.voucher.approve": { group: "fees", label: { en: "Approve expense vouchers within threshold", hi: "सीमा के भीतर व्यय वाउचर मंज़ूर करें" } },
  "finance.charge_intent.approve": { group: "fees", label: { en: "Approve department fee charge intents before billing", hi: "बिलिंग से पहले विभागीय शुल्क प्रस्ताव मंज़ूर करें" } },
};

export const APPROVAL_RULES: Array<{ title: BiText; detail: BiText }> = [
  {
    title: { en: "Bank account changes need a second person", hi: "बैंक खाता बदलाव के लिए दूसरे व्यक्ति की मंज़ूरी" },
    detail: {
      en: "The person who proposes a bank or UPI account change can never approve their own change, even if they hold two roles.",
      hi: "जो व्यक्ति बैंक या UPI बदलने का प्रस्ताव देता है, वह दोहरी भूमिका होने पर भी उसे स्वयं मंज़ूर नहीं कर सकता।",
    },
  },
  {
    title: { en: "Payment checks need a second person", hi: "भुगतान जाँच के लिए दूसरा व्यक्ति ज़रूरी" },
    detail: {
      en: "A person cannot confirm a bank transfer claim they submitted themselves.",
      hi: "कोई व्यक्ति अपने जमा किए गए बैंक ट्रांसफ़र दावे की स्वयं पुष्टि नहीं कर सकता।",
    },
  },
  {
    title: { en: "Refunds are split across people", hi: "रिफ़ंड अलग-अलग व्यक्तियों द्वारा" },
    detail: {
      en: "The person requesting a refund, approving it, and recording the bank transfer must be separate people.",
      hi: "रिफ़ंड मांगने वाला, मंज़ूरी देने वाला और बैंक एंट्री करने वाला व्यक्ति अलग होने चाहिए।",
    },
  },
  {
    title: { en: "Public website updates benefit from review", hi: "वेबसाइट बदलाव की प्रकाशन से पहले समीक्षा" },
    detail: {
      en: "Drafts stay private until reviewed and published to the public website.",
      hi: "ड्राफ़्ट तब तक निजी रहते हैं जब तक उनकी समीक्षा कर प्रकाशित न किया जाए।",
    },
  },
];

export const FEATURE_FLAG_LABELS: Record<string, { title: BiText; effect: BiText; lockedNote?: BiText }> = {
  manual_payments_only: {
    title: { en: "Manual payment verification only", hi: "केवल मैनुअल भुगतान सत्यापन" },
    effect: {
      en: "Parents pay directly to the school bank account and staff verify transfers before issuing receipts.",
      hi: "अभिभावक सीधे स्कूल बैंक खाते में भुगतान करते हैं और स्टाफ़ जाँच के बाद रसीद देता है।",
    },
  },
  external_ai_disabled: {
    title: { en: "External AI services disabled", hi: "बाहरी एआई सेवाएँ बंद" },
    effect: {
      en: "Kept enabled so student data is never sent to outside AI providers.",
      hi: "चालू रखा गया है ताकि छात्र जानकारी किसी बाहरी एआई सेवा को न जाए।",
    },
  },
  public_self_signup_disabled: {
    title: { en: "Public account self-signup disabled", hi: "खुला सार्वजनिक खाता पंजीकरण बंद" },
    effect: {
      en: "Kept enabled so only school-invited accounts can sign in.",
      hi: "चालू रखा गया है ताकि केवल स्कूल द्वारा आमंत्रित खाते ही साइन इन कर सकें।",
    },
  },
  multi_school_enabled: {
    title: { en: "Multi-school management mode", hi: "बहु-विद्यालय प्रबंधन मोड" },
    effect: {
      en: "Turned off while running for SKP Sainik Public School alone.",
      hi: "केवल SKP Sainik Public School के लिए उपयोग होने से बंद है।",
    },
  },
  smtp_enabled: {
    title: { en: "Email sending", hi: "ईमेल भेजना" },
    effect: {
      en: "Sends official email notices when configured and approved.",
      hi: "कॉन्फ़िगर और मंज़ूरी होने पर आधिकारिक ईमेल सूचनाएँ भेजता है।",
    },
    lockedNote: {
      en: "Email and WhatsApp are turned off for testing.",
      hi: "परीक्षण के लिए ईमेल और व्हाट्सएप बंद हैं।",
    },
  },
  whatsapp_enabled: {
    title: { en: "WhatsApp sending", hi: "व्हाट्सएप भेजना" },
    effect: {
      en: "Sends official WhatsApp updates when configured and approved.",
      hi: "कॉन्फ़िगर और मंज़ूरी होने पर आधिकारिक व्हाट्सएप संदेश भेजता है।",
    },
    lockedNote: {
      en: "Email and WhatsApp are turned off for testing.",
      hi: "परीक्षण के लिए ईमेल और व्हाट्सएप बंद हैं।",
    },
  },
  front_office_enabled: {
    title: { en: "Front office & gate security", hi: "फ़्रंट डेस्क व गेट सुरक्षा" },
    effect: { en: "Visitor check-in, badges, host approval, and restricted pickup verification.", hi: "आगंतुक चेक-इन, बैज, होस्ट मंज़ूरी व पिकअप सत्यापन।" },
  },
  hr_enabled: {
    title: { en: "HR & staff attendance", hi: "मानव संसाधन व स्टाफ़ उपस्थिति" },
    effect: { en: "Employee records, documents, shifts, leave, and exit checklists.", hi: "कर्मचारी रिकॉर्ड, दस्तावेज़, शिफ़्ट, अवकाश व निकास सूची।" },
  },
  payroll_enabled: {
    title: { en: "Payroll & payslips", hi: "वेतन व पेस्लिप" },
    effect: { en: "Draft runs, independent review, locked slips, and test-only export.", hi: "वेतन ड्राफ़्ट, समीक्षा, लॉक पेस्लिप व परीक्षण निर्यात।" },
  },
  library_enabled: {
    title: { en: "Library", hi: "पुस्तकालय" },
    effect: { en: "Catalogue, barcodes, issues, holds, returns, and stocktake.", hi: "कैटलॉग, बारकोड, जारी, आरक्षण, वापसी व स्टॉक जाँच।" },
  },
  transport_enabled: {
    title: { en: "Transport", hi: "परिवहन" },
    effect: { en: "Vehicles, routes, capacity assignments, and trip rosters.", hi: "वाहन, रूट, क्षमता आवंटन व यात्रा सूची।" },
  },
  transport_location_enabled: {
    title: { en: "Optional trip-only vehicle location", hi: "वैकल्पिक यात्रा वाहन लोकेशन" },
    effect: { en: "Kept OFF by default until separate consent and approval.", hi: "अलग सहमति व मंज़ूरी तक बंद।" },
  },
  inventory_enabled: {
    title: { en: "Inventory, purchasing & assets", hi: "इन्वेंटरी, ख़रीद व संपत्ति" },
    effect: { en: "Stock movement ledger, requisitions, purchase orders, receipts, and store.", hi: "स्टॉक लेज़र, माँग, ख़रीद ऑर्डर, प्राप्ति व स्टोर।" },
  },
  hostel_enabled: {
    title: { en: "Optional hostel module", hi: "वैकल्पिक छात्रावास मॉड्यूल" },
    effect: { en: "Kept OFF until the school confirms hostel operations.", hi: "स्कूल पुष्टि तक बंद।" },
  },
  health_enabled: {
    title: { en: "Restricted health desk", hi: "सीमित स्वास्थ्य डेस्क" },
    effect: { en: "Separate nurse records and approved emergency instructions.", hi: "अलग नर्स रिकॉर्ड व आपातकालीन निर्देश।" },
  },
  counselling_enabled: {
    title: { en: "Restricted counselling desk", hi: "सीमित परामर्श डेस्क" },
    effect: { en: "Private counsellor notes excluded from general analytics.", hi: "निजी परामर्श नोट, सामान्य विश्लेषण से बाहर।" },
  },
  certificates_enabled: {
    title: { en: "Certificates & verification", hi: "प्रमाणपत्र व सत्यापन" },
    effect: { en: "Templates, serial allocation, PDFs, revocation, and opaque QR verification.", hi: "टेम्पलेट, क्रमांक, PDF, रद्दीकरण व QR सत्यापन।" },
  },
  activities_enabled: {
    title: { en: "Clubs, events & alumni", hi: "क्लब, कार्यक्रम व पूर्व छात्र" },
    effect: { en: "Clubs, waitlists, attendance, consent checks, and alumni directory.", hi: "क्लब, प्रतीक्षा सूची, उपस्थिति व पूर्व छात्र निर्देशिका।" },
  },
  complaints_enabled: {
    title: { en: "Complaints & confidential escalation", hi: "शिकायत व गोपनीय एस्केलेशन" },
    effect: { en: "Restricted assignment, escalation, appeals, and feedback.", hi: "सीमित आवंटन, एस्केलेशन, अपील व फ़ीडबैक।" },
  },
};

export const STUDENT_STATUS_LABELS: Record<string, BiText> = {
  active: { en: "Enrolled", hi: "नामांकित" },
  withdrawn: { en: "Withdrawn", hi: "नाम कट चुका" },
  transferred: { en: "Transferred to another school", hi: "दूसरे स्कूल स्थानांतरित" },
  graduated: { en: "Completed final class", hi: "उत्तीर्ण / पूर्ण" },
  archived: { en: "Archived", hi: "संग्रहीत" },
  promoted: { en: "Promoted", hi: "प्रोन्नत" },
  retained: { en: "Continuing in same class", hi: "उसी कक्षा में जारी" },
};

export const TRANSITION_LABELS: Record<string, BiText> = {
  promote: { en: "Move to next class", hi: "अगली कक्षा में प्रोन्नति" },
  retain: { en: "Continue in same class", hi: "उसी कक्षा में जारी रखें" },
  withdraw: { en: "Mark as withdrawn", hi: "नाम कटने के रूप में दर्ज करें" },
  transfer_out: { en: "Transferred to another school", hi: "दूसरे स्कूल स्थानांतरित" },
  graduate: { en: "Completed final class", hi: "अंतिम कक्षा पूर्ण" },
  re_enter: { en: "Return to active roll", hi: "पुनः नामांकित करें" },
};

export const GUARDIAN_SCOPE_LABELS: Record<string, BiText> = {
  academic: { en: "Attendance & results", hi: "उपस्थिति और परिणाम" },
  finance: { en: "Fees & receipts", hi: "फ़ीस और रसीदें" },
  leave: { en: "Leave requests", hi: "अवकाश अनुरोध" },
  consent: { en: "Permissions & consent", hi: "सहमति व अनुमति" },
  ptm: { en: "Parent-teacher meetings", hi: "अभिभावक-शिक्षक बैठक" },
  emergency: { en: "Emergency contact", hi: "आपातकालीन संपर्क" },
};

export const DOC_TYPE_LABELS: Record<string, BiText> = {
  birth_certificate: { en: "Birth certificate", hi: "जन्म प्रमाण पत्र" },
  tc: { en: "Transfer certificate", hi: "स्थानांतरण प्रमाण पत्र (TC)" },
  photo: { en: "Student photo", hi: "छात्र फ़ोटो" },
  id_proof: { en: "ID proof", hi: "पहचान पत्र" },
  marksheet: { en: "Previous marksheet", hi: "पिछली अंकतालिका" },
  other: { en: "Other document", hi: "अन्य दस्तावेज़" },
};

export const STUDENT_EVENT_LABELS: Record<string, BiText> = {
  enrolled: { en: "Student enrolled", hi: "छात्र का प्रवेश हुआ" },
  corrected: { en: "Student details corrected", hi: "छात्र विवरण सुधारा गया" },
  section_changed: { en: "Class or section changed", hi: "कक्षा या सेक्शन बदला गया" },
  roll_changed: { en: "Roll number updated", hi: "रोल नंबर बदला गया" },
  promoted: { en: "Moved to next class", hi: "अगली कक्षा में प्रोन्नत" },
  retained: { en: "Continuing in same class", hi: "उसी कक्षा में जारी" },
  transferred_in: { en: "Joined from another school", hi: "अन्य स्कूल से आगमन" },
  transferred_out: { en: "Transferred to another school", hi: "अन्य स्कूल स्थानांतरण" },
  withdrawn: { en: "Marked as withdrawn", hi: "नाम कटने की प्रविष्टि" },
  graduated: { en: "Completed final class", hi: "अंतिम कक्षा पूर्ण" },
  re_entered: { en: "Returned to active roll", hi: "पुनः सक्रिय किया गया" },
  archived: { en: "Record archived", hi: "रिकॉर्ड संग्रहीत किया गया" },
  merged: { en: "Duplicate record combined", hi: "दोहरा रिकॉर्ड जोड़ा गया" },
  guardian_added: { en: "Parent or guardian contact added", hi: "अभिभावक संपर्क जोड़ा गया" },
  guardian_verified: { en: "Parent or guardian verified", hi: "अभिभावक सत्यापित" },
  guardian_restricted: { en: "Parent access updated", hi: "अभिभावक पहुँच बदली गई" },
  guardian_revoked: { en: "Parent access ended", hi: "अभिभावक पहुँच समाप्त की गई" },
  document_added: { en: "Document recorded", hi: "दस्तावेज़ दर्ज हुआ" },
  document_archived: { en: "Document removed from active list", hi: "दस्तावेज़ सक्रिय सूची से हटाया गया" },
};

export const AUDIT_ACTION_LABELS: Record<string, BiText> = {
  "bootstrap.first_admin_provisioned": { en: "First administrator account activated", hi: "प्रथम प्रशासक खाता सक्रिय किया गया" },
  "school_settings_public.insert": { en: "School public profile created", hi: "स्कूल सार्वजनिक विवरण बनाया गया" },
  "school_settings_public.update": { en: "School public profile updated", hi: "स्कूल सार्वजनिक विवरण बदला गया" },
  "school_settings_private.insert": { en: "School office defaults created", hi: "स्कूल कार्यालय सेटिंग्स बनाई गईं" },
  "school_settings_private.update": { en: "School office defaults updated", hi: "स्कूल कार्यालय सेटिंग्स बदली गईं" },
  "schools.insert": { en: "School record created", hi: "स्कूल रिकॉर्ड बनाया गया" },
  "schools.update": { en: "School details updated", hi: "स्कूल विवरण बदला गया" },
  "branches.insert": { en: "Campus branch added", hi: "स्कूल शाखा जोड़ी गई" },
  "branches.update": { en: "Campus branch updated", hi: "स्कूल शाखा बदली गई" },
  "academic_years.insert": { en: "School year added", hi: "शैक्षणिक वर्ष जोड़ा गया" },
  "academic_years.update": { en: "School year updated", hi: "शैक्षणिक वर्ष बदला गया" },
  "classes.insert": { en: "Class added", hi: "कक्षा जोड़ी गई" },
  "classes.update": { en: "Class updated", hi: "कक्षा बदली गई" },
  "sections.insert": { en: "Section added", hi: "सेक्शन जोड़ा गया" },
  "sections.update": { en: "Section updated", hi: "सेक्शन बदला गया" },
  "subjects.insert": { en: "Subject added", hi: "विषय जोड़ा गया" },
  "subjects.update": { en: "Subject updated", hi: "विषय बदला गया" },
  "feature_flags.insert": { en: "School setting added", hi: "स्कूल सेटिंग जोड़ी गई" },
  "feature_flags.update": { en: "School setting changed", hi: "स्कूल सेटिंग बदली गई" },
  "notification_preferences.insert": { en: "Message setting added", hi: "संदेश सेटिंग जोड़ी गई" },
  "notification_preferences.update": { en: "Message setting changed", hi: "संदेश सेटिंग बदली गई" },
  "roles.insert": { en: "Staff role added", hi: "स्टाफ़ भूमिका जोड़ी गई" },
  "roles.update": { en: "Staff role updated", hi: "स्टाफ़ भूमिका बदली गई" },
  "memberships.insert": { en: "Staff access granted", hi: "स्टाफ़ अधिकार दिया गया" },
  "memberships.update": { en: "Staff access updated", hi: "स्टाफ़ अधिकार बदला गया" },
  "students.insert": { en: "Student added", hi: "छात्र जोड़ा गया" },
  "students.update": { en: "Student record updated", hi: "छात्र रिकॉर्ड बदला गया" },
  "enrolments.insert": { en: "Student placed in class", hi: "छात्र को कक्षा में रखा गया" },
  "enrolments.update": { en: "Student placement updated", hi: "छात्र कक्षा बदलाव" },
  "guardians.insert": { en: "Parent or guardian contact added", hi: "अभिभावक संपर्क जोड़ा गया" },
  "guardians.update": { en: "Parent or guardian check updated", hi: "अभिभावक सत्यापन बदला गया" },
  "guardian_student_links.insert": { en: "Parent linked to student", hi: "अभिभावक को छात्र से जोड़ा गया" },
  "guardian_student_links.update": { en: "Parent access updated", hi: "अभिभावक पहुँच बदली गई" },
  "student_documents.insert": { en: "Student document added", hi: "छात्र दस्तावेज़ जोड़ा गया" },
  "student_documents.update": { en: "Student document updated", hi: "छात्र दस्तावेज़ बदला गया" },
  "migration_batches.insert": { en: "Import check batch recorded", hi: "आयात जाँच दर्ज हुई" },
  "migration_batches.update": { en: "Import check batch updated", hi: "आयात जाँच बदली गई" },
  "migration_merge_reviews.insert": { en: "Duplicate review opened", hi: "दोहरा रिकॉर्ड समीक्षा शुरू हुई" },
  "migration_merge_reviews.update": { en: "Duplicate review decided", hi: "दोहरा रिकॉर्ड समीक्षा पूर्ण हुई" },
};

export const AUDIT_ENTITY_LABELS: Record<string, BiText> = {
  profile: { en: "Staff account", hi: "स्टाफ़ खाता" },
  school_settings_public: { en: "School profile", hi: "स्कूल विवरण" },
  school_settings_private: { en: "Office defaults", hi: "कार्यालय सेटिंग्स" },
  schools: { en: "School", hi: "विद्यालय" },
  branches: { en: "Campus", hi: "शाखा" },
  academic_years: { en: "School year", hi: "शैक्षणिक वर्ष" },
  classes: { en: "Class", hi: "कक्षा" },
  sections: { en: "Section", hi: "सेक्शन" },
  subjects: { en: "Subject", hi: "विषय" },
  feature_flags: { en: "School setting", hi: "स्कूल सेटिंग" },
  notification_preferences: { en: "Message setting", hi: "संदेश सेटिंग" },
  roles: { en: "Staff role", hi: "स्टाफ़ भूमिका" },
  memberships: { en: "Staff access", hi: "स्टाफ़ अधिकार" },
  students: { en: "Student record", hi: "छात्र रिकॉर्ड" },
  enrolments: { en: "Class placement", hi: "कक्षा प्रविष्टि" },
  guardians: { en: "Parent or guardian", hi: "अभिभावक" },
  guardian_student_links: { en: "Parent-child access", hi: "अभिभावक-छात्र पहुँच" },
  student_documents: { en: "Student document", hi: "छात्र दस्तावेज़" },
  migration_batches: { en: "File check", hi: "फ़ाइल जाँच" },
  migration_merge_reviews: { en: "Duplicate review", hi: "दोहरा रिकॉर्ड समीक्षा" },
};

const FIELD_LABELS: Record<string, BiText> = {
  school_name: { en: "School name", hi: "स्कूल का नाम" },
  short_name: { en: "Short name", hi: "संक्षिप्त नाम" },
  domain: { en: "Website address", hi: "वेबसाइट पता" },
  village: { en: "Village", hi: "गाँव" },
  road: { en: "Road", hi: "मार्ग" },
  block_city: { en: "Block / city", hi: "ब्लॉक / शहर" },
  district: { en: "District", hi: "ज़िला" },
  state: { en: "State", hi: "राज्य" },
  pin_code: { en: "PIN code", hi: "पिन कोड" },
  country: { en: "Country", hi: "देश" },
  phone: { en: "Official phone", hi: "आधिकारिक फ़ोन" },
  email: { en: "Official email", hi: "आधिकारिक ईमेल" },
  office_hours: { en: "Office hours", hi: "कार्यालय समय" },
  director_name: { en: "Director name", hi: "निदेशक का नाम" },
  principal_name: { en: "Principal name", hi: "प्रधानाचार्य नाम" },
  affiliation_code: { en: "Board affiliation", hi: "बोर्ड संबद्धता" },
  udise_code: { en: "UDISE code", hi: "यूडाइस कोड" },
  academic_session: { en: "School year label", hi: "शैक्षणिक सत्र" },
  status: { en: "Status", hi: "स्थिति" },
  full_name: { en: "Full name", hi: "पूरा नाम" },
  sr_no: { en: "SR number", hi: "एसआर संख्या" },
  dob: { en: "Date of birth", hi: "जन्म तिथि" },
  gender: { en: "Gender", hi: "लिंग" },
  previous_school: { en: "Previous school", hi: "पिछला स्कूल" },
  leaving_date: { en: "Leaving date", hi: "विद्यालय छोड़ने की तिथि" },
  leaving_reason: { en: "Leaving reason", hi: "कारण" },
  enabled: { en: "On / Off setting", hi: "चालू / बंद स्थिति" },
  is_active: { en: "Active school year", hi: "सक्रिय शैक्षणिक वर्ष" },
  starts_on: { en: "Start date", hi: "प्रारंभ तिथि" },
  ends_on: { en: "End date", hi: "समाप्ति तिथि" },
  capacity: { en: "Seat capacity", hi: "सीट क्षमता" },
  name: { en: "Name", hi: "नाम" },
  code: { en: "Short code", hi: "संक्षिप्त कोड" },
  roll_no: { en: "Roll number", hi: "रोल नंबर" },
  section_id: { en: "Section", hi: "सेक्शन" },
  class_id: { en: "Class", hi: "कक्षा" },
  effective_from: { en: "Effective from", hi: "लागू होने की तिथि" },
  effective_to: { en: "Effective until", hi: "समाप्ति तिथि" },
  exit_reason: { en: "Reason", hi: "कारण" },
  verification_status: { en: "Verification state", hi: "सत्यापन स्थिति" },
  scopes: { en: "Access areas", hi: "अनुमत जानकारी" },
  revoked_at: { en: "Access ended", hi: "पहुँच समाप्त" },
  revoke_reason: { en: "Reason for ending access", hi: "पहुँच बंद करने का कारण" },
  roleCode: { en: "Assigned role", hi: "दी गई भूमिका" },
  mfaEnrollmentRequired: { en: "Two-step check required", hi: "दो-स्तरीय जाँच आवश्यक" },
  displayNameSet: { en: "Display name saved", hi: "नाम सहेजा गया" },
  mode: { en: "Setup method", hi: "सेटअप विधि" },
};

export function describeAuditAction(action: string, locale: OfficeLocale): string {
  const known = AUDIT_ACTION_LABELS[action];
  if (known) return pickText(locale, known);
  return locale === "hi" ? "स्कूल रिकॉर्ड में बदलाव हुआ" : "School record updated";
}

export function describeAuditEntity(entityType: string, locale: OfficeLocale): string {
  const known = AUDIT_ENTITY_LABELS[entityType];
  if (known) return pickText(locale, known);
  return locale === "hi" ? "स्कूल रिकॉर्ड" : "School record";
}

/**
 * Safely renders allowlisted, redacted audit metadata as plain-language items.
 * Never returns raw JSON, UUIDs, internal table names, or unknown keys!
 */
export function describeAuditDetails(
  diff: Record<string, unknown> | null | undefined,
  locale: OfficeLocale
): Array<{ label: string; value?: string }> {
  if (!diff || typeof diff !== "object") return [];
  const out: Array<{ label: string; value?: string }> = [];

  if (Array.isArray(diff.changedFields)) {
    const names = diff.changedFields
      .filter((k): k is string => typeof k === "string" && k !== "insert" && k !== "update")
      .map((k) => FIELD_LABELS[k])
      .filter((m): m is BiText => Boolean(m))
      .map((m) => pickText(locale, m));
    if (names.length > 0) {
      out.push({
        label: locale === "hi" ? "बदली गई जानकारी" : "Details updated",
        value: names.join(", "),
      });
    } else if (diff.changedFields.includes("insert")) {
      out.push({
        label: locale === "hi" ? "प्रकार" : "Change",
        value: locale === "hi" ? "नई प्रविष्टि बनाई गई" : "New item created",
      });
    }
  }

  if (typeof diff.roleCode === "string" && ROLE_LABELS[diff.roleCode]) {
    out.push({
      label: pickText(locale, FIELD_LABELS.roleCode),
      value: pickText(locale, ROLE_LABELS[diff.roleCode].name),
    });
  }
  if (typeof diff.mode === "string") {
    out.push({
      label: pickText(locale, FIELD_LABELS.mode),
      value:
        diff.mode === "link-existing"
          ? locale === "hi"
            ? "मौजूदा सत्यापित खाते से जोड़ा गया"
            : "Linked to existing verified account"
          : locale === "hi"
          ? "स्कूल निमंत्रण"
          : "School invitation",
    });
  }
  if (typeof diff.mfaEnrollmentRequired === "boolean") {
    out.push({
      label: pickText(locale, FIELD_LABELS.mfaEnrollmentRequired),
      value: diff.mfaEnrollmentRequired ? (locale === "hi" ? "हाँ" : "Yes") : locale === "hi" ? "नहीं" : "No",
    });
  }
  if (diff.before && diff.after && typeof diff.before === "object" && typeof diff.after === "object") {
    const b = diff.before as Record<string, unknown>;
    const a = diff.after as Record<string, unknown>;
    for (const key of Object.keys(FIELD_LABELS)) {
      if (key in b || key in a) {
        const bv = typeof b[key] === "string" || typeof b[key] === "number" ? String(b[key]) : locale === "hi" ? "खाली" : "Blank";
        const av = typeof a[key] === "string" || typeof a[key] === "number" ? String(a[key]) : locale === "hi" ? "खाली" : "Blank";
        out.push({ label: pickText(locale, FIELD_LABELS[key]), value: `${bv} → ${av}` });
      }
    }
  }
  return out;
}

export const IMPORT_OUTCOME_LABELS: Record<string, { label: BiText; note: BiText; tone: "good" | "warn" | "bad" | "neutral" }> = {
  CREATE: {
    label: { en: "Ready to add", hi: "जोड़ने के लिए तैयार" },
    note: { en: "Not saved yet. Passes all checks for future onboarding.", hi: "अभी सहेजा नहीं गया। सभी जाँचों में सही।" },
    tone: "good",
  },
  LINK: {
    label: { en: "Match existing", hi: "मौजूदा से मिलान" },
    note: { en: "Can be matched to an existing record later.", hi: "मौजूदा रिकॉर्ड से जोड़ा जा सकेगा।" },
    tone: "neutral",
  },
  UPDATE: {
    label: { en: "Update proposed", hi: "सुधार प्रस्तावित" },
    note: { en: "Shows changes to review later.", hi: "बाद में समीक्षा हेतु बदलाव।" },
    tone: "warn",
  },
  UNCHANGED: {
    label: { en: "Already on file", hi: "पहले से मौजूद" },
    note: { en: "Matches an existing student with the same name.", hi: "इसी नाम व प्रवेश संख्या से पहले मौजूद है।" },
    tone: "neutral",
  },
  DUPLICATE: {
    label: { en: "Repeated in file", hi: "फ़ाइल में दोहराया गया" },
    note: { en: "This admission number appears more than once in the uploaded file.", hi: "यह प्रवेश संख्या फ़ाइल में एक से अधिक बार है।" },
    tone: "warn",
  },
  CONFLICT: {
    label: { en: "Needs review", hi: "समीक्षा आवश्यक" },
    note: { en: "Admission number exists for a different student name.", hi: "यह प्रवेश संख्या किसी दूसरे नाम से दर्ज है।" },
    tone: "warn",
  },
  REJECT: {
    label: { en: "Needs fixing", hi: "सुधार आवश्यक" },
    note: { en: "Fix missing or invalid details before uploading again.", hi: "दोबारा जाँच से पहले गलत या छूटी जानकारी सुधारें।" },
    tone: "bad",
  },
  EXCLUDED: {
    label: { en: "Left out for privacy", hi: "गोपनीयता के कारण छोड़ा गया" },
    note: { en: "Private columns are ignored automatically.", hi: "निजी कॉलम स्वतः छोड़ दिए जाते हैं।" },
    tone: "neutral",
  },
};

export const CSV_COLUMN_MEANINGS: Record<string, BiText> = {
  admissionno: { en: "Admission number (kept exactly as text)", hi: "प्रवेश संख्या (ज्यों की त्यों)" },
  srno: { en: "Serial / SR number", hi: "एसआर संख्या" },
  studentname: { en: "Student full name", hi: "छात्र का पूरा नाम" },
  fathername: { en: "Father's name (unverified contact)", hi: "पिता का नाम (असत्यापित संपर्क)" },
  mothername: { en: "Mother's name (unverified contact)", hi: "माता का नाम (असत्यापित संपर्क)" },
  dateofbirth: { en: "Date of birth (YYYY-MM-DD)", hi: "जन्म तिथि (YYYY-MM-DD)" },
  dob: { en: "Date of birth (YYYY-MM-DD)", hi: "जन्म तिथि (YYYY-MM-DD)" },
  gender: { en: "Gender", hi: "लिंग" },
  mobile: { en: "Contact mobile (masked in preview)", hi: "मोबाइल नंबर (झलक में छुपा हुआ)" },
  parentmobile: { en: "Parent mobile (masked in preview)", hi: "अभिभावक मोबाइल (झलक में छुपा हुआ)" },
  email: { en: "Email (masked in preview)", hi: "ईमेल (झलक में छुपा हुआ)" },
  address: { en: "Address", hi: "पता" },
  city: { en: "City / town", hi: "शहर / कस्बा" },
  state: { en: "State", hi: "राज्य" },
  pincode: { en: "PIN code", hi: "पिन कोड" },
  classname: { en: "Class name (e.g. Class V)", hi: "कक्षा (जैसे Class V)" },
  section: { en: "Section (e.g. A)", hi: "सेक्शन (जैसे A)" },
  admissiondate: { en: "Admission date (YYYY-MM-DD)", hi: "प्रवेश तिथि (YYYY-MM-DD)" },
  rollno: { en: "Roll number", hi: "रोल नंबर" },
};

/**
 * Translates known server codes into clear, calm school-office language.
 * Unknown codes NEVER echo raw error strings or internal identifiers.
 */
export function humanizeApiError(code: string | undefined | null, locale: OfficeLocale, fallback?: string): string {
  switch (code) {
    case "AUTH_REQUIRED":
      return locale === "hi" ? "आगे बढ़ने के लिए कृपया साइन इन करें।" : "Please sign in to continue.";
    case "MFA_AAL2_REQUIRED":
      return locale === "hi" ? "आगे बढ़ने के लिए अपनी पहचान सत्यापित करें।" : "Verify your identity to continue.";
    case "FORBIDDEN":
      return locale === "hi"
        ? "आपके खाते को यह देखने या बदलने की अनुमति नहीं है।"
        : "Your account does not have access to this area.";
    case "ACCOUNT_SUSPENDED":
      return locale === "hi"
        ? "आपका खाता रोक दिया गया है। कृपया स्कूल कार्यालय से संपर्क करें।"
        : "Your account is paused. Please contact the school office.";
    case "LIVE_IMPORT_DISABLED":
      return locale === "hi"
        ? "केवल पूर्वावलोकन। यहाँ नमूना फ़ाइल जाँची जा सकती है। कोई छात्र नहीं जोड़ा जाएगा।"
        : "Preview only. You can check a sample file here. No students will be added.";
    case "EXTERNAL_DELIVERY_DISABLED":
      return locale === "hi"
        ? "परीक्षण के लिए ईमेल और व्हाट्सएप बंद हैं।"
        : "Email and WhatsApp are turned off for testing.";
    case "VERSION_CONFLICT":
      return locale === "hi"
        ? "यह रिकॉर्ड किसी और ने बदल दिया है। ताज़ा करें और दोबारा कोशिश करें।"
        : "Someone else updated this record first. Reload it and try again.";
    case "CONFLICT_DUPLICATE":
      return locale === "hi"
        ? "यह संख्या या रोल नंबर पहले से उपयोग में है।"
        : "That admission number or roll number is already in use.";
    case "CONFLICT_OVERLAP":
      return locale === "hi"
        ? "चुनी गई तिथियाँ किसी मौजूदा रिकॉर्ड से टकराती हैं।"
        : "Those dates overlap with an existing placement or access grant.";
    case "SECTION_CLASS_MISMATCH":
      return locale === "hi"
        ? "चुना गया सेक्शन इस कक्षा से जुड़ा नहीं है।"
        : "That section does not belong to the selected class.";
    case "DATE_OUTSIDE_SESSION":
      return locale === "hi"
        ? "तिथियाँ चुने गए शैक्षणिक वर्ष के भीतर होनी चाहिए।"
        : "The dates must fall inside the selected school year.";
    case "SELF_APPROVAL_PROHIBITED":
      return locale === "hi"
        ? "आप अपने प्रस्ताव को स्वयं मंज़ूर नहीं कर सकते।"
        : "Another authorised staff member must approve your request.";
    case "VALIDATION_FAILED":
      return locale === "hi"
        ? "कृपया चिह्नित जानकारी जाँचें और सुधारें।"
        : "Please check and fix the highlighted details.";
    case "CSV_TOO_LARGE":
      return locale === "hi" ? "फ़ाइल 5 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।" : "This file is larger than 5 MB. Please choose a smaller file.";
    case "EMPTY_CSV":
    case "NO_DATA_ROWS":
      return locale === "hi" ? "इस फ़ाइल में जाँचने के लिए कोई छात्र पंक्ति नहीं है।" : "This file has no student rows to check.";
    case "DUPLICATE_HEADERS":
      return locale === "hi" ? "फ़ाइल में एक ही शीर्षक दो बार है। कृपया कॉलम के नाम सुधारें।" : "Two columns share the same heading. Rename duplicates and try again.";
    case "MISSING_REQUIRED_COLUMNS":
      return locale === "hi" ? "आवश्यक कॉलम नहीं मिले: प्रवेश संख्या, छात्र का नाम, कक्षा और सेक्शन।" : "Missing required columns: Admission number, Student name, Class, and Section.";
    case "UNCLOSED_QUOTE":
    case "MALFORMED_QUOTE":
      return locale === "hi" ? "फ़ाइल के उद्धरण चिह्नों (quotes) में त्रुटि है। इसे फिर से सहेजें।" : "The file formatting has an unclosed quote. Re-save it as standard CSV and try again.";
    case "AUDIT_QUERY_FAILED":
      return locale === "hi"
        ? "अभी गतिविधि इतिहास लोड नहीं हो सका। कृपया फिर से कोशिश करें।"
        : "We could not load the activity history right now. Please try again.";
    case "QUERY_FAILED":
      return locale === "hi"
        ? "अभी यह जानकारी लोड नहीं हो सकी। कृपया फिर से कोशिश करें।"
        : "We could not load this information right now. Please try again.";
    case "NETWORK_ERROR":
      return locale === "hi" ? "सर्वर से संपर्क नहीं हो पाया। कृपया इंटरनेट जाँचकर फिर कोशिश करें।" : "Could not reach the server. Check your connection and try again.";
    default:
      if (fallback && !/[A-Z_]{4,}|table|schema|uuid|sql|rpc/i.test(fallback)) return fallback;
      return locale === "hi"
        ? "अभी यह काम पूरा नहीं हो सका। कृपया फिर से कोशिश करें।"
        : "Something went wrong while loading this information. Please try again.";
  }
}

export function roleDisplayName(code: string, locale: OfficeLocale, fallbackName?: string): string {
  const known = ROLE_LABELS[code];
  if (known) return pickText(locale, known.name);
  return fallbackName || (locale === "hi" ? "स्टाफ़ भूमिका" : "Staff role");
}

export function roleDisplaySummary(code: string, locale: OfficeLocale, fallbackDesc?: string | null): string {
  const known = ROLE_LABELS[code];
  if (known) return pickText(locale, known.summary);
  return fallbackDesc || (locale === "hi" ? "अनुमत स्कूल कार्यों तक पहुँच।" : "Access to assigned school tasks.");
}

export function permissionDisplay(code: string): PermissionDisplayMeta {
  return (
    PERMISSION_LABELS[code] || {
      group: "admin",
      label: { en: "Additional school action", hi: "अतिरिक्त स्कूल कार्य" },
    }
  );
}
