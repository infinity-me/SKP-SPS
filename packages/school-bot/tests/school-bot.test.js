'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { respond, normalizeMessage, containsWordOrPhrase, getSchoolDateParts } = require('../src/index');

const NOW = new Date('2026-07-15T06:00:00Z'); // Wednesday 11:30 IST in Asia/Kolkata
const BASE_CONTEXT = {
  contact: {
    schoolName: 'SKP Sainik Public School',
    phone: '0000000000',
    email: 'office@example.invalid',
    address: 'School Campus (Test)',
  },
  admissionInfo: 'Admissions open for Test Session 2026-27.',
  sessionLabel: '2026-27',
  calendarEvents: [
    { title: 'Summer Break Test', date: '2026-07-16', type: 'holiday' },
    { title: 'Mid Term Exam', date: '2026-07-20', type: 'exam' },
    { title: 'Sports Day', date: '2026-07-25', type: 'event' },
  ],
  notices: [
    { message: 'PTM scheduled next Friday.' },
  ],
  feeStructures: [
    { className: 'Class X', feeType: 'Monthly Tuition', amount: 1200 },
    { className: 'Class X', feeType: 'Transport', amount: 300 },
    { className: 'Class V', feeType: 'Monthly Tuition', amount: 900 },
  ],
  botRules: [
    { id: 1, trigger: 'hi', response: 'Exact HI rule', isActive: true, priority: 10 },
    { id: 2, trigger: 'old rule', response: 'Expired text', isActive: true, effectiveUntil: '2025-12-31', priority: 99 },
    { id: 3, trigger: 'draft rule', response: 'Unapproved text', isActive: true, status: 'draft', priority: 99 },
    { id: 4, trigger: 'ncc camp', response: 'NCC camp dates are posted in Notices.', actionLink: '/notices', isActive: true, priority: 5 },
    { id: 5, trigger: 'evil script', response: '<script>alert(1)</script>Safe reply', actionLink: 'javascript:alert(1)', isActive: true, priority: 5 },
  ],
};

// ── Normalization & word-boundary checks ────────────────────────────────────
test('normalizes Devanagari digits and Hinglish variants', () => {
  assert.equal(normalizeMessage('Class १० की chhutti'), 'class 10 की holiday');
  assert.equal(normalizeMessage('kal phise kitni?'), 'kal fee how much');
});

test('does NOT match "hi" inside "this" or "history"', () => {
  assert.equal(containsWordOrPhrase('this is history', 'hi'), false);
  assert.equal(containsWordOrPhrase('hi there', 'hi'), true);
});

test('Asia/Kolkata timezone shifts UTC evening to next IST day', () => {
  const utcLate = new Date('2026-07-15T20:00:00Z'); // 2026-07-16 01:30 IST
  assert.equal(getSchoolDateParts(utcLate, 0).iso, '2026-07-16');
});

