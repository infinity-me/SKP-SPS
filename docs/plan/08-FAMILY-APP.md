# 08 · One Family app • product and screen specification

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [04-DESIGN-SYSTEM](04-DESIGN-SYSTEM.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [13-FINANCE](13-FINANCE.md) · [14-ACADEMICS](14-ACADEMICS.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

## One install, two authorised experiences

Build apps/family-mobile with one app name, store listing per platform, notification registration flow, sign-in screen, navigation container and release pipeline. Do not create parent-mobile or student-mobile. Share components and data contracts with web routes /parent and /student. Separate credentials remain mandatory for different people. Session, subject and permissions come from 09.

First launch → language → sign in or activate → verified role selection only when multiple roles are granted → guardian chooses eligible child when needed → Home. Returning users restore the last authorised context after revalidation. Allow access to help before login. Request push permission only after explaining benefits.

| Tab | Student | Guardian |
|---|---|---|
| Home | Next lesson, due assignments, today's notices | Active child, absence alert, action queue and upcoming payment |
| Academics | Timetable, attendance, learning and submissions | Progress, attendance, homework overview and published reports |
| Tasks | Planner, quizzes, clubs, library | Fees, receipts, leave, consent, appointments |
| Inbox | Notices and supervised help | Messages, alerts, feedback and grievances |
| More | ID, profile, downloads, certificates and settings | Child switcher, documents, transport, approved health alerts and settings |

## Screen contracts

- Home displays subject name, section, session and last update. Show pending actions in priority order. Never invent a percentage when no sessions are recorded.
- Timetable switches day/week, showing room, teacher, substitutions and holidays. Link published lessons to resources. Attendance opens date drill-down with leave and correction request where allowed.
- Assignment list filters open, submitted, returned and late. Detail shows rubric, due time, supported files, upload progress, final submission receipt and feedback. Guardians can observe only under the approved policy.
- Report cards show term, subjects, scores, grading explanation, absence or exemption, publication version and private download. Corrected versions display a visible revision date.
- Fee list shows open, due, overdue, submitted and settled information separately. Review starts the workflow in 13. Display bank verification status and official receipt history. Expose student financial views only when expressly granted.
- Leave shows date range, reason, attachment, pending and decision states. Consent lists activity, deadline, details, decision and dated confirmation. Recheck guardian authority immediately before submit.
- PTM shows available slots, timezone, booking, reschedule and cancellation. Prevent double booking. Library shows loans and due dates. Transport shows assigned trip and freshness only.
- Help supports case category, private reply, reference, timeline and escalation. Do not expose staff personal numbers. Inbox uses authenticated deep links.
- Settings include language, notification topics, devices, account recovery, logout and clear downloads. No switch can grant additional privileges.

Phase 5 builds these responsive browser journeys. Phase 8 ships native clients using those same contracts. Deliver both roles together in each Family release. Test one app installation with a student, a guardian with two children, a revoked link, offline launch and logout followed by a different user.

## 13. Phase 8 • Mobile, resilience and optional commercial edition

Deliver responsive installable web experience first. Add React Native/Expo family and staff clients using shared contracts and stable versioned APIs. Keep student and guardian experiences separate within family app. Staff app supports attendance, substitution, homework, approvals and assigned field work. Keep bulk operations on desktop. Use secure device storage, revocable sessions, privacy-safe notifications, authenticated deep links and cache purging on logout or account change. Never bundle service secrets.

Allow selected study downloads and encrypted short-lived offline attendance drafts on authorised devices. Use operation IDs, roster version, conflict review and explicit sync status. Never silently overwrite a newer attendance register. No offline payment approvals, destination edits or publication. Test low-end Android, iOS, shared devices, intermittent network, screen readers and slow uploads. Prepare app signing, release, privacy declarations and staged updates separately.

Replace generative feature ideas with school-controlled tools: teacher-curated question bank, rule-based quiz builder, weak-topic summaries with sample counts, revision planner, timetable constraints, report templates and reviewed translations. Do not add inference later without a separate explicit decision.
