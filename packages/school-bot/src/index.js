'use strict';

/**
 * Deterministic multilingual school chatbot engine for SKP Sainik Public School.
 * Zero external AI calls, zero remote embeddings, zero SQL execution.
 */

const MAX_MESSAGE_LENGTH = 500;
const SCHOOL_TIMEZONE = 'Asia/Kolkata';
const MENU_STATE_TTL_MS = 10 * 60 * 1000;

/**
 * Approved destination registry — enforces allowed links & human-friendly labels (never raw URLs as labels!).
 */
const APPROVED_DESTINATIONS = Object.freeze({
  '/': { en: 'Go to homepage', hinglish: 'Homepage dekhen', hi: 'होम पृष्ठ देखें' },
  '/about': { en: 'About the school', hinglish: 'School ke baare mein', hi: 'विद्यालय परिचय' },
  '/admission': { en: 'View admissions & apply', hinglish: 'Admission jaankari dekhen', hi: 'प्रवेश जानकारी देखें' },
  '/fees': { en: 'View fee schedule', hinglish: 'Fee schedule dekhen', hi: 'शुल्क विवरण देखें' },
  '/calendar': { en: 'Open school calendar', hinglish: 'School calendar dekhen', hi: 'विद्यालय कैलेंडर देखें' },
  '/notices': { en: 'Read latest notices', hinglish: 'Taaza notices dekhen', hi: 'नवीनतम सूचनाएँ देखें' },
  '/contact': { en: 'Contact school office', hinglish: 'Office se sampark karen', hi: 'कार्यालय से संपर्क करें' },
  '/rules': { en: 'View school rules & uniform', hinglish: 'Rules aur uniform dekhen', hi: 'नियम एवं यूनिफॉर्म देखें' },
  '/store': { en: 'Open stationery store', hinglish: 'Stationery store dekhen', hi: 'स्टेशनरी स्टोर देखें' },
  '/careers': { en: 'View teaching careers', hinglish: 'Careers page dekhen', hi: 'भर्ती पृष्ठ देखें' },
  '/apply-teacher': { en: 'Apply for teaching role', hinglish: 'Teacher application bhejen', hi: 'शिक्षक आवेदन करें' },
  '/login': { en: 'Sign in securely', hinglish: 'Secure login karen', hi: 'सुरक्षित लॉगिन करें' },
  '/student': { en: 'Open Family portal', hinglish: 'Family portal kholen', hi: 'परिवार पोर्टल खोलें' },
  '/parent': { en: 'Open Parent portal', hinglish: 'Parent portal kholen', hi: 'अभिभावक पोर्टल खोलें' },
  '/student/fees': { en: 'View fees & receipts', hinglish: 'Fees aur raseed dekhen', hi: 'शुल्क व रसीदें देखें' },
  '/student/results': { en: 'View published results', hinglish: 'Published results dekhen', hi: 'प्रकाशित परिणाम देखें' },
  '/visit': { en: 'Book a campus visit', hinglish: 'Campus visit book karen', hi: 'परिसर भ्रमण बुक करें' },
  '/facilities': { en: 'Explore facilities', hinglish: 'Facilities dekhen', hi: 'सुविधाएँ देखें' },
  '/gallery': { en: 'View gallery', hinglish: 'Gallery dekhen', hi: 'गैलरी देखें' },
});

const STOP_WORDS = new Set([
  'stop', 'unsubscribe', 'optout', 'opt out', 'band karo', 'message band', 'रोकें', 'रोको', 'बंद करें', 'संदेश बंद',
]);

function formatPaiseInr(paise) {
  const safe = Math.round(Number(paise));
  if (!Number.isFinite(safe)) return 'Rs. 0.00';
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const formatted = rupees.toLocaleString('en-IN');
  return p === 0 ? `${sign}₹${formatted}` : `${sign}₹${formatted}.${String(p).padStart(2, '0')}`;
}

function resolveAction(link, locale, customLabel) {
  const safeLink = sanitizeActionLink(link);
  if (!safeLink) return { actionLink: null, actionLabel: null };
  const basePath = safeLink.split('?')[0].split('#')[0];
  const entry = APPROVED_DESTINATIONS[basePath];
  if (!entry) return { actionLink: null, actionLabel: null };
  const safeCustom = customLabel ? stripUnsafeText(customLabel).slice(0, 60) : '';
  const label = safeCustom && !/^https?:\/\//i.test(safeCustom) && !safeCustom.startsWith('/')
    ? safeCustom
    : t(locale, entry);
  return { actionLink: safeLink, actionLabel: label };
}

function sanitizeMenuState(rawState, now = new Date()) {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) return null;
  const allowedAwaiting = new Set(['menu', 'class_for_fees', 'class_for_exams', 'session_for_fees', 'clarify']);
  const awaiting = typeof rawState.awaiting === 'string' && allowedAwaiting.has(rawState.awaiting) ? rawState.awaiting : null;
  if (!awaiting) return null;
  if (rawState.expiresAt) {
    const exp = new Date(String(rawState.expiresAt)).getTime();
    if (!Number.isFinite(exp) || exp < now.getTime()) return null;
  }
  const clean = { awaiting };
  if (typeof rawState.className === 'string' && rawState.className.length <= 24) clean.className = stripUnsafeText(rawState.className);
  if (Array.isArray(rawState.candidates)) {
    clean.candidates = rawState.candidates.filter((c) => typeof c === 'string' && c.length <= 32).slice(0, 3);
  }
  return clean;
}

function withReplyMeta(res, locale, now = new Date()) {
  const { actionLink, actionLabel } = resolveAction(res.actionLink, locale, res.actionLabel);
  const nextState = res.menuState
    ? { ...res.menuState, expiresAt: new Date(now.getTime() + MENU_STATE_TTL_MS).toISOString() }
    : null;
  return {
    ...res,
    actionLink,
    actionLabel,
    menuState: nextState,
  };
}

const DEVANAGARI_DIGITS = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

const HINGLISH_VARIANTS = [
  [/\b(chhutti|chutti|chuti|chutty|holliday|holydays|holidays)\b/g, 'holiday'],
  [/\b(feese|phise|phis|fiss|fees?)\b/g, 'fee'],
  [/\b(pariksha|pareeksha|pariksa|exm|examz)\b/g, 'exam'],
  [/\b(dakhila|pravesh|admision|admsn)\b/g, 'admission'],
  [/\b(sangpark|sampark|contct|cntct)\b/g, 'contact'],
  [/\b(skool|skul|schol)\b/g, 'school'],
  [/\b(khula|kula|khuli|kuli)\b/g, 'open'],
  [/\b(band|bnd)\b/g, 'closed'],
  [/\b(nambar|numbr|no\.?)\b/g, 'number'],
  [/\b(timings?|samay|waqt)\b/g, 'timing'],
  [/\b(buss?|gaadi|van)\b/g, 'bus'],
  [/\b(kitni|kitna|kitne)\b/g, 'how much'],
  [/\b(shulk|paisa|paise)\b/g, 'fee'],
  [/\b(soochana|suchna|khabar|notices)\b/g, 'notice'],
  [/\b(circulars)\b/g, 'circular'],
  [/\b(announcements)\b/g, 'announcement'],
  [/\b(parinam|natija|results)\b/g, 'result'],
  [/\b(events)\b/g, 'event'],
  [/\b(admissions)\b/g, 'admission'],
  [/\b(vacancies)\b/g, 'vacancy'],
  [/\b(jobs)\b/g, 'job'],
  [/\b(routes)\b/g, 'route'],
  [/\b(stops)\b/g, 'stop'],
  [/\b(exams)\b/g, 'exam'],
  [/\b(wardi|dress|uniforms)\b/g, 'uniform'],
  [/\b(naukri|bharti|vacancy)\b/g, 'career'],
];

