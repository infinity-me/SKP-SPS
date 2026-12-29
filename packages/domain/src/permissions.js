'use strict';

/**
 * Authoritative 22-role, action-based, resource-scoped RBAC catalogue for SKP School OS 2.0.
 * Shared across web app, API guards, institution bootstrap, and tests.
 * Zero DB / HTTP / framework dependencies.
 */

const ROLE_CATALOG = Object.freeze([
  { code: 'admin', name: 'School Administrator', description: 'Operational system configuration and delegated account lifecycle; no routine health/counselling override' },
  { code: 'it_admin', name: 'IT Administrator', description: 'Account lifecycle, MFA policy, and technical health without routine private student access' },
  { code: 'principal', name: 'Principal', description: 'Academic oversight, approvals, publications, and institutional reporting' },
  { code: 'director', name: 'Director', description: 'Executive oversight, final financial destination approval, and institutional governance' },
  { code: 'accountant', name: 'Accountant', description: 'Bank reconciliation, ledger review, period close, and fee plan drafting' },
  { code: 'cashier', name: 'Cashier', description: 'Counter payment collection and claim verification (no self-approval)' },
  { code: 'receptionist', name: 'Receptionist', description: 'Front-desk enquiries, visitor log, and initial admission intake' },
  { code: 'admissions', name: 'Admissions Officer', description: 'Admission application review, seat quotas, offers, and approved enrolment conversion' },
  { code: 'academic_coordinator', name: 'Academic Coordinator', description: 'Timetables, exam review, marks moderation, and publication' },
  { code: 'teacher', name: 'Teacher', description: 'Assigned class attendance, homework, and marks entry' },
  { code: 'student', name: 'Student', description: 'Self-service access to own published academic records' },
  { code: 'guardian', name: 'Parent / Guardian', description: 'Scoped access strictly to verified, active linked children' },
  { code: 'hr', name: 'HR Officer', description: 'Faculty/staff recruitment, employee records, leave, and payroll drafting' },
  { code: 'librarian', name: 'Librarian', description: 'Library catalogue, copy tracking, and loans' },
  { code: 'transport_manager', name: 'Transport Manager', description: 'Vehicles, routes, stops, and trip rosters' },
  { code: 'nurse', name: 'School Nurse', description: 'Restricted medical visit records and emergency contact care' },
  { code: 'counsellor', name: 'Counsellor', description: 'Restricted counselling records excluded from general analytics' },
  { code: 'warden', name: 'Hostel Warden', description: 'Hostel rooms, roll-call, and incident logging' },
  { code: 'driver', name: 'Driver', description: 'Assigned trip roster and attendance confirmation only' },
  { code: 'guard', name: 'Security Guard', description: 'Gate entry/exit and visitor check-in only' },
  { code: 'cms_editor', name: 'CMS Editor', description: 'Draft public website content, notices, calendar, and bot answers' },
  { code: 'cms_publisher', name: 'CMS Publisher', description: 'Review and publish approved public CMS content and bot answers' },
]);

