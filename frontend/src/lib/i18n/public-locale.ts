export type PublicLocale = "en" | "hi";

export const PUBLIC_LOCALE_COOKIE = "skp_public_lang";

export function normalizePublicLocale(raw: string | null | undefined): PublicLocale {
  return raw === "hi" ? "hi" : "en";
}

export function pText(locale: PublicLocale, en: string, hi: string): string {
  return locale === "hi" ? hi : en;
}

export const PUBLIC_COPY = {
  skipToMain: { en: "Skip to main content", hi: "मुख्य सामग्री पर जाएं" },
  searchLabel: { en: "Search published school content", hi: "प्रकाशित स्कूल जानकारी खोजें" },
  heroTagline: {
    en: "Focused on disciplined learning, character, and steady academic growth for families in Salempur and Deoria district.",
    hi: "सलेमपुर और देवरिया ज़िले के परिवारों के लिए अनुशासित शिक्षा, चरित्र निर्माण और निरंतर शैक्षणिक प्रगति के लिए समर्पित।",
  },
  applyNow: { en: "Apply for Admission", hi: "प्रवेश हेतु आवेदन करें" },
  admissionsEnquiry: { en: "Admissions Enquiry", hi: "प्रवेश पूछताछ" },
  bookVisit: { en: "Book a Campus Visit", hi: "कैंपस भ्रमण बुक करें" },
  enquiriesOpen: { en: "Enquiries Open", hi: "पूछताछ उपलब्ध" },
  admissionsOpen: { en: "Admissions Open", hi: "प्रवेश प्रारंभ" },
  principal: { en: "Principal", hi: "प्रधानाचार्य" },
  schoolOffice: { en: "School Office", hi: "स्कूल कार्यालय" },
  campus: { en: "Campus", hi: "परिसर" },
  notices: { en: "Notices", hi: "सूचनाएँ" },
  feeInfo: { en: "Fee Info", hi: "शुल्क जानकारी" },
  quickAdmissions: { en: "Admissions Info", hi: "प्रवेश जानकारी" },
  quickNotices: { en: "Latest Notices", hi: "ताज़ा सूचनाएँ" },
  quickFees: { en: "Fee Structure", hi: "शुल्क संरचना" },
  quickContact: { en: "Directions & Contact", hi: "दिशा व संपर्क" },
  upcomingCalendar: { en: "Upcoming Calendar", hi: "आगामी कैलेंडर" },
  viewAll: { en: "View all", hi: "सभी देखें" },
  fullCalendar: { en: "Full calendar", hi: "पूरा कैलेंडर" },
  emptyNotices: {
    en: "No published notices right now. Check back soon or contact the school office for updates.",
    hi: "अभी कोई प्रकाशित सूचना नहीं है। कृपया शीघ्र दोबारा देखें या स्कूल कार्यालय से संपर्क करें।",
  },
  emptyCalendar: {
    en: "Upcoming school events and holidays will appear here once published by the office.",
    hi: "कार्यालय द्वारा प्रकाशित होने पर आगामी कार्यक्रम और अवकाश यहाँ दिखाई देंगे।",
  },
  aboutEyebrow: { en: "About Our School", hi: "हमारे विद्यालय के बारे में" },
  aboutHeadline: {
    en: "Committed to discipline, clarity, and student care",
    hi: "अनुशासन, स्पष्ट संवाद और विद्यार्थी देखभाल के लिए प्रतिबद्ध",
  },
  aboutBody: {
    en: "Located on Deoria Road in Manihari, Salempur, SKP Sainik Public School provides a calm, structured environment where students learn strong fundamentals, personal discipline, and respect for community.",
    hi: "देवरिया रोड, मनिहारी, सलेमपुर में स्थित SKP Sainik Public School शांत और सुव्यवस्थित वातावरण प्रदान करता है जहाँ विद्यार्थी मज़बूत आधार, आत्म-अनुशासन और सामाजिक सम्मान सीखते हैं।",
  },
  aboutBtn: { en: "About Us", hi: "हमारे बारे में" },
  principalDeskBtn: { en: "Principal's Desk", hi: "प्रधानाचार्य संदेश" },
  campusPreview: { en: "Campus Preview", hi: "परिसर झलक" },
  openGallery: { en: "Open gallery", hi: "गैलरी देखें" },
  visitOrContact: { en: "Visit or Contact Office", hi: "कार्यालय में मिलें या संपर्क करें" },
  sendEnquiry: { en: "Send an Enquiry", hi: "पूछताछ भेजें" },
  disclosuresPolicies: { en: "Disclosures & Policies", hi: "प्रकटीकरण व नीतियाँ" },
  approvedAchievements: { en: "Approved Achievements", hi: "स्वीकृत उपलब्धियाँ" },
  seeAll: { en: "See all", hi: "सभी देखें" },
  englishFallbackBanner: {
    en: "This page is shown in English.",
    hi: "यह पृष्ठ अभी अंग्रेज़ी में उपलब्ध है। हिन्दी अनुवाद प्रतीक्षित है।",
  },
  footerSchool: { en: "School", hi: "विद्यालय" },
  footerFamilies: { en: "Families & Info", hi: "परिवार व जानकारी" },
  allRights: { en: "All rights reserved.", hi: "सर्वाधिकार सुरक्षित।" },
  academicSessionPrefix: { en: "Academic session", hi: "शैक्षणिक सत्र" },
  schoolClosed: { en: "School closed", hi: "विद्यालय बंद" },
} as const;
