# 20 · Execution sequence and progress tracking

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [01-ARCHITECTURE](01-ARCHITECTURE.md) · [02-DATABASE](02-DATABASE.md) · [03-SECURITY](03-SECURITY.md) · [17-MIGRATION](17-MIGRATION.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

## Phase backlog

Each row is a deliverable. Split it into small testable tasks such as P4.1 destination settings, P4.2 billing, P4.3 claim submission, P4.4 bank matching, P4.5 posting and P4.6 close. Record progress in docs/plan/status.md created by the agent, preserving these specifications.

| ID | Depends on | Read | Exit evidence |
|---|---|---|---|
| P0 Audit and containment | Checkout | 00, 01, 03, 17 | Existing route inventory and local regression evidence |
| P1 Foundation | P0 | 01–04, 16, 18 | Staging login, role denial, outbox and CI |
| P2 Registry and migration | P1 | 02, 07, 09, 17 | Reconciled dry run and restore |
| P3 CMS and admissions | P2 | 05, 06, 07 | Published content and accepted applicant with pending payment |
| P4 Money | P3 | 09, 13, 16 | Verified payment, receipt and enrolment |
| P5 Academic and family web | P4 | 08–10, 14 | Full term through promotion |
| P6 Messaging | P5 | 15, 16 | Local bot, inbox, sandbox delivery or explicit disabled mode |
| P7 Departments | P6 | 11, 12 | Staff acceptance by enabled department |
| P8 Mobile | Stable P5 and P6 contracts | 04, 08–10, 12 | One Family app and one Staff app tested on both platforms |
| P9 Cutover | Approved replacement workflows | 17–19 | Reconciled production pilot and retirement approval |
| P10 Optional commercial | Accepted single-school operation | 21 | Isolation evidence before additional tenant |

P9 operational checks start in P1. A controlled web pilot may precede native releases. Keep the old system authoritative for any module that has not passed cutover. Build a minimal protected payer view in P4 before the full P5 interface. Complete admission payment tests in P4. Do not require login activation for a pupil before enrolment.

## Status template

For each task record ID, owner, dependencies, state, paths, database changes, tests with actual output summary, remaining blockers, rollback and next task. Keep an explicit list of decisions requiring school input, such as approved branding, grades, guardian policy, bank approvers, receipt series and retention. Work on unaffected tasks while waiting.

## Resume instruction

> Read 00-MASTER-PROMPT.md, this roadmap, status.md and the linked specifications for the earliest incomplete task. Verify the current checkout and test history. Implement the next workflow, run its checks, update status and continue in dependency order. Never mark a staging check complete using local-only evidence.

## P0 detailed work

## 5. Phase 0 • Contain current risks and capture parity

1. Baseline both Next builds and backend tests locally. List actual failures separately from introduced regressions. Identify deployment references, external calls, storage paths and secrets by name only. Freeze scope of live changes.
2. Disable mock fee settlement at the server and checkout. Remove public personal fee lookup by admission number. Keep public fee schedules. Disable shared-password provisioning, public admin bootstrap and any insecure identity fallback. Fail closed on missing config. Replace unauthorised reads with role, assignment and ownership checks, explicit response fields, private uploads and safe errors. Restrict origins. Disable personal AI context and outbound inference immediately.
3. Fix identity joins between auth, User and Student, including results/my and fee queries. Use a single validated current-user resolver. Align exams, student results and printables around marks, total and term during transition. Preserve missing and absent distinctions. Use real bulk attendance and a single allowed status vocabulary. Consolidate login/logout behaviour during transition.
4. Repair doubled import URL, PowerShell output path, phone precedence, CSV field mismatch and error middleware ordering. Stop writes until import dry run passes. Use the same parser for preview and import. Remove placeholders from settings, analytics, print headers, addresses and affiliation. Require school owner confirmation of official details. Never choose between Deoria, Kannauj and Indore by guessing.
5. Inventory all unfinished links, sample records, stale signup image, CTA rendering, hardcoded logs and contact recipients. Hide misleading functions. Keep verified working equivalents during migration.

Exit when synthetic smoke tests show mock settlement cannot change balances, unrelated users cannot retrieve records, secrets and hashes stay private, sample actions cannot masquerade as real and every old function has a disposition.