const PERMISSION_CATALOG = Object.freeze([
  // Students & Registry
  { code: 'students.read', description: 'Read student registry records within school/class scope' },
  { code: 'students.read_own', description: 'Read own student record' },
  { code: 'students.read_linked', description: 'Read explicitly linked child records per guardian scope' },
  { code: 'students.create', description: 'Create new student records (e.g., approved enrolment)' },
  { code: 'students.update', description: 'Update permitted student demographic fields' },
  { code: 'students.archive', description: 'Withdraw, graduate, transfer, or archive student records' },
  { code: 'students.export', description: 'Export masked student records with audit logging' },
  { code: 'records.read_all', description: 'Read school-wide registry records (compatibility alias)' },
  { code: 'records.write_registry', description: 'Enrol, correct, promote, and stage migrations (compatibility alias)' },
  { code: 'guardians.verify', description: 'Verify and manage guardian-student link scopes and expiry' },

  // Attendance
  { code: 'attendance.read', description: 'Read attendance registers within scope' },
  { code: 'attendance.mark', description: 'Mark draft attendance for assigned class/date' },
  { code: 'attendance.finalise', description: 'Finalise assigned attendance registers' },
  { code: 'attendance.correct', description: 'Correct finalised attendance with mandatory reason & audit' },

  // Finance & Manual Payment Verification
  { code: 'fees.read', description: 'Read fee plans, invoices, and payment status within scope' },
  { code: 'fees.generate', description: 'Generate draft fee invoices from approved plans' },
  { code: 'fees.collect', description: 'Record counter receipts and bank credit imports' },
  { code: 'fees.verify', description: 'Verify submitted bank-transfer payment claims (maker-checker)' },
  { code: 'fees.refund', description: 'Request or approve fee refunds (distinct approver)' },
  { code: 'fees.reverse', description: 'Propose or approve payment reversals with reason' },
  { code: 'fees.close_period', description: 'Close accounting period with opening/closing reconciliation' },
  { code: 'finance.plan.manage', description: 'Draft and manage fee plans (compatibility alias)' },
  { code: 'finance.claim.review', description: 'Review payment claims & bank credits (compatibility alias)' },
  { code: 'finance.destination.change', description: 'Propose school bank/UPI receiving destination changes' },
  { code: 'finance.destination.approve', description: 'Independently approve bank/UPI destination changes (distinct actor)' },

  // Results & Examinations
  { code: 'results.read', description: 'Read published exam results within scope' },
  { code: 'results.enter', description: 'Enter draft marks for assigned section/subject' },
  { code: 'results.review', description: 'Moderate and review submitted marks' },
  { code: 'results.publish', description: 'Lock and publish approved exam report snapshots' },
  { code: 'results.correct', description: 'Issue revised post-publication marks with audit history' },
  { code: 'marks.publish', description: 'Lock and publish exam snapshots (compatibility alias)' },

  // Admissions
  { code: 'admission.review', description: 'Review admission enquiries, applications, and seat quotas' },
  { code: 'admission.decide', description: 'Issue admission offers, waitlists, or declines' },
  { code: 'admission.enrol', description: 'Convert accepted application to enrolled student once' },

  // CMS & Deterministic Assistant
  { code: 'cms.edit', description: 'Draft CMS pages, notices, calendar, media, and bot answers' },
  { code: 'cms.review', description: 'Review draft CMS pages and bot answers before publication' },
  { code: 'cms.publish', description: 'Publish approved public pages, notices, calendar, and bot answers' },

  // Administration, Identity & Audit
  { code: 'settings.manage', description: 'Manage non-financial school configuration and feature flags' },
  { code: 'roles.assign', description: 'Grant, revoke, and delegate scoped role memberships' },
  { code: 'permissions.grant', description: 'Manage scoped memberships & invitations (compatibility alias)' },
  { code: 'audit.read', description: 'Read redacted append-only audit trail' },
  { code: 'reports.management', description: 'Read institutional dashboards and exception reports' },

  // Department Workspaces
  { code: 'hr.read', description: 'Read staff HR records and applications' },
  { code: 'hr.manage', description: 'Manage recruitment, employee records, leave, and payroll drafts' },
  { code: 'library.manage', description: 'Manage library catalogue, copies, and loans' },
  { code: 'transport.manage', description: 'Manage vehicles, routes, stops, and trip assignments' },
  { code: 'transport.read_assigned', description: 'Read assigned trip roster only' },
  { code: 'hostel.manage', description: 'Manage hostel rooms, roll-call, and incidents' },
  { code: 'security.gate', description: 'Manage campus gate entry and visitor logs' },
  { code: 'health.notes.read', description: 'Read restricted medical/nurse notes (no general admin override)' },
  { code: 'health.notes.write', description: 'Record restricted medical visit notes' },
  { code: 'counselling.read', description: 'Read restricted counselling notes (no general admin override)' },
  { code: 'counselling.write', description: 'Record restricted counselling notes' },

  // Phase 5: Academics, Timetable, Learning, Family Actions & Report Reissue
  { code: 'academics.timetable.manage', description: 'Configure rooms, period grids, drafts, approvals and publish timetables' },
  { code: 'academics.substitute.manage', description: 'Review teacher leave and publish time-scoped lesson substitutions' },
  { code: 'learning.manage', description: 'Manage lesson topics, plans, assignments, feedback, questions and practice quizzes' },
  { code: 'learning.submit', description: 'Submit own homework and practice quiz attempts' },
  { code: 'family.leave.request', description: 'Submit or withdraw leave requests for self or permitted linked child' },
  { code: 'family.leave.review', description: 'Review and decide student leave requests' },
  { code: 'family.consent.respond', description: 'Respond to published activity consent forms for permitted linked child' },
  { code: 'family.ptm.manage', description: 'Publish PTM slots and view scheduled bookings' },
  { code: 'family.ptm.book', description: 'Book, reschedule, or cancel PTM slots for permitted linked child' },
  { code: 'cases.family.submit', description: 'Submit help, feedback, attendance correction, or confidential grievance' },
  { code: 'cases.family.handle', description: 'Review and respond to assigned family cases and confidential grievances' },
  { code: 'reports.reissue', description: 'Approve and reissue corrected published report card revisions' },

  // Phase 6: Deterministic Assistant, Communications & Office Handoffs
  { code: 'bot.draft', description: 'Draft and edit school assistant answers and phrases' },
  { code: 'bot.approve', description: 'Review, approve, publish, withdraw and roll back assistant answers' },
  { code: 'comms.author', description: 'Draft notices, templates and scoped communication broadcasts' },
  { code: 'comms.approve', description: 'Approve, schedule or cancel broadcasts and templates (distinct approver)' },
  { code: 'comms.delivery.read', description: 'Inspect outbox status, manual queue, failures, retries and aggregate metrics' },
  { code: 'comms.preferences.manage', description: 'Manage school-wide quiet hours and communication preferences' },
  { code: 'handoffs.manage', description: 'Claim, reassign, reply, resolve and release assistant office handoffs' },
]);

