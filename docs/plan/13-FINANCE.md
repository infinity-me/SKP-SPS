# 13 · Finance and manual payment verification

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [03-SECURITY](03-SECURITY.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [11-MANAGEMENT](11-MANAGEMENT.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

## Worked acceptance example

Use synthetic INR amounts. Issue tuition ₹1,200 and transport ₹300. Submit ₹1,000 against tuition. Until accounts confirms the credit the outstanding amount stays ₹1,500. After confirmation tuition is ₹200 and transport ₹300. A second reviewer retrying approval receives the same receipt. A ₹550 credit can close both lines and leave ₹50 unapplied only under the approved credit policy. A refund of that ₹50 requires confirmed bank debit. Final net collection ₹1,500 and balance zero. Verify each step in the guardian ledger, cashier view and management report.

Example claim payload for a test instruction

~~~json
{"instructionId":"demo-instruction","reference":"DEMO-1001","amountPaise":100000,"transferDate":"2026-07-15","proofObjectId":null}
~~~

Return a tracking ID and submitted state. Do not accept client-supplied verified, receipt number, reviewer, school or student overrides. Review requires current claim version, a verified receiving-account credit reference and reason. Missing evidence routes to clarification. The reviewer may not change the approved payment destination.

Reconcile each close with opening balance, charges, discounts, confirmed allocations, reversing movements, credits and closing balance. Distinguish bank settlement date and school posting date. Reprint with original issue date. Avoid double subtraction when a reversal and refund represent the same economic correction.

## 9. Phase 4 • School-controlled payments and accounts

Build a direct-transfer and manual reconciliation system. Confirm the receiving account, beneficiary and permitted UPI collection arrangement with the school’s bank before activation. No auto-verification by UTR format, screenshot, deep-link return, SMS, redirect or client status. Never request bank login, card credentials, UPI PIN or OTP.

### Destination management

Provide Settings → Finance → Payment destinations. Editable fields include beneficiary, bank, account number, IFSC, UPI ID, QR, reference instructions, allowed modes, applicable branch, effective dates and help contact. Require reauthentication and distinct second-person approval. Show reviewer the old/new masked details, decoded QR destination and beneficiary. Reject inconsistent QR payloads or non-payment links. Prefer generating QR locally from the approved destination. Keep old versions immutable for existing claims. Alert authorised management on change. Include emergency disable. Show bank details only to eligible payers, with copy controls, accessible text and timestamp. Never expose secrets in CMS.

### Family and accounts workflow

1. Publish a versioned plan per class/year with tuition, transport, exam and optional fees, due dates, approved discounts, fines and waivers. Preview totals before generating invoices. Use a unique billing key so re-runs do not double-charge. Separate opening balances and credits.
2. Payer signs in or uses a restricted verified applicant session, selects child and invoices, reviews balance and allowed partial amount. Server creates an expiring payment instruction with invoice allocations, destination version, INR amount and unique reference. Mobile offers UPI intent. Desktop offers QR and bank details. Always show beneficiary confirmation guidance.
3. Payer completes transfer in the bank app and submits UTR, transaction ID where available, transfer date, amount and optional private proof. Allow legitimate banks’ reference formats. Preserve original and normalized references. Validate amount and uploads. Show “Submitted for verification. Your balance will update after the school confirms receipt.” Issue a tracking ID only.
4. Accounts queue supports pending age, amount, date, child, destination, match suggestions, missing credit, duplicate, clarification and rejected states. Compare against independently accessed bank credits or a restricted statement import. Match destination, amount, date, reference and settled status. Store a bank credit ID. Never approve an unmatched transfer. If the bank entry has no reliable reference, require documented bank confirmation and escalation. Do not ask the family to pay again while unresolved.
5. Reviewer confirms a settled credit. In one database transaction lock claim, credit and invoices, recheck permissions, outstanding amounts, unused credit and idempotency, then post payment, allocations, balanced journal entries, unique receipt, audit and outbox. Commit once. Replaying approval returns existing receipt. Failed transaction leaves everything unchanged. A claim alone cannot reduce dues.
6. Publish a printable A4 receipt with school identity, unique series, date, payer, student, session, line allocations, method, masked reference, amount, balance and issuer. Store immutable snapshot. Reprint keeps same number. Notify through portal and consented channels. If rendering or delivery fails, retry without reposting.
7. Handle split payments, one credit across invoices, sibling allocations only with verified authority, overpayment to approved credit, short payment with outstanding balance, stale instructions, delayed bank posting, duplicate evidence, dispute, withdrawal and refund. Correct posted payments via linked reversal and replacement. Refund approval and actual bank debit are separate steps. Record bank confirmation before marking refunded. Never edit or delete issued receipts.

Keep invoice states independent of claim states. Invoice states include open, partial, paid, void. Compute overdue from date and balance. Claim states include submitted, reviewing, clarification, verified, rejected, withdrawn. Only authorised transaction can mark verified. Bank credits must have unique source identity per receiving account. Duplicate reported references trigger review, never permanent blocking of the legitimate payer. Account for one credit only once. Enforce sum of allocations plus unapplied credit equals payment. Track refunds and reversals separately.

Support cash with numbered counter receipt and daily cashier close, cheque pending clearance and bounce, and bank transfer. Implement outstanding register, collection by mode, discounts, daily bank reconciliation, unallocated credits, cash handover, month close, expense vouchers, vendor payments, budgets, journal export and restricted reopening. Have the accountant approve chart of accounts, posting rules, receipt numbering and refund policy before live use.

Suggested interfaces under /api/v1

| Operation | Server responsibility |
|---|---|
| GET /me/invoices | Return only verified eligible invoices, child scoped. |
| POST /payment-instructions | Accept invoice IDs and proposed allocation, recompute all values. |
| POST /payment-claims | Accept instruction ID, reference fields and private upload ID, return tracking status. |
| POST /finance/statement-batches | Stage, parse, preview and deduplicate bank rows. |
| POST /finance/claims/{id}/decision | Require action, expected version, reason and matched credit for verification. |
| POST /finance/destinations/{id}/approve | Require independent reviewer and exact version. |
| GET /receipts/{id} | Authorise per request, generate private short-lived download. |
| POST /finance/payments/{id}/reversals | Require reason, approval and immutable references. |

Exit tests include altered amount, wrong child, wrong QR, duplicated UTR, two reviewers in parallel, partial and excess payments, retry after timeout, failed notifications, invalid proof type, refund and balanced daily ledger. Use fake credits in test only. School accounts staff must reconcile an entire trial day.