const ROMAN_CLASSES = {
  nursery: 'Nursery',
  lkg: 'LKG',
  ukg: 'UKG',
  '1': 'Class I', i: 'Class I',
  '2': 'Class II', ii: 'Class II',
  '3': 'Class III', iii: 'Class III',
  '4': 'Class IV', iv: 'Class IV',
  '5': 'Class V', v: 'Class V',
  '6': 'Class VI', vi: 'Class VI',
  '7': 'Class VII', vii: 'Class VII',
  '8': 'Class VIII', viii: 'Class VIII',
  '9': 'Class IX', ix: 'Class IX',
  '10': 'Class X', x: 'Class X',
  '11': 'Class XI', xi: 'Class XI',
  '12': 'Class XII', xii: 'Class XII',
};

const INTENT_DEFINITIONS = [
  {
    intent: 'greeting',
    weight: 1.0,
    phrases: ['hi', 'hello', 'hey', 'namaste', 'namaskar', 'good morning', 'good afternoon', 'good evening', 'नमस्ते', 'नमस्कार', 'सलाम'],
    exactOnly: true,
  },
  {
    intent: 'help',
    weight: 1.0,
    phrases: ['menu', 'help', 'options', 'start', 'madad', 'मदद', 'मेनू'],
    exactOnly: true,
  },
  {
    intent: 'handoff',
    weight: 2.4,
    phrases: ['talk to office', 'speak to staff', 'human', 'support agent', 'office se baat', 'call back', 'callback', 'staff help', 'कार्यालय से बात'],
  },
  {
    intent: 'admissions',
    weight: 2.0,
    phrases: ['admission', 'admissions', 'apply', 'form', 'registration', 'enroll', 'enrolment', 'seat', 'प्रवेश', 'दाखिला', 'आवेदन'],
  },
  {
    intent: 'eligibility',
    weight: 2.3,
    phrases: ['eligibility', 'eligible', 'age limit', 'documents required', 'document list', 'criteria', 'उम्र', 'योग्यता', 'दस्तावेज'],
  },
  {
    intent: 'fee_schedule',
    weight: 2.0,
    phrases: ['fee', 'tuition', 'fee structure', 'structure', 'charges', 'fees schedule', 'how much fee', 'फीस', 'शुल्क'],
  },
  {
    intent: 'holiday',
    weight: 2.1,
    phrases: ['holiday', 'vacation', 'leave', 'break', 'school open', 'school closed', 'open tomorrow', 'closed tomorrow', 'छुट्टी', 'अवकाश', 'खुला', 'बंद'],
  },
  {
    intent: 'exams',
    weight: 2.0,
    phrases: ['exam', 'exams', 'test', 'datesheet', 'date sheet', 'schedule', 'result', 'marks', 'report card', 'परीक्षा', 'रिजल्ट', 'परिणाम', 'अंक'],
  },
  {
    intent: 'events',
    weight: 1.9,
    phrases: ['event', 'events', 'calendar', 'program', 'function', 'annual day', 'sports day', 'कार्यक्रम', 'कैलेंडर'],
  },
  {
    intent: 'timings',
    weight: 2.1,
    phrases: ['timing', 'hours', 'opening time', 'closing time', 'school time', 'schedule time', 'समय', 'टाइमिंग'],
  },
  {
    intent: 'transport',
    weight: 2.1,
    phrases: ['transport', 'bus', 'route', 'stop', 'pickup', 'drop', 'bus stop', 'बस', 'परिवहन', 'रूट', 'स्टॉप'],
  },
  {
    intent: 'uniform',
    weight: 2.1,
    phrases: ['uniform', 'blazer', 'shoe', 'shoes', 'यूनिफॉर्म', 'वर्दी', 'पोशाक'],
  },
  {
    intent: 'stationery',
    weight: 2.0,
    phrases: ['stationery', 'book', 'books', 'notebook', 'store', 'shop', 'किताब', 'कॉपी', 'स्टेशनरी', 'दुकान'],
  },
  {
    intent: 'careers',
    weight: 2.1,
    phrases: ['career', 'job', 'vacancy', 'teacher job', 'apply teacher', 'hiring', 'recruitment', 'नौकरी', 'भर्ती', 'रिक्ति'],
  },
  {
    intent: 'facilities',
    weight: 1.9,
    phrases: ['facility', 'facilities', 'lab', 'library', 'hostel', 'playground', 'campus', 'ncc', 'सुविधा', 'हॉस्टल', 'पुस्तकालय', 'प्रयोगशाला'],
  },
  {
    intent: 'notices',
    weight: 1.9,
    phrases: ['notice', 'circular', 'announcement', 'update', 'news', 'सूचना', 'नोटिस', 'परिपत्र'],
  },
  {
    intent: 'contact',
    weight: 2.0,
    phrases: ['contact', 'phone', 'mobile', 'email', 'address', 'location', 'office number', 'number', 'संपर्क', 'फोन', 'पता', 'ईमेल'],
  },
  {
    intent: 'about',
    weight: 1.8,
    phrases: ['about school', 'about skp', 'principal', 'affiliation', 'cbse', 'established', 'history', 'स्कूल के बारे', 'प्रधानाचार्य', 'इतिहास'],
  },
];

const MENU_OPTIONS = {
  '1': 'admissions',
  '2': 'fee_schedule',
  '3': 'holiday',
  '4': 'exams',
  '5': 'notices',
  '6': 'contact',
};