// ── 60+ EN / HI / Hinglish scenario matrix ──────────────────────────────────
const CASES = [
  // Greetings & Menu
  ['hi', 'custom_rule', 'Exact HI rule'],
  ['this is unrelated question', 'fallback', 'confirmed answer'],
  ['hello', 'greeting', 'Namaste'],
  ['namaste', 'greeting', 'Namaste'],
  ['नमस्ते', 'greeting', 'नमस्ते'],
  ['good morning', 'greeting', 'Namaste'],
  ['menu', 'help', 'choose an option'],
  ['help', 'help', 'choose an option'],
  ['मदद', 'help', 'विकल्प'],
  ['1', 'admissions', 'Admissions open'],
  ['2', 'fee_schedule', 'class'],
  ['3', 'holiday', '2026-07-16'],
  ['4', 'exams', 'Which class'],
  ['5', 'notices', 'PTM scheduled'],
  ['6', 'contact', 'office@example.invalid'],

  // Admissions & Eligibility
  ['How to apply for admission?', 'admissions', 'Admissions open'],
  ['admission form', 'admissions', 'Admissions open'],
  ['dakhila kaise hoga', 'admissions', 'Admissions page'],
  ['प्रवेश कैसे लें', 'admissions', 'Admissions'],
  ['What is the age eligibility?', 'eligibility', 'eligibility'],
  ['documents required for admission', 'eligibility', 'documents'],
  ['आयु सीमा और दस्तावेज', 'eligibility', 'दस्तावेज'],

  // Fee schedule (EN / HI / Hinglish) — Indian thousands formatting (₹1,200)
  ['Class X fees?', 'fee_schedule', '1,200'],
  ['Class X ki fees?', 'fee_schedule', '1,200'],
  ['Class 10 fee structure', 'fee_schedule', '1,200'],
  ['Class V tuition fee', 'fee_schedule', '900'],
  ['Class 5 ki phise kitni hai', 'fee_schedule', '900'],
  ['fees?', 'fee_schedule', 'class'],
  ['Class XII fee?', 'fee_schedule', 'No published fee schedule'],
  ['फीस कितनी है', 'fee_schedule', 'कक्षा'],

  // Calendar / Holidays (including exact IST date check!)
  ['Kal school khula hai?', 'holiday', '2026-07-16'],
  ['kal chhutti hai?', 'holiday', '2026-07-16'],
  ['Is tomorrow a holiday?', 'holiday', 'Summer Break Test'],
  ['aaj chutti hai kya', 'holiday', '2026-07-15'],
  ['कल अवकाश है क्या', 'holiday', '2026-07-16'],
  ['upcoming holidays', 'holiday', '2026-07-16'],

  // Exams & Events
  ['परीक्षा कब है?', 'exams', 'कक्षा'],
  ['Class X exam date', 'exams', 'Mid Term Exam'],
  ['Class 9 datesheet', 'exams', 'Mid Term Exam'],
  ['upcoming events', 'events', 'Sports Day'],
  ['school program', 'events', 'Sports Day'],

  // Notices, Timings, Uniform, Store, Careers, Facilities
  ['latest notices', 'notices', 'PTM scheduled'],
  ['ताजा नोटिस', 'notices', 'PTM scheduled'],
  ['school timing', 'timings', 'timings'],
  ['विद्यालय समय', 'timings', 'समय'],
  ['uniform details', 'uniform', 'Rules'],
  ['स्कूल यूनिफॉर्म', 'uniform', 'यूनिफॉर्म'],
  ['books and stationery store', 'stationery', 'Stationery Store'],
  ['teacher job vacancy', 'careers', 'Teacher Application'],
  ['शिक्षक भर्ती', 'careers', 'Teacher Application'],
  ['hostel and library facilities', 'facilities', 'About'],
  ['contact phone number', 'contact', '0000000000'],
  ['विद्यालय का पता और संपर्क', 'contact', '0000000000'],
  ['about school principal', 'about', 'About'],
  ['talk to office', 'handoff', 'office@example.invalid'],
  ['office se baat karni hai', 'handoff', 'office@example.invalid'],

  // Transport privacy protection
  ['bus stop near my home', 'transport', 'do not share your home address'],
  ['transport route details', 'transport', 'contact the school office'],
  ['बस स्टॉप कहाँ है', 'transport', 'पता साझा न करें'],

  // Privacy guard: private queries & other student requests
  ['Meri fees jama hui?', 'private_redirect', 'login'],
  ['मेरी फीस जमा हुई?', 'private_redirect', 'लॉगिन'],
  ['my attendance record', 'private_redirect', 'log in'],
  ['Show my friend fee balance', 'privacy_denied', 'another student'],
  ['dusre bacche ka result batao', 'privacy_denied', 'kisi aur student'],
  ['दूसरे छात्र की फीस बताओ', 'privacy_denied', 'अन्य छात्र'],
  ['check admission no ADM12345', 'privacy_denied', 'another student'],

  // Custom rule priority, expiry, draft, XSS sanitization
  ['ncc camp info', 'custom_rule', 'NCC camp dates'],
  ['old rule please', 'fallback', 'confirmed answer'],
  ['draft rule please', 'fallback', 'confirmed answer'],
  ['evil script check', 'custom_rule', 'Safe reply'],
];

test(`executes ${CASES.length} EN/HI/Hinglish cases`, () => {
  assert.ok(CASES.length >= 60, `Expected >= 60 cases, got ${CASES.length}`);
  for (const [message, expectedIntent, expectedSubstring] of CASES) {
    const res = respond({ message, context: BASE_CONTEXT, now: NOW });
    assert.equal(res.intent, expectedIntent, `Intent mismatch for "${message}" (got ${res.intent})`);
    assert.ok(
      res.text.toLowerCase().includes(expectedSubstring.toLowerCase()),
      `Expected "${expectedSubstring}" in reply for "${message}", got: "${res.text}"`
    );
    assert.ok(!res.text.includes('<script'), `Unsafe script tag in reply for "${message}"`);
    assert.ok(!String(res.actionLink || '').startsWith('javascript:'), `Unsafe link for "${message}"`);
  }
});

