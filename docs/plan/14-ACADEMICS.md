# 14 · Academic operations and reporting

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [10-TEACHER-APP](10-TEACHER-APP.md) · [11-MANAGEMENT](11-MANAGEMENT.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

## Configuration before term start

Academic coordinator defines year boundaries, separately versioned attendance and grading policies, working calendar, period grid, section capacity, subjects, teacher availability and promotion rules. Never assume a fixed board formula. Preview conflicts and secure approval before publication. Keep older grading rules with issued records.

| State machine | Allowed transition and control |
|---|---|
| Register | Draft → finalised → corrected revision. A correction records prior value, actor and reason. |
| Assignment | Draft → scheduled → published → closed. Reopening preserves prior submissions and feedback. |
| Submission | Draft → submitted → reviewed → returned → resubmitted. Keep each timestamp and file version. |
| Exam | Planned → scheduled → marks open → review → locked → published. Return invalid entries for correction. |
| Report | Draft → approved → released → superseded. Reissue creates a new immutable revision. |

Where weighted scoring is approved, compute sum of each earned/maximum ratio times its policy weight. Reject zero maxima, inconsistent weights and undefined exempt treatment. Round only at the policy-defined step. Test 40/50 with 40% weight and 45/50 with 60% gives 86%. Missing marks remain incomplete. Do not assign zero automatically.

A4 report includes school, session, student, class, subjects, components, maxima, obtained marks, grade, approved comments, attendance period and publication version. Repeat table headers across pages. Test long names and corrections across sessions.

## 10. Phase 5 • Teacher, student, guardian and examination workflows

Build each workflow vertically. Do not postpone family visibility until after every teacher page is built.

- Timetable. Configure working days, holidays, periods, room capacity, subject loads and unavailable teachers. Generate candidate schedules locally with constraint checks, list unresolved conflicts, allow manual edits, approve and publish a version. Teacher leave triggers substitution with time-scoped access and notifications.
- Attendance. Teacher opens assigned class and date, loads roster, marks present, absent, late or approved leave, reviews, saves bulk draft and finalises. Enforce one entry per session. Prevent double alerts. Absence events reach linked guardians only after finalisation. Corrections require reason and audit. Show denominator, holidays and missing days. Never treat unmarked as absent.
- Teaching. Lesson plan → syllabus topic → materials → assignment → target section → due date → submission or late status → teacher feedback → resubmission or close. Support files, text, rubric, question bank, practice quizzes, teacher-approved explanations and revision lists. Store assessed work privately. Reusable templates and validated spreadsheet imports reduce entry time.
- Exams. Create term and subjects, maxima, pass rules, weights, practical and theory sections, grading scale and publication roles. Schedule papers, seating and invigilation. Assigned teacher saves marks, coordinator checks incomplete/out-of-range entries, controller locks and publishes. Students see only published snapshots. Print A4 and provide private PDF. Re-evaluation creates a corrected revision preserving previous versions. Test rounding and absent/exempt cases.
- Student home. Show today's timetable, due work, latest notices, personal attendance, published results, materials, school ID, library, activities, certificates, stationery, planner, help and permitted fees. No invented rank or classmate data.
- Parent home. Child switcher with visible active child, required actions, leave, consents, PTM slots, attendance, progress, homework, fees, receipts, transport, emergency contacts, authorised incidents, feedback and confidential grievance tracking. Recheck access on every switch, export and notification. Prevent overlapping PTM bookings. Stop notifications when links expire.
- Teacher home. Classes, substitutions, unmarked sessions, submissions, exams, messages, meetings, leave and own payslips. Assignment-scoped student directory. No unrestricted chat. Track read state and communication hours.
- Year end. Validate enrolments, pending grades and balances, preview promotion, retention, withdrawal and graduation. Approve roll assignments and next-session plans. Preserve old records, document balance carry-forward and avoid duplicate invoices. Support transfers, alumni and mid-session entry.

Exit with one complete synthetic term from enrolment to attendance, homework, result publication, guardian viewing, correction and promotion. Test reassigned teachers and revoked guardian access.
