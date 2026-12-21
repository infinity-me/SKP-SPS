# 11 · Principal and management workspace

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [12-STAFF-PORTALS](12-STAFF-PORTALS.md) · [13-FINANCE](13-FINANCE.md) · [14-ACADEMICS](14-ACADEMICS.md) · [19-TESTING](19-TESTING.md)

Management is a permission-scoped workspace at /management. Default to exceptions and deadlines. Provide branch, session and date filters with explicit timezone. Attach source report, last refresh, comparison period and data quality status to every metric.

| Metric | Definition and drill-down |
|---|---|
| Active pupils | Distinct pupils with effective enrolment at cutoff. Open class totals. |
| Admissions conversion | Enrolled applications divided by eligible submitted applications in same cohort. Show exclusions. |
| Attendance coverage | Finalised expected registers divided by scheduled registers after holidays and cancellations. |
| Attendance rate | Policy-counted present entries divided by eligible finalised entries. Show treatment of late and leave. |
| Collections | Posted amounts by method and day with reversals and refunds separately visible. |
| Dues | Sum of positive outstanding invoice balances as of cutoff. Show unapplied credits separately. |
| Academic readiness | Missing marks, unpublished terms and unreviewed corrections by section. |
| Office health | Unmatched transfers, failed notices, expiring credentials and overdue grievances. |

Zero denominator means unavailable. Never infer performance from missing data. Provide approval queue with amount, requester, evidence, policy limit and history. Approve, decline with reason or return for changes. Recheck authority and document version on submit. No self-approval through role switching. Log exports and mask drill-downs. Test end-of-month boundary and delayed register submission against underlying rows.

Management home should answer what needs action today. Show actual enrolment, admissions funnel, attendance coverage, missing registers, learning gaps, staff absence, net collections, outstanding balance, unreconciled credits, budgets, expiry dates and unresolved cases. Define each metric's source, numerator, denominator, date range, freshness and drill-down permission. Example: net receipts equal posted receipts less posted reversals and refunds under the accountant-approved reporting basis. Do not count submitted claims as revenue. Allow scoped exports, configurable approval limits, delegate expiry and conflict-of-interest checks. No hardcoded charts or automatic punitive rankings.

Exit when dashboard totals reconcile to source reports and a principal can review an exception without full admin access.