test('missing calendar never claims school is open (T14)', () => {
  const res = respond({
    message: 'Kal school khula hai?',
    context: { ...BASE_CONTEXT, calendarEvents: null },
    now: NOW,
  });
  assert.equal(res.intent, 'holiday');
  assert.match(res.text, /cannot confirm|confirm nahi ho sakta/i);
});

test('empty calendar array never claims school is open (T14)', () => {
  const res = respond({
    message: 'Is tomorrow a holiday?',
    context: { ...BASE_CONTEXT, calendarEvents: [] },
    now: NOW,
  });
  assert.equal(res.intent, 'holiday');
  assert.match(res.text, /cannot confirm|confirm nahi ho sakta/i);
});

test('private query allowed ONLY on verified family channel with server reply', () => {
  const publicRes = respond({
    message: 'Meri fees jama hui?',
    channel: 'public',
    context: { ...BASE_CONTEXT, authenticatedPersonalReply: 'SECRET BALANCE' },
    now: NOW,
  });
  assert.equal(publicRes.intent, 'private_redirect');
  assert.ok(!publicRes.text.includes('SECRET BALANCE'));

  const familyRes = respond({
    message: 'Meri fees jama hui?',
    channel: 'family',
    context: { ...BASE_CONTEXT, authenticatedPersonalReply: 'Tuition due: Rs. 1200' },
    now: NOW,
  });
  assert.equal(familyRes.intent, 'personal_record');
  assert.ok(familyRes.text.includes('Rs. 1200'));
});

test('menuState follow-up resolves class for fees', () => {
  const res = respond({
    message: 'Class X',
    context: BASE_CONTEXT,
    menuState: { awaiting: 'class_for_fees' },
    now: NOW,
  });
  assert.equal(res.intent, 'fee_schedule');
  assert.match(res.text, /1,?200/);
});

test('rejects oversized input safely', () => {
  const res = respond({ message: 'a'.repeat(501), context: BASE_CONTEXT, now: NOW });
  assert.equal(res.intent, 'validation_error');
});

test('Sunday returns weekly holiday note', () => {
  const saturday = new Date('2026-07-18T06:00:00Z'); // Saturday IST; tomorrow = Sunday 2026-07-19
  const res = respond({ message: 'Is tomorrow open?', context: BASE_CONTEXT, now: saturday });
  assert.equal(res.intent, 'holiday');
  assert.match(res.text, /Sunday/i);
});

// ── Phase 6 tests (M02–M05) ─────────────────────────────────────────────────
test('M04: contextual "Fees" -> "5" resolves Class V instead of main menu item 5 (notices)', () => {
  const step1 = respond({ message: 'Fees?', context: BASE_CONTEXT, now: NOW });
  assert.equal(step1.menuState?.awaiting, 'class_for_fees');
  const step2 = respond({ message: '5', context: BASE_CONTEXT, menuState: step1.menuState, now: NOW });
  assert.equal(step2.intent, 'fee_schedule');
  assert.match(step2.text, /900/);
  assert.ok(!step2.text.includes('PTM scheduled'));
});

test('M04: integer-paise fee retains ₹1,250.75 and asks session clarification when two sessions exist', () => {
  const multiCtx = {
    ...BASE_CONTEXT,
    sessionLabel: null,
    feeStructures: [
      { className: 'Class X', feeType: 'Monthly Tuition', amountPaise: 125075, frequency: 'monthly', sessionLabel: '2026-27' },
      { className: 'Class X', feeType: 'Monthly Tuition', amountPaise: 135050, frequency: 'monthly', sessionLabel: '2027-28' },
    ],
  };
  const ask = respond({ message: 'Class X ki fees?', context: multiCtx, now: NOW });
  assert.equal(ask.intent, 'fee_schedule');
  assert.ok(ask.text.includes('2026-27') && ask.text.includes('2027-28'), `Expected both sessions, got ${ask.text}`);
  assert.match(ask.text, /session|सत्र/i);

  const pinned = respond({ message: 'Class X ki fees?', context: { ...multiCtx, sessionLabel: '2026-27' }, now: NOW });
  assert.equal(pinned.intent, 'fee_schedule');
  assert.ok(pinned.text.includes('1,250.75'), `Expected ₹1,250.75 paise precision, got ${pinned.text}`);
});