const OTHER_STUDENT_PATTERNS = [
  /\b(other|another|friend|friends|classmate|neighbor|neighbour|cousin|someone else'?s)\b.{0,24}\b(fee|fees|result|marks|attendance|record|details|number|phone|address|profile)\b/i,
  /\b(dusre|doosre|dost|mitra|aur kisi)\b.{0,24}\b(fee|fees|bacche|bachche|student|result|marks|attendance|record|number|pata)\b/i,
  /(दूसरे|दोस्त|किसी और).{0,24}(फीस|रिजल्ट|नंबर|उपस्थिति|पता|रिकॉर्ड)/u,
  /\badmission\s*(no|number)\s*[:#]?\s*[a-z0-9-]{4,}/i,
];

const PRIVATE_QUERY_PATTERNS = [
  /\b(my|meri|mera|mere|hamari|hamara|our|child'?s|son'?s|daughter'?s|bacche ki|bachche ki)\b.{0,24}\b(fee|fees|due|dues|balance|receipt|paid|jama|result|marks|grade|attendance|report card|leave|loan)\b/i,
  /(मेरी|मेरा|मेरे|बच्चे की|बेटे की|बेटी की).{0,24}(फीस|बकाया|रसीद|जमा|रिजल्ट|परिणाम|अंक|उपस्थिति|रिपोर्ट)/u,
  /\b(fee|fees)\s+(jama|paid|status|due|pending)\b/i,
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripUnsafeText(value) {
  return String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function sanitizeActionLink(link) {
  if (!link || typeof link !== 'string') return null;
  const trimmed = link.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function normalizeMessage(raw) {
  const safe = stripUnsafeText(raw).slice(0, MAX_MESSAGE_LENGTH);
  let text = safe.normalize('NFKC');
  text = text.replace(/[\u200B-\u200D\uFEFF]/g, '');
  text = text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d);
  text = text.toLowerCase();
  text = text.replace(/[‘’`]/g, "'").replace(/[“”]/g, '"');
  text = text.replace(/[?!.,;:()[\]{}"']/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of HINGLISH_VARIANTS) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function detectLocale(raw, fallbackLocale = 'en') {
  const text = String(raw ?? '');
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/\b(kal|aaj|parso|meri|mera|hamari|ki|ka|ke|hai|hain|kya|kab|kaise|kitni|kitna|batao|chutti|chhutti|jama|hui|nahi|khula|band|dakhila|pariksha)\b/i.test(text)) {
    return 'hinglish';
  }
  return ['en', 'hi', 'hinglish'].includes(fallbackLocale) ? fallbackLocale : 'en';
}

function getSchoolDateParts(now = new Date(), offsetDays = 0) {
  const shifted = new Date(now.getTime() + offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
  }).formatToParts(shifted);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    iso: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday,
  };
}

function extractRelativeDateOffset(normalized) {
  if (/\b(parso|day after tomorrow)\b/.test(normalized) || /परसों/u.test(normalized)) return 2;
  if (/\b(kal|tomorrow)\b/.test(normalized) || /कल/u.test(normalized)) return 1;
  if (/\b(aaj|today)\b/.test(normalized) || /आज/u.test(normalized)) return 0;
  return null;
}

function extractClass(normalized) {
  const m = normalized.match(/\b(?:class|std|grade)?\s*(nursery|lkg|ukg|10|11|12|[1-9]|xii|xi|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/);
  if (!m) return null;
  const token = m[1];
  // Avoid matching standalone pronoun "i" unless preceded by class/grade/std
  if (token === 'i' && !/\b(?:class|std|grade)\s+i\b/.test(normalized)) return null;
  return ROMAN_CLASSES[token] || null;
}

function containsWordOrPhrase(haystack, phrase) {
  const normPhrase = normalizeMessage(phrase);
  if (!normPhrase) return false;
  // For Devanagari or mixed Unicode phrases, use whitespace/boundary-safe regex
  const isAsciiWord = /^[a-z0-9\s]+$/i.test(normPhrase);
  if (isAsciiWord) {
    const re = new RegExp(`(?:^|\\s)${escapeRegex(normPhrase)}(?:$|\\s)`, 'i');
    return re.test(haystack);
  }
  const re = new RegExp(`(?:^|[\\s,.;:!?])${escapeRegex(normPhrase)}(?:$|[\\s,.;:!?])`, 'iu');
  return re.test(haystack);
}

function isRuleActive(rule, todayIso) {
  if (!rule || rule.isActive === false) return false;
  if (rule.status && rule.status !== 'approved' && rule.status !== 'published') return false;
  if (rule.effectiveFrom && rule.effectiveFrom > todayIso) return false;
  if (rule.effectiveUntil && rule.effectiveUntil < todayIso) return false;
  return true;
}

function matchBotRules(normalized, rules, todayIso, targetLocale = 'en') {
  if (!Array.isArray(rules) || rules.length === 0) return null;
  const localeRank = (rLoc) => {
    const l = String(rLoc || 'all').toLowerCase();
    if (l === targetLocale) return 3;
    if (l === 'all' || l === 'bilingual' || !rLoc) return 2;
    if (targetLocale === 'hinglish' && l === 'en') return 1;
    return 0;
  };
  const sorted = [...rules]
    .filter((r) => isRuleActive(r, todayIso))
    .filter((r) => localeRank(r.locale) > 0)
    .sort((a, b) => {
      const pDiff = (b.priority ?? 0) - (a.priority ?? 0);
      if (pDiff !== 0) return pDiff;
      return localeRank(b.locale) - localeRank(a.locale);
    });

  for (const rule of sorted) {
    const triggers = String(rule.trigger ?? '')
      .split(',')
      .map((t) => normalizeMessage(t))
      .filter(Boolean);
    if (triggers.some((trigger) => containsWordOrPhrase(normalized, trigger))) {
      return rule;
    }
  }
  return null;
}

function scoreIntents(normalized) {
  const scores = [];
  for (const def of INTENT_DEFINITIONS) {
    let score = 0;
    const seen = new Set();
    for (const phrase of def.phrases) {
      const normPhrase = normalizeMessage(phrase);
      if (!normPhrase || seen.has(normPhrase)) continue;
      seen.add(normPhrase);
      if (def.exactOnly) {
        if (normalized === normPhrase) score = Math.max(score, def.weight + 0.5);
      } else if (containsWordOrPhrase(normalized, normPhrase)) {
        const specificity = normPhrase.includes(' ') ? 0.6 : 0;
        score += def.weight + specificity;
      }
    }
    if (score > 0) scores.push({ intent: def.intent, score });
  }
  scores.sort((a, b) => b.score - a.score);
  return scores;
}

function formatContact(contact) {
  const lines = [];
  if (contact?.schoolName) lines.push(stripUnsafeText(contact.schoolName));
  if (contact?.phone) lines.push(`Phone: ${stripUnsafeText(contact.phone)}`);
  if (contact?.email) lines.push(`Email: ${stripUnsafeText(contact.email)}`);
  if (contact?.address) lines.push(`Address: ${stripUnsafeText(contact.address)}`);
  return lines.length > 0
    ? lines.join('\n')
    : 'Please contact the school office directly for official contact details.';
}

function t(locale, messages) {
  if (locale === 'hi' && messages.hi) return messages.hi;
  if (locale === 'hinglish' && messages.hinglish) return messages.hinglish;
  return messages.en;
}

function menuText(locale) {
  return t(locale, {
    en: 'Please choose an option:\n1. Admissions\n2. Fee Schedule\n3. Calendar & Holidays\n4. Exams & Results\n5. Notices & Circulars\n6. Contact School Office',
    hinglish: 'Kripya option chunen:\n1. Admissions\n2. Fee Schedule\n3. Calendar aur Chhutti\n4. Exams aur Results\n5. Notices\n6. School Office Contact',
    hi: 'कृपया विकल्प चुनें:\n1. प्रवेश (Admissions)\n2. शुल्क विवरण (Fee Schedule)\n3. कैलेंडर एवं अवकाश\n4. परीक्षा एवं परिणाम\n5. सूचनाएँ\n6. विद्यालय कार्यालय संपर्क',
  });
}

function buildCalendarReply(offset, locale, calendarEvents, now) {
  const target = getSchoolDateParts(now, offset);
  const label = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : 'that day';

  if (!Array.isArray(calendarEvents)) {
    return {
      intent: 'holiday',
      locale,
      text: t(locale, {
        en: `I cannot confirm whether the school is open on ${target.iso} (${target.weekday}) because the approved school calendar is currently unavailable. Please check the calendar page or contact the school office.`,
        hinglish: `${target.iso} (${target.weekday}) ko school khula hai ya nahi, yeh abhi confirm nahi ho sakta kyunki approved calendar uplabdh nahi hai. Kripya calendar page dekhen ya office se sampark karen.`,
        hi: `${target.iso} (${target.weekday}) को विद्यालय खुला है या नहीं, इसकी पुष्टि अभी नहीं की जा सकती क्योंकि स्वीकृत कैलेंडर उपलब्ध नहीं है। कृपया कैलेंडर पृष्ठ देखें या कार्यालय से संपर्क करें।`,
      }),
      actionLink: '/calendar',
      sourceRevision: null,
      handoffSuggested: true,
    };
  }

  const matchingEvents = calendarEvents.filter((ev) => {
    const startRaw = ev?.startsOn || ev?.date;
    if (!startRaw) return false;
    const startIso = typeof startRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startRaw)
      ? startRaw
      : getSchoolDateParts(new Date(startRaw), 0).iso;
    const endRaw = ev?.endsOn || startRaw;
    const endIso = typeof endRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endRaw)
      ? endRaw
      : getSchoolDateParts(new Date(endRaw), 0).iso;
    return startIso <= target.iso && target.iso <= endIso;
  });

  const closedMatches = matchingEvents.filter((ev) => ev.isSchoolClosed === true || String(ev.type || '').toLowerCase() === 'holiday');
  const openEventMatches = matchingEvents.filter((ev) => ev.isSchoolClosed === false && String(ev.type || '').toLowerCase() !== 'holiday');
  // Contradictory calendar facts on the same day -> report unconfirmed honestly!
  if (closedMatches.length > 0 && openEventMatches.length > 0) {
    return {
      intent: 'holiday',
      locale,
      text: t(locale, {
        en: `Published calendar entries for ${target.iso} (${target.weekday}) conflict between a closure and a scheduled event (${stripUnsafeText(closedMatches[0].title)} vs ${stripUnsafeText(openEventMatches[0].title)}). Please confirm directly with the school office.`,
        hinglish: `${target.iso} (${target.weekday}) ke liye published calendar mein chhutti aur event dono darj hain. Kripya school office se seedhe confirm karen.`,
        hi: `${target.iso} (${target.weekday}) के लिए प्रकाशित कैलेंडर में अवकाश और कार्यक्रम दोनों दर्ज हैं। कृपया विद्यालय कार्यालय से पुष्टि करें।`,
      }),
      actionLink: '/calendar',
      sourceRevision: 'calendar-conflict',
      handoffSuggested: true,
    };
  }

  const holiday = closedMatches[0];
  if (holiday) {
    return {
      intent: 'holiday',
      locale,
      text: t(locale, {
        en: `According to the published calendar, ${target.iso} (${target.weekday}) is marked as a holiday: ${stripUnsafeText(holiday.title)}.`,
        hinglish: `Published calendar ke anusar ${target.iso} (${target.weekday}) ko chhutti hai: ${stripUnsafeText(holiday.title)}.`,
        hi: `प्रकाशित कैलेंडर के अनुसार ${target.iso} (${target.weekday}) को अवकाश है: ${stripUnsafeText(holiday.title)}।`,
      }),
      actionLink: '/calendar',
      sourceRevision: 'calendar',
      handoffSuggested: false,
    };
  }

  if (target.weekday === 'Sunday') {
    return {
      intent: 'holiday',
      locale,
      text: t(locale, {
        en: `${target.iso} is a Sunday (weekly holiday). Please confirm any special event with the school office.`,
        hinglish: `${target.iso} ko Ravivar (Sunday) hai. Kisi vishesh program ke liye school office se confirm karen.`,
        hi: `${target.iso} को रविवार है (साप्ताहिक अवकाश)। किसी विशेष कार्यक्रम के लिए कार्यालय से पुष्टि करें।`,
      }),
      actionLink: '/calendar',
      sourceRevision: 'calendar',
      handoffSuggested: false,
    };
  }

  if (calendarEvents.length === 0) {
    return {
      intent: 'holiday',
      locale,
      text: t(locale, {
        en: `No approved calendar entries are published yet, so I cannot confirm whether the school is open ${label} (${target.iso}, ${target.weekday}). Please contact the school office.`,
        hinglish: `Abhi koi approved calendar publish nahi hua hai, isliye ${target.iso} (${target.weekday}) ka status confirm nahi hai. Kripya school office se sampark karen.`,
        hi: `अभी कोई स्वीकृत कैलेंडर प्रकाशित नहीं है, इसलिए ${target.iso} (${target.weekday}) की पुष्टि नहीं हो सकती। कृपया कार्यालय से संपर्क करें।`,
      }),
      actionLink: '/calendar',
      sourceRevision: null,
      handoffSuggested: true,
    };
  }

  const eventNote = matchingEvents.length > 0
    ? ` Scheduled: ${matchingEvents.map((e) => stripUnsafeText(e.title)).join(', ')}.`
    : '';
  return {
    intent: 'holiday',
    locale,
    text: t(locale, {
      en: `No holiday is listed for ${target.iso} (${target.weekday}) in the published calendar.${eventNote} For last-minute circulars, check Notices or confirm with the school office.`,
      hinglish: `Published calendar mein ${target.iso} (${target.weekday}) ko koi chhutti darj nahi hai.${eventNote} Achanak badlav ke liye Notices dekhen ya office se confirm karen.`,
      hi: `प्रकाशित कैलेंडर में ${target.iso} (${target.weekday}) को कोई अवकाश दर्ज नहीं है।${eventNote} नवीनतम सूचनाओं के लिए नोटिस देखें या कार्यालय से पुष्टि करें।`,
    }),
    actionLink: '/calendar',
    sourceRevision: 'calendar',
    handoffSuggested: false,
  };
}

/**
 * Main deterministic respond function.
 * @param {object} params
 * @param {string} params.message
 * @param {string} [params.locale]
 * @param {'public'|'family'|'whatsapp'|'staff'} [params.channel]
 * @param {object} [params.context] - Server-resolved, published-only data (and never untrusted client overrides)
 * @param {object} [params.menuState]
 * @param {Date}   [params.now]
 */
function respond({ message, locale: preferredLocale, channel = 'public', context = {}, menuState: rawMenuState = null, now = new Date() }) {
  const safeChannel = ['public', 'family', 'whatsapp', 'staff'].includes(channel) ? channel : 'public';
  const menuState = sanitizeMenuState(rawMenuState, now);
  const raw = String(message ?? '');
  if (!raw.trim()) {
    const loc = preferredLocale || 'en';
    return withReplyMeta({
      intent: 'help',
      locale: loc,
      text: menuText(loc),
      actionLink: null,
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: false,
      menuState: { awaiting: 'menu' },
    }, loc, now);
  }

  if (raw.length > MAX_MESSAGE_LENGTH) {
    const loc = detectLocale(raw.slice(0, MAX_MESSAGE_LENGTH), preferredLocale);
    return withReplyMeta({
      intent: 'validation_error',
      locale: loc,
      text: t(loc, {
        en: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
        hinglish: `Kripya apna sandesh ${MAX_MESSAGE_LENGTH} aksharon se kam rakhen.`,
        hi: `कृपया अपना संदेश ${MAX_MESSAGE_LENGTH} अक्षरों से कम रखें।`,
      }),
      actionLink: null,
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: false,
      menuState: null,
    }, loc, now);
  }

  const locale = detectLocale(raw, preferredLocale);
  const normalized = normalizeMessage(raw);
  const todayIso = getSchoolDateParts(now, 0).iso;
  const contact = context.contact || null;

  // 0. STOP / opt-out ALWAYS takes precedence (especially WhatsApp!)
  if (STOP_WORDS.has(normalized)) {
    return withReplyMeta({
      intent: 'opt_out',
      locale,
      text: t(locale, {
        en: 'You have been opted out of optional messages. Urgent school office notices remain accessible inside the Family portal. Reply START or update preferences in the portal to opt back in.',
        hinglish: 'Optional messages band kar diye gaye hain. Zaroori jaankari Family portal par uplabdh rahegi. Dobara chalu karne ke liye START likhen.',
        hi: 'वैकल्पिक संदेश बंद कर दिए गए हैं। महत्वपूर्ण सूचनाएँ परिवार पोर्टल में उपलब्ध रहेंगी। पुनः शुरू करने के लिए START लिखें।',
      }),
      actionLink: '/contact',
      sourceRevision: 'privacy-policy',
      handoffId: null,
      handoffSuggested: false,
      menuState: null,
    }, locale, now);
  }

  // 1. Privacy Guard — ALWAYS runs before FAQ rules or intents!
  if (OTHER_STUDENT_PATTERNS.some((p) => p.test(raw) || p.test(normalized))) {
    return withReplyMeta({
      intent: 'privacy_denied',
      locale,
      text: t(locale, {
        en: 'For student privacy, I cannot share records, fees, results, or contact details for another student. Please sign in to view only your own authorized records, or contact the school office.',
        hinglish: 'Student privacy ke karan main kisi aur student ke fees, result ya record share nahi kar sakta. Kripya apne account se login karen ya school office se sampark karen.',
        hi: 'छात्र गोपनीयता के कारण मैं किसी अन्य छात्र के शुल्क, परिणाम या रिकॉर्ड साझा नहीं कर सकता। कृपया अपने खाते से लॉगिन करें या विद्यालय कार्यालय से संपर्क करें।',
      }),
      actionLink: '/login',
      sourceRevision: 'privacy-policy',
      handoffId: null,
      handoffSuggested: true,
      menuState: null,
    }, locale, now);
  }

  // 2. Private personal account queries — NEVER reveal personal data in public or WhatsApp chat
  if (PRIVATE_QUERY_PATTERNS.some((p) => p.test(raw) || p.test(normalized))) {
    if (safeChannel === 'family' && context.authenticatedPersonalReply) {
      return withReplyMeta({
        intent: 'personal_record',
        locale,
        text: stripUnsafeText(context.authenticatedPersonalReply),
        actionLink: sanitizeActionLink(context.authenticatedPersonalLink || '/student'),
        sourceRevision: 'authorized-session',
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      }, locale, now);
    }
    return withReplyMeta({
      intent: 'private_redirect',
      locale,
      text: t(locale, {
        en: 'Personal fee balances, receipts, attendance, and results are only available after signing in to the secure portal. Please log in to view your authorized records.',
        hinglish: 'Aapki personal fees, raseed, attendance aur result sirf secure portal mein login karne ke baad hi dikh sakte hain. Kripya login karen.',
        hi: 'व्यक्तिगत शुल्क विवरण, रसीद, उपस्थिति और परिणाम केवल सुरक्षित पोर्टल में लॉगिन करने के बाद ही उपलब्ध हैं। कृपया लॉगिन करें।',
      }),
      actionLink: '/login',
      sourceRevision: 'privacy-policy',
      handoffId: null,
      handoffSuggested: false,
      menuState: null,
    }, locale, now);
  }

  // Explicit reset / menu always exits conversational state!
  if (['menu', 'restart', 'reset', 'help', 'मेनू', 'शुरू', 'मदद'].includes(normalized)) {
    return withReplyMeta({
      intent: 'help',
      locale,
      text: menuText(locale),
      actionLink: null,
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: false,
      menuState: { awaiting: 'menu' },
    }, locale, now);
  }

  // 3. Contextual menu-state follow-up BEFORE numeric main-menu dispatch!
  //    Ensures "Fees" -> "5" means Class V (NOT menu option 5 = Notices)!
  if (menuState?.awaiting === 'class_for_fees') {
    const cls = extractClass(normalized);
    if (cls) {
      return withReplyMeta(buildFeeScheduleReply(cls, locale, context), locale, now);
    }
  }
  if (menuState?.awaiting === 'class_for_exams') {
    const cls = extractClass(normalized);
    if (cls) {
      return withReplyMeta(buildExamReply(cls, locale, context), locale, now);
    }
  }
  if (menuState?.awaiting === 'session_for_fees' && menuState.className) {
    const sessionMatch = (Array.isArray(context.feeStructures) ? context.feeStructures : [])
      .find((f) => f.sessionLabel && normalizeMessage(f.sessionLabel).includes(normalized));
    if (sessionMatch?.sessionLabel) {
      return withReplyMeta(buildFeeScheduleReply(menuState.className, locale, { ...context, sessionLabel: sessionMatch.sessionLabel }), locale, now);
    }
  }

  // 4. Exact numeric main-menu selection (when NOT awaiting a class follow-up)
  if (MENU_OPTIONS[normalized]) {
    const chosenIntent = MENU_OPTIONS[normalized];
    return withReplyMeta(buildIntentReply(chosenIntent, '', raw, locale, context, todayIso, now, safeChannel), locale, now);
  }

  // 5. Calendar relative-date query BEFORE generic FAQ rules so authoritative closures cannot be overridden!
  const relOffset = extractRelativeDateOffset(normalized);
  if (relOffset !== null && /\b(holiday|open|closed|school|calendar|class)\b/.test(normalized)) {
    const cal = buildCalendarReply(relOffset, locale, context.calendarEvents, now);
    return withReplyMeta({ ...cal, handoffId: null, menuState: null }, locale, now);
  }

  // 6. Admin-approved BotRule overrides (locale-matched, word-boundary, never overrides privacy/closures!)
  const matchedRule = matchBotRules(normalized, context.botRules, todayIso, locale);
  if (matchedRule) {
    return withReplyMeta({
      intent: matchedRule.intentKey || 'custom_rule',
      locale,
      text: stripUnsafeText(matchedRule.response),
      actionLink: sanitizeActionLink(matchedRule.actionLink || null),
      actionLabel: matchedRule.actionLabel || null,
      sourceRevision: matchedRule.revision || (matchedRule.id ? `bot-rule-${matchedRule.id}` : 'bot-rule'),
      handoffId: null,
      handoffSuggested: false,
      menuState: null,
    }, locale, now);
  }

  // 7. Weighted intent scoring
  const scored = scoreIntents(normalized);
  if (scored.length === 0) {
    return withReplyMeta({
      intent: 'fallback',
      locale,
      text: t(locale, {
        en: 'I do not have a confirmed answer for that. Please select a topic below or contact the school office.\n\n' + menuText('en'),
        hinglish: 'Mere paas iska confirmed uttar nahi hai. Kripya neeche diye gaye vikalp chunen ya school office se sampark karen.\n\n' + menuText('hinglish'),
        hi: 'मेरे पास इसका पुष्ट उत्तर उपलब्ध नहीं है। कृपया नीचे दिए गए विकल्प चुनें या कार्यालय से संपर्क करें।\n\n' + menuText('hi'),
      }),
      actionLink: '/contact',
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: true,
      menuState: { awaiting: 'menu' },
    }, locale, now);
  }

  // Ambiguous tie / close competing scores (excluding greeting/help)
  if (
    scored.length >= 2 &&
    !['greeting', 'help', 'handoff'].includes(scored[0].intent) &&
    scored[0].score - scored[1].score < 0.35
  ) {
    return withReplyMeta({
      intent: 'clarify',
      locale,
      text: t(locale, {
        en: `Did you mean ${scored[0].intent.replace('_', ' ')} or ${scored[1].intent.replace('_', ' ')}? Please clarify so I can point you to the exact page.`,
        hinglish: `Kya aap ${scored[0].intent.replace('_', ' ')} ya ${scored[1].intent.replace('_', ' ')} ke baare mein pooch rahe hain? Kripya spasht karen.`,
        hi: `क्या आपका प्रश्न ${scored[0].intent.replace('_', ' ')} या ${scored[1].intent.replace('_', ' ')} के बारे में है? कृपया स्पष्ट करें।`,
      }),
      actionLink: null,
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: false,
      menuState: { awaiting: 'clarify', candidates: [scored[0].intent, scored[1].intent] },
    }, locale, now);
  }

  return withReplyMeta(buildIntentReply(scored[0].intent, normalized, raw, locale, context, todayIso, now, safeChannel), locale, now);
}

function buildFeeScheduleReply(className, locale, context) {
  const structures = context.feeStructures;
  const preferredSession = context.sessionLabel ? stripUnsafeText(context.sessionLabel) : null;
  if (Array.isArray(structures) && structures.length > 0) {
    if (!className) {
      return {
        intent: 'fee_schedule',
        locale,
        text: t(locale, {
          en: `Please tell me the class (e.g., Nursery, Class V, Class X) to view the published fee schedule${preferredSession ? ` for ${preferredSession}` : ''}, or visit the Fees page.`,
          hinglish: `Kripya class batayen (jaise Nursery, Class V, Class X) taaki ${preferredSession || 'current'} ka published fee schedule dikh sake, ya Fees page dekhen.`,
          hi: `कृपया कक्षा बताएँ (जैसे Nursery, Class V, Class X) ताकि ${preferredSession || 'वर्तमान'} का प्रकाशित शुल्क देखा जा सके, या Fees पृष्ठ देखें।`,
        }),
        actionLink: '/fees',
        sourceRevision: 'fee-structure',
        handoffId: null,
        handoffSuggested: false,
        menuState: { awaiting: 'class_for_fees' },
      };
    }

    const matchingByClass = structures.filter((f) => {
      const c = String(f.className || '').toLowerCase();
      return c === className.toLowerCase() || c.includes(className.toLowerCase());
    });

    if (matchingByClass.length > 0) {
      const distinctSessions = Array.from(new Set(matchingByClass.map((f) => f.sessionLabel).filter(Boolean)));
      // Ask session clarification when multiple published sessions exist and none was selected!
      if (distinctSessions.length > 1 && (!preferredSession || !distinctSessions.includes(preferredSession))) {
        return {
          intent: 'fee_schedule',
          locale,
          text: t(locale, {
            en: `Published fee schedules exist for ${className} across multiple sessions (${distinctSessions.join(', ')}). Which session would you like to check?`,
            hinglish: `${className} ke liye kai sessions (${distinctSessions.join(', ')}) ka published fee schedule hai. Aap kaun se session ka dekhna chahte hain?`,
            hi: `${className} के लिए कई सत्रों (${distinctSessions.join(', ')}) का प्रकाशित शुल्क उपलब्ध है। आप किस सत्र का विवरण देखना चाहते हैं?`,
          }),
          actionLink: '/fees',
          sourceRevision: 'fee-structure',
          handoffId: null,
          handoffSuggested: false,
          menuState: { awaiting: 'session_for_fees', className },
        };
      }

      const activeSession = distinctSessions.includes(preferredSession) ? preferredSession : (distinctSessions[0] || preferredSession || 'current published session');
      const filtered = matchingByClass.filter((f) => !f.sessionLabel || f.sessionLabel === activeSession);
      // Preserve integer paise until formatting; never sum incompatible frequencies!
      const lines = filtered.map((f) => {
        const displayAmt = f.amountPaise != null ? formatPaiseInr(f.amountPaise) : formatPaiseInr(Math.round(Number(f.amount || 0) * 100));
        const optTag = f.isOptional ? ' [Optional]' : '';
        const freqTag = f.frequency ? ` (${stripUnsafeText(f.frequency)})` : '';
        return `${stripUnsafeText(f.feeType)}${freqTag}${optTag}: ${displayAmt}`;
      });
      return {
        intent: 'fee_schedule',
        locale,
        text: t(locale, {
          en: `Published fee schedule for ${className} (${activeSession}):\n${lines.join('\n')}\nAmounts shown separately by frequency. Confirm final charges at the school office.`,
          hinglish: `${className} (${activeSession}) ka published fee schedule:\n${lines.join('\n')}\nHar frequency alag dikhai gayi hai. Antim confirmation school office se len.`,
          hi: `${className} (${activeSession}) का प्रकाशित शुल्क विवरण:\n${lines.join('\n')}\nप्रत्येक आवृत्ति अलग दर्शाई गई है। अंतिम पुष्टि विद्यालय कार्यालय से करें।`,
        }),
        actionLink: '/fees',
        sourceRevision: 'fee-structure',
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };
    }
  }
  return {
    intent: 'fee_schedule',
    locale,
    text: t(locale, {
      en: className
        ? `No published fee schedule was found for ${className}. Please check the Fees page or confirm with the school office.`
        : 'Please check the published Fee Structure page or tell me the class name to confirm.',
      hinglish: className
        ? `${className} ka published fee schedule abhi uplabdh nahi hai. Kripya Fees page dekhen ya office se confirm karen.`
        : 'Kripya Fees page dekhen ya class ka naam batayen.',
      hi: className
        ? `${className} का प्रकाशित शुल्क विवरण अभी उपलब्ध नहीं है। कृपया Fees पृष्ठ देखें या कार्यालय से पुष्टि करें।`
        : 'कृपया प्रकाशित शुल्क पृष्ठ देखें या कक्षा का नाम बताएँ।',
    }),
    actionLink: '/fees',
    sourceRevision: null,
    handoffId: null,
    handoffSuggested: true,
    menuState: className ? null : { awaiting: 'class_for_fees' },
  };
}

function buildExamReply(className, locale, context) {
  if (!className) {
    return {
      intent: 'exams',
      locale,
      text: t(locale, {
        en: 'Which class and term exam are you asking about? Published schedules appear on the Calendar and Notices pages. Personal results require login.',
        hinglish: 'Aap kis class aur term ki pariksha ke baare mein pooch rahe hain? Published schedule Calendar/Notices par milta hai. Result ke liye login karen.',
        hi: 'आप किस कक्षा और सत्र की परीक्षा के बारे में पूछ रहे हैं? प्रकाशित कार्यक्रम कैलेंडर और नोटिस पृष्ठ पर उपलब्ध है। परिणाम के लिए लॉगिन करें।',
      }),
      actionLink: '/calendar',
      sourceRevision: null,
      handoffId: null,
      handoffSuggested: false,
      menuState: { awaiting: 'class_for_exams' },
    };
  }
  const examEvents = Array.isArray(context.calendarEvents)
    ? context.calendarEvents.filter((e) => String(e.type || '').toLowerCase() === 'exam')
    : [];
  if (examEvents.length > 0) {
    const summary = examEvents.slice(0, 4).map((e) => `- ${stripUnsafeText(e.title)} (${String(e.date).slice(0, 10)})`).join('\n');
    return {
      intent: 'exams',
      locale,
      text: t(locale, {
        en: `Published exam entries (confirm class-specific dates for ${className} on Notices):\n${summary}`,
        hinglish: `Published exam dates (${className} ka datesheet Notices par confirm karen):\n${summary}`,
        hi: `प्रकाशित परीक्षा तिथियाँ (${className} की समय-सारणी नोटिस पर जांचें):\n${summary}`,
      }),
      actionLink: '/notices',
      sourceRevision: 'calendar',
      handoffId: null,
      handoffSuggested: false,
      menuState: null,
    };
  }
  return {
    intent: 'exams',
    locale,
    text: t(locale, {
      en: `No published exam timetable is currently listed for ${className}. Please check Notices or contact the school office.`,
      hinglish: `${className} ke liye abhi koi published exam datesheet uplabdh nahi hai. Kripya Notices dekhen ya office se sampark karen.`,
      hi: `${className} के लिए अभी कोई प्रकाशित परीक्षा समय-सारणी उपलब्ध नहीं है। कृपया नोटिस देखें या कार्यालय से संपर्क करें।`,
    }),
    actionLink: '/notices',
    sourceRevision: null,
    handoffId: null,
    handoffSuggested: true,
    menuState: null,
  };
}

function buildIntentReply(intent, normalized, raw, locale, context, todayIso, now, channel) {
  const contact = context.contact || null;
  switch (intent) {
    case 'greeting':
      return {
        intent,
        locale,
        text: t(locale, {
          en: `Namaste! Welcome to ${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')}.\n\n${menuText('en')}`,
          hinglish: `Namaste! ${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')} mein swagat hai.\n\n${menuText('hinglish')}`,
          hi: `नमस्ते! ${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')} में आपका स्वागत है।\n\n${menuText('hi')}`,
        }),
        actionLink: null,
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: { awaiting: 'menu' },
      };

    case 'help':
      return {
        intent,
        locale,
        text: menuText(locale),
        actionLink: null,
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: { awaiting: 'menu' },
      };

    case 'handoff':
      return {
        intent,
        locale,
        text: t(locale, {
          en: `You can reach the school office directly:\n${formatContact(contact)}`,
          hinglish: `Aap school office se seedhe sampark kar sakte hain:\n${formatContact(contact)}`,
          hi: `आप विद्यालय कार्यालय से सीधे संपर्क कर सकते हैं:\n${formatContact(contact)}`,
        }),
        actionLink: '/contact',
        sourceRevision: 'settings',
        handoffId: channel === 'public' ? null : 'handoff-requested',
        handoffSuggested: true,
        menuState: null,
      };

    case 'admissions': {
      const info = context.admissionInfo ? stripUnsafeText(context.admissionInfo) : null;
      return {
        intent,
        locale,
        text: t(locale, {
          en: info
            ? `${info}\nVisit the Admissions page for eligibility and application steps.`
            : 'Please visit the Admissions page to view current open status, eligibility, and application instructions.',
          hinglish: info
            ? `${info}\nEligibility aur application ke liye Admissions page dekhen.`
            : 'Current admission status aur aavedan ke liye Admissions page dekhen.',
          hi: info
            ? `${info}\nपात्रता एवं आवेदन प्रक्रिया के लिए Admissions पृष्ठ देखें।`
            : 'वर्तमान प्रवेश स्थिति एवं आवेदन के लिए Admissions पृष्ठ देखें।',
        }),
        actionLink: '/admission',
        sourceRevision: info ? 'admission-settings' : null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };
    }

    case 'eligibility':
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Admission eligibility, age criteria, and required documents depend on the target class and academic session. Please check the Admissions page or confirm with the office.',
          hinglish: 'Admission eligibility, umr aur zaroori documents class aur session par nirbhar karte hain. Kripya Admissions page dekhen ya office se confirm karen.',
          hi: 'प्रवेश पात्रता, आयु सीमा और आवश्यक दस्तावेज कक्षा व सत्र पर निर्भर करते हैं। कृपया Admissions पृष्ठ देखें या कार्यालय से पुष्टि करें।',
        }),
        actionLink: '/admission',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: true,
        menuState: null,
      };

    case 'fee_schedule':
      return buildFeeScheduleReply(extractClass(normalized), locale, context);

    case 'holiday': {
      const rel = extractRelativeDateOffset(normalized);
      if (rel !== null) {
        return { ...buildCalendarReply(rel, locale, context.calendarEvents, now), handoffId: null, menuState: null };
      }
      if (Array.isArray(context.calendarEvents) && context.calendarEvents.length > 0) {
        const upcoming = context.calendarEvents
          .filter((e) => String(e.date).slice(0, 10) >= todayIso)
          .slice(0, 5)
          .map((e) => `- ${stripUnsafeText(e.title)} (${String(e.date).slice(0, 10)})`);
        if (upcoming.length > 0) {
          return {
            intent,
            locale,
            text: t(locale, {
              en: `Upcoming published calendar dates:\n${upcoming.join('\n')}`,
              hinglish: `Aane wali published calendar dates:\n${upcoming.join('\n')}`,
              hi: `आगामी प्रकाशित कैलेंडर तिथियाँ:\n${upcoming.join('\n')}`,
            }),
            actionLink: '/calendar',
            sourceRevision: 'calendar',
            handoffId: null,
            handoffSuggested: false,
            menuState: null,
          };
        }
      }
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'No upcoming holidays are confirmed in the published calendar right now. Please check the Calendar page or contact the school office.',
          hinglish: 'Abhi published calendar mein koi aane wali chhutti confirm nahi hai. Kripya Calendar page dekhen ya office se sampark karen.',
          hi: 'अभी प्रकाशित कैलेंडर में कोई आगामी अवकाश पुष्ट नहीं है। कृपया कैलेंडर पृष्ठ देखें या कार्यालय से संपर्क करें।',
        }),
        actionLink: '/calendar',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: true,
        menuState: null,
      };
    }

    case 'exams':
      return buildExamReply(extractClass(normalized), locale, context);

    case 'events': {
      if (Array.isArray(context.calendarEvents) && context.calendarEvents.length > 0) {
        const upcoming = context.calendarEvents
          .filter((e) => String(e.date).slice(0, 10) >= todayIso)
          .slice(0, 5)
          .map((e) => `- ${stripUnsafeText(e.title)} (${String(e.date).slice(0, 10)})`);
        if (upcoming.length > 0) {
          return {
            intent,
            locale,
            text: t(locale, {
              en: `Upcoming school events:\n${upcoming.join('\n')}`,
              hinglish: `Aane wale school events:\n${upcoming.join('\n')}`,
              hi: `आगामी विद्यालय कार्यक्रम:\n${upcoming.join('\n')}`,
            }),
            actionLink: '/calendar',
            sourceRevision: 'calendar',
            handoffId: null,
            handoffSuggested: false,
            menuState: null,
          };
        }
      }
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Please check the Calendar page for upcoming school events.',
          hinglish: 'Aane wale events ke liye Calendar page dekhen.',
          hi: 'आगामी कार्यक्रमों के लिए कैलेंडर पृष्ठ देखें।',
        }),
        actionLink: '/calendar',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };
    }

    case 'notices': {
      if (Array.isArray(context.notices) && context.notices.length > 0) {
        const items = context.notices.slice(0, 5).map((n) => `- ${stripUnsafeText(n.message || n.title)}`);
        return {
          intent,
          locale,
          text: t(locale, {
            en: `Latest active notices:\n${items.join('\n')}`,
            hinglish: `Taaza active notices:\n${items.join('\n')}`,
            hi: `नवीनतम सक्रिय सूचनाएँ:\n${items.join('\n')}`,
          }),
          actionLink: '/notices',
          sourceRevision: 'notices',
          handoffId: null,
          handoffSuggested: false,
          menuState: null,
        };
      }
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'No active notices are published right now. Please check the Notices page later.',
          hinglish: 'Abhi koi active notice publish nahi hai. Baad mein Notices page check karen.',
          hi: 'अभी कोई सक्रिय सूचना प्रकाशित नहीं है। कृपया बाद में नोटिस पृष्ठ देखें।',
        }),
        actionLink: '/notices',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };
    }

    case 'timings':
      return {
        intent,
        locale,
        text: context.timings
          ? stripUnsafeText(context.timings)
          : t(locale, {
              en: 'Confirmed seasonal school timings are published on the Notice Board and confirmed by the school office. Please check Contact for office hours.',
              hinglish: 'Seasonal school timings Notice Board ya school office se confirm karen. Office hours ke liye Contact page dekhen.',
              hi: 'विद्यालय समय की पुष्टि नोटिस बोर्ड या कार्यालय से करें। कार्यालय समय के लिए संपर्क पृष्ठ देखें।',
            }),
        actionLink: '/contact',
        sourceRevision: context.timings ? 'settings' : null,
        handoffId: null,
        handoffSuggested: !context.timings,
        menuState: null,
      };

    case 'transport':
      // Intentionally do NOT ask for or collect a home address in public chat (15-CHATBOT.md)
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Please do not share your home address in public chat. Contact the school office to enquire about available transport routes and pickup points.',
          hinglish: 'Kripya public chat mein apna ghar ka pata na likhen. Transport routes aur bus stop ki jaankari ke liye school office se sampark karen.',
          hi: 'कृपया सार्वजनिक चैट में अपना घर का पता साझा न करें। परिवहन रूट और बस स्टॉप की जानकारी के लिए विद्यालय कार्यालय से संपर्क करें।',
        }),
        actionLink: '/contact',
        sourceRevision: 'privacy-policy',
        handoffId: null,
        handoffSuggested: true,
        menuState: null,
      };

    case 'uniform':
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Please refer to the Rules & Stationery Store pages or contact the school office for approved seasonal uniform details.',
          hinglish: 'Approved uniform jaankari ke liye Rules ya Store page dekhen, ya school office se sampark karen.',
          hi: 'स्वीकृत यूनिफॉर्म जानकारी के लिए नियम या स्टोर पृष्ठ देखें, अथवा कार्यालय से संपर्क करें।',
        }),
        actionLink: '/rules',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    case 'stationery':
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Browse available books and school supplies on the Stationery Store page.',
          hinglish: 'Kitaben aur school stationery ke liye Stationery Store page dekhen.',
          hi: 'पुस्तकों और स्टेशनरी के लिए स्टेशनरी स्टोर पृष्ठ देखें।',
        }),
        actionLink: '/store',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    case 'careers':
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'You can submit a faculty application directly on the Teacher Application page.',
          hinglish: 'Shikshak pad ke liye aavedan Teacher Application page se jama karen.',
          hi: 'शिक्षक पद के लिए आवेदन Teacher Application पृष्ठ से जमा करें।',
        }),
        actionLink: '/apply-teacher',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    case 'facilities':
      return {
        intent,
        locale,
        text: t(locale, {
          en: 'Visit the About and Gallery pages to explore verified school facilities and campus photos.',
          hinglish: 'Verified school facilities aur campus photos ke liye About aur Gallery page dekhen.',
          hi: 'विद्यालय सुविधाओं और परिसर फ़ोटो के लिए About और Gallery पृष्ठ देखें।',
        }),
        actionLink: '/about',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    case 'contact':
      return {
        intent,
        locale,
        text: formatContact(contact),
        actionLink: '/contact',
        sourceRevision: contact ? 'settings' : null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    case 'about':
      return {
        intent,
        locale,
        text: t(locale, {
          en: `Learn about ${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')}, leadership, and rules on our About and Principal's Desk pages.`,
          hinglish: `${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')} ke baare mein jaanne ke liye About aur Principal page dekhen.`,
          hi: `${stripUnsafeText(contact?.schoolName || 'SKP Sainik Public School')} के बारे में जानने के लिए About और Principal पृष्ठ देखें।`,
        }),
        actionLink: '/about',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: false,
        menuState: null,
      };

    default:
      return {
        intent: 'fallback',
        locale,
        text: menuText(locale),
        actionLink: '/contact',
        sourceRevision: null,
        handoffId: null,
        handoffSuggested: true,
        menuState: { awaiting: 'menu' },
      };
  }
}

module.exports = {
  respond,
  normalizeMessage,
  detectLocale,
  getSchoolDateParts,
  extractClass,
  matchBotRules,
  scoreIntents,
  containsWordOrPhrase,
  MAX_MESSAGE_LENGTH,
  SCHOOL_TIMEZONE,
  APPROVED_DESTINATIONS,
  formatPaiseInr,
  resolveAction,
};