/**
 * Effective Role -> Permission Code matrix.
 * Notice:
 *  - NO broad admin override for health.notes.* or counselling.*!
 *  - NO routine private student/finance read for it_admin!
 *  - NO self-approval: finance.destination.change vs finance.destination.approve are separated where appropriate
 *    AND DB constraints enforce created_by <> approved_by across ALL roles of the same actor!
 */
const ROLE_PERMISSIONS = Object.freeze({
  admin: [
    'students.read', 'students.create', 'students.update', 'students.archive', 'students.export',
    'records.read_all', 'records.write_registry', 'guardians.verify',
    'attendance.read', 'attendance.correct',
    'fees.read',
    'results.read',
    'admission.review',
    'cms.edit', 'cms.review', 'cms.publish',
    'settings.manage', 'roles.assign', 'permissions.grant', 'audit.read', 'reports.management',
    'hr.read',
    'bot.draft', 'comms.author', 'comms.delivery.read', 'comms.preferences.manage', 'handoffs.manage',
  ],
  it_admin: [
    'settings.manage', 'roles.assign', 'permissions.grant', 'audit.read',
    'comms.delivery.read', 'comms.preferences.manage',
  ],
  principal: [
    'students.read', 'records.read_all',
    'attendance.read', 'attendance.correct',
    'fees.read', 'fees.refund', 'fees.reverse', 'finance.destination.approve',
    'results.read', 'results.review', 'results.publish', 'results.correct', 'marks.publish',
    'admission.review', 'admission.decide',
    'cms.review', 'cms.publish',
    'audit.read', 'reports.management',
    'hr.read',
    'academics.timetable.manage', 'academics.substitute.manage',
    'family.leave.review', 'family.ptm.manage', 'cases.family.handle', 'reports.reissue',
    'bot.approve', 'comms.approve', 'comms.delivery.read', 'comms.preferences.manage', 'handoffs.manage',
  ],
  director: [
    'students.read', 'records.read_all',
    'attendance.read',
    'fees.read', 'fees.refund', 'fees.reverse', 'finance.destination.approve',
    'results.read',
    'admission.review', 'admission.decide',
    'audit.read', 'reports.management',
    'hr.read',
    'comms.approve', 'comms.delivery.read',
  ],
  accountant: [
    'students.read', 'fees.read', 'fees.generate', 'fees.collect', 'fees.verify',
    'fees.refund', 'fees.reverse', 'fees.close_period',
    'finance.plan.manage', 'finance.claim.review', 'finance.destination.change',
    'audit.read', 'reports.management', 'comms.author',
  ],
  cashier: [
    'students.read', 'fees.read', 'fees.collect', 'fees.verify',
    'finance.claim.review',
  ],
  receptionist: [
    'students.read', 'admission.review', 'security.gate', 'handoffs.manage',
  ],
  admissions: [
    'students.read', 'students.create', 'guardians.verify',
    'admission.review', 'admission.decide', 'admission.enrol',
    'records.write_registry', 'comms.author', 'handoffs.manage',
  ],
  academic_coordinator: [
    'students.read', 'records.read_all',
    'attendance.read', 'attendance.correct',
    'results.read', 'results.review', 'results.publish', 'results.correct', 'marks.publish',
    'reports.management',
    'academics.timetable.manage', 'academics.substitute.manage',
    'learning.manage', 'family.leave.review', 'family.ptm.manage', 'reports.reissue',
    'comms.author', 'comms.approve',
  ],
  teacher: [
    'students.read',
    'attendance.read', 'attendance.mark', 'attendance.finalise',
    'results.read', 'results.enter',
    'learning.manage', 'family.leave.review', 'family.ptm.manage', 'comms.author',
  ],
  student: [
    'students.read_own', 'attendance.read', 'results.read',
    'learning.submit', 'family.leave.request', 'cases.family.submit',
  ],
  guardian: [
    'students.read_linked', 'attendance.read', 'results.read', 'fees.read',
    'family.leave.request', 'family.consent.respond', 'family.ptm.book', 'cases.family.submit',
  ],
  hr: [
    'hr.read', 'hr.manage', 'audit.read', 'reports.management',
  ],
  librarian: [
    'students.read', 'library.manage',
  ],
  transport_manager: [
    'students.read', 'transport.manage', 'transport.read_assigned',
  ],
  nurse: [
    'students.read', 'health.notes.read', 'health.notes.write',
  ],
  counsellor: [
    'students.read', 'counselling.read', 'counselling.write',
  ],
  warden: [
    'students.read', 'hostel.manage', 'attendance.read',
  ],
  driver: [
    'transport.read_assigned',
  ],
  guard: [
    'security.gate',
  ],
  cms_editor: [
    'cms.edit', 'bot.draft', 'comms.author',
  ],
  cms_publisher: [
    'cms.edit', 'cms.review', 'cms.publish', 'bot.draft', 'bot.approve', 'comms.author', 'comms.approve',
  ],
});

