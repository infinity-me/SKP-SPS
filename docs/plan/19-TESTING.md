# 19 · Test matrix and release evidence

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [03-SECURITY](03-SECURITY.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [13-FINANCE](13-FINANCE.md) · [17-MIGRATION](17-MIGRATION.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md)

## Required scenarios

| ID | Exercise | Pass condition |
|---|---|---|
| T01 | Clone, install, replay migrations and build | Clean repeatable build with isolated fixtures |
| T02 | Student, unrelated parent and expired teacher request same record | Only active authorised subject can read |
| T03 | Switch sibling during delayed request | No previous child data or actions remain |
| T04 | Student logout and guardian login on same installation | Fresh context and no inherited files |
| T05 | Two applications compete for final seat | Single allocation and valid alternative status |
| T06 | Reimport identical quoted CSV and invalid section | No duplicate identity or silent default |
| T07 | Submit proof without bank credit | No balance change or official receipt |
| T08 | Two simultaneous approvals and retry | One receipt, posting and event |
| T09 | Reverse and refund | Ledger and accountant report agree |
| T10 | Offline attendance and changed roster | Conflict review, no lost entry or duplicate alert |
| T11 | Publish revised score | Old version retained, only correct version active |
| T12 | Withdraw guardian grant before queued send | No restricted message or file access |
| T13 | Duplicate WhatsApp webhook and STOP | One action, suppression enforced |
| T14 | Calendar unavailable in chatbot | No invented holiday or opening claim |
| T15 | Restore isolated database and files | Counts, balances, objects and grants match |
| T16 | CMS expiry, invalid slug and missing media | Safe fallback and real 404 |
| T17 | Hindi, keyboard, zoom and A4 | Key journeys usable without clipping |
| T18 | Change destination then attempt self-approval | Rejected, prior approved destination remains |
| T19 | End year, promote twice, reopen last report | One new placement, unchanged history |
| T20 | Both roles in one Android build and one iOS build | No separate parent/student package or build flavour |
| T21 | Separate school requests exported file from another tenant | Denied and logged |
| T22 | Disable all outbound channels | Inbox persists with no fictitious delivery |

Record test ID, commit, environment, fixture, command, expected and actual result, evidence path, date and reviewer. A skipped test remains pending. No live student data in artifacts. Unit-test calculations and policies, integrate against disposable Supabase, run Playwright web workflows and device-level native tests. Test each enabled departmental role separately.

## 15. Release gates and handoff

| Gate | Evidence required |
|---|---|
| Engineering | Clean install, lint, typecheck, database replay, policy tests, unit and integration tests, both mobile builds when applicable, production build and route smoke tests. |
| Privacy | Cross-role, cross-school, cross-child, expired links, storage and export denials tested. Approved data inventory, retention and consent process. School validates current applicable Indian privacy, education, accounting and messaging obligations with qualified advisers. |
| Finance | Two simultaneous reviews produce one receipt. Reconciliation has zero unexplained differences. Reversal, partial, duplicate and refund tests pass. |
| Reliability | Restored staging database and files, tested outage procedures, worker retries, monitored queue and documented rollback. |
| UX | Keyboard and mobile tasks, Hindi rendering, A4 page breaks, readable receipts, slow network feedback and no dead links. |
| School acceptance | Office, accountant, teacher, principal and guardian representatives complete their actual tasks. Capture dated sign-off for each enabled module. |

Prioritise by dependencies. First prove one complete path from application through enrolment, invoice, bank verification, receipt, teacher attendance and family visibility. Extend to a full term. Then replace remaining office workflows. Native apps and commercial features follow validated web workflows. Do not delay critical safety fixes until a later milestone.

At the end of each session report what changed, paths affected, migrations created, commands and outcomes, manual checks still needed, risks, rollback, and exact next task ID. Distinguish code written, locally tested, deployed and school accepted. No estimates of completion based on page counts.