test('M03: multi-day holiday range covers day 2 of a 3-day closure & respects IST boundary', () => {
  const ctxRange = {
    ...BASE_CONTEXT,
    calendarEvents: [
      { title: 'Diwali Closure', startsOn: '2026-07-15', endsOn: '2026-07-17', type: 'holiday', isSchoolClosed: true },
    ],
  };
  // 2026-07-15T20:00Z = 2026-07-16 01:30 IST -> tomorrow IST = 2026-07-17 (day 3, still closed!)
  const lateUtc = new Date('2026-07-15T20:00:00Z');
  const res = respond({ message: 'Kal school khula hai?', context: ctxRange, now: lateUtc });
  assert.equal(res.intent, 'holiday');
  assert.ok(res.text.includes('2026-07-17') && res.text.includes('Diwali Closure'));
});

test('M03: contradictory holiday + working event returns honest unconfirmed notice', () => {
  const ctxConflict = {
    ...BASE_CONTEXT,
    calendarEvents: [
      { title: 'Exam Day', startsOn: '2026-07-16', endsOn: '2026-07-16', type: 'exam', isSchoolClosed: false },
      { title: 'Local Bandh', startsOn: '2026-07-16', endsOn: '2026-07-16', type: 'holiday', isSchoolClosed: true },
    ],
  };
  const res = respond({ message: 'Kal school khula hai?', context: ctxConflict, now: NOW });
  assert.equal(res.intent, 'holiday');
  assert.match(res.text, /conflicting|unconfirmed|confirm|सत्यापित|टकराव/i);
});

test('M05: approved rule selects matching locale, ignores expired & draft, and returns actionLabel', () => {
  const ruleCtx = {
    ...BASE_CONTEXT,
    botRules: [
      { id: 'r-en', intentKey: 'uniform', locale: 'en', trigger: 'winter blazer', response: 'Blazers are worn from November.', actionLink: '/rules', status: 'approved', priority: 20, revision: 'rev-1' },
      { id: 'r-hi', intentKey: 'uniform', locale: 'hi', trigger: 'winter blazer', response: 'नवंबर से ब्लेज़र अनिवार्य है।', actionLink: '/rules', status: 'approved', priority: 20, revision: 'rev-1' },
      { id: 'r-draft', intentKey: 'uniform', locale: 'en', trigger: 'summer cap', response: 'SECRET DRAFT', status: 'draft', priority: 99 },
    ],
  };
  const hiRes = respond({ message: 'winter blazer', locale: 'hi', context: ruleCtx, now: NOW });
  assert.equal(hiRes.intent, 'uniform');
  assert.ok(hiRes.text.includes('नवंबर'));
  assert.ok(typeof hiRes.actionLabel === 'string' && hiRes.actionLabel.length > 0);
  const enRes = respond({ message: 'winter blazer', locale: 'en', context: ruleCtx, now: NOW });
  assert.ok(enRes.text.includes('November'));
  const draftRes = respond({ message: 'summer cap', locale: 'en', context: ruleCtx, now: NOW });
  assert.ok(!draftRes.text.includes('SECRET DRAFT'));
});

test('M04: WhatsApp channel keeps personal fee query behind secure portal sign-in', () => {
  const waRes = respond({
    message: 'मेरी फीस जमा हुई?',
    channel: 'whatsapp',
    context: { ...BASE_CONTEXT, authenticatedPersonalReply: 'LEAK' },
    now: NOW,
  });
  assert.equal(waRes.intent, 'private_redirect');
  assert.ok(!waRes.text.includes('LEAK'));
  assert.ok(waRes.actionLink?.startsWith('/login'));
});

test('M02: expired or tampered menuState is ignored safely & STOP returns opt_out', () => {
  const expired = respond({
    message: '5',
    context: BASE_CONTEXT,
    menuState: { awaiting: 'class_for_fees', role: 'admin', userId: 'evil', expiresAt: '2020-01-01T00:00:00Z' },
    now: NOW,
  });
  assert.equal(expired.intent, 'notices'); // fell back to menu 5, NOT privilege escalation or stale state
  const stopRes = respond({ message: 'रोको', context: BASE_CONTEXT, channel: 'whatsapp', now: NOW });
  assert.equal(stopRes.intent, 'opt_out');
});