/**
 * Permissions that MUST require TOTP MFA (AAL2) when invoked by authenticated staff.
 */
const MFA_REQUIRED_PERMISSIONS = Object.freeze(new Set([
  'students.export',
  'students.archive',
  'guardians.verify',
  'fees.verify',
  'fees.refund',
  'fees.reverse',
  'fees.close_period',
  'finance.destination.change',
  'finance.destination.approve',
  'results.publish',
  'results.correct',
  'marks.publish',
  'reports.reissue',
  'cases.family.handle',
  'settings.manage',
  'roles.assign',
  'permissions.grant',
  'audit.read',
  'hr.manage',
  'health.notes.read',
  'health.notes.write',
  'counselling.read',
  'counselling.write',
  'bot.approve',
  'comms.approve',
  'comms.preferences.manage',
]));

const SEPARATION_OF_DUTIES_PAIRS = Object.freeze([
  { maker: 'finance.destination.change', checker: 'finance.destination.approve', rule: 'creator !== approver across all roles' },
  { maker: 'claim.submit', checker: 'fees.verify', rule: 'submitter !== reviewer across all roles' },
  { maker: 'refund.request', checker: 'fees.refund', rule: 'requester !== approver !== bank debit recorder' },
  { maker: 'cms.edit', checker: 'cms.publish', rule: 'editorial review recommended before public publish' },
]);

module.exports = {
  ROLE_CATALOG,
  PERMISSION_CATALOG,
  ROLE_PERMISSIONS,
  MFA_REQUIRED_PERMISSIONS,
  SEPARATION_OF_DUTIES_PAIRS,
};
