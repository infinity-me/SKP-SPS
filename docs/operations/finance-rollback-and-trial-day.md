# Phase 4 Finance Rollback, Security & Accountant Trial-Day Worksheet

## 1. Secret Rotation Status & Remaining Private Check (Owner)
- **Incident History (preserved):** During the initial Phase 4 audit (`2026-12-28`), dashboard version `bdb4e40d-31ba-4d1f-a79b-59b7d7c3d61a` stored `SUPABASE_SECRET_KEY` as `plain_text`, which surfaced in `cf deploy` conflict output. Deploy `358c2609` removed it from the active Worker.
- **Completed Owner Steps (`2026-12-28`):**
  1. `[x]` Old exposed Supabase secret deleted.
  2. `[x]` Replacement Supabase secret created.
  3. `[x]` Replacement installed on `skp-school-os-staging` as encrypted **`secret_text`** (verified via `npx cf workers secrets list --worker skp-school-os-staging` both before and after deploy `e6dafc54-a409-4fef-b663-fdfba99a21b3`).
  - Exposure-window check (`app_private.audit_events >= '2026-12-28T15:00:00Z'`): **`0` events** (latest `2026-12-21T11:34:15Z`; raw HTTP/PostgREST access logs are not queryable via SQL).
- **Remaining Owner Action:**
  4. `[ ]` Refresh `/api/v1/admin/server-status` privately (with MFA AAL2) after migration `000020` (`grant_service_role_table_privileges`, applied `2026-12-29`) and confirm `serverDbReachable` flipped from `false` → **`true`** alongside:
     `serverKeyConfigured: true`, `keySlot: "secret_key"`, `privateStorageReachable: true`, `externalDeliveryEnabled: false`.
- **Future Live-Enable Secret (names only):** Before enabling live bank-transfer full-account reveal (`POST /api/v1/payment-instructions/[id]/reveal-bank`), install `FINANCE_VAULT_KEY` (and optional `FINANCE_VAULT_KEYS_JSON` for key rotation) as encrypted Worker Secrets (`secret_text`). While absent, the UI honestly disables bank-transfer instructions (`bankTransferAvailable: false`).

## 2. Live Collections Safety Lock
- On hosted staging, `ENABLE_LIVE_FINANCE` remains **unset / `false`**.
- All live collection/posting endpoints fail closed with `403 FINANCE_LIVE_DISABLED`.
- `/pay-fees` displays a clear notice that online submissions are paused and renders **zero** live QR codes or real bank details.
- External messaging remains disabled (`ENABLE_EXTERNAL_DELIVERY=false`).
- Real student data migration (`P2-G`) remains deferred (`LIVE_IMPORT_DISABLED`).

## 3. Rollback & Recovery Procedure (Zero Data Loss)
1. **Disable affected writes immediately:** keep/unset `ENABLE_LIVE_FINANCE` (`false`) on `skp-school-os-staging`.
2. **Preserve all financial records:** NEVER truncate, delete, or restore a stale database backup over committed `payments`, `payment_allocations`, `receipts`, `reversals`, `reversal_allocations`, `refunds`, `journal_entries`, `journal_lines`, `close_periods`, or `app_private.audit_events`.
3. **Roll back Worker version if needed:** restore the previous compatible Worker version (e.g. `7ea50d2b-dbd6-4461-9ec6-264e674bd403` / `9bd439ba-e30d-499b-a273-d5c3d4988814`) while preserving encrypted `SUPABASE_SECRET_KEY` and all non-secret bindings. Migration `20261229000018_phase4_finance_complete.sql` is additive and compatible with prior Phase 3 reads.
4. **Database defects:** apply reviewed forward-only repair migrations after isolated replay testing.
5. **Post-recovery reconciliation:** compare `SUM(debit_paise) - SUM(credit_paise)` on `public.journal_lines` (must equal `0`), confirm unique `receipts` serial continuity, and verify `bank_credits` vs `payments` (credit-once invariant).

## 4. School Owner Decision Log (Defaults Disabled Until Decided)
| Policy Item | Current Default | Decision Needed From |
|---|---|---|
| Excess payment -> unapplied credit | **Disabled** (`allow_unapplied_credit = false`) | School Owner & Accountant |
| Multi-debtor sibling allocation | **Disabled** (single debtor per instruction) | School Owner & Accountant |
| Late-fee / penalty rules | **Unconfigured** (`null`) | School Owner |
| Actual school bank / UPI destination | **None configured** on staging | Accountant proposes; Principal/Director approves |
| Receipt serial prefix per session | `SKP-REC-<YEAR>` / `SKP-CSH-<YEAR>` / `SKP-CHQ-<YEAR>` | Accountant |
| Live collections activation | **Disabled** (`ENABLE_LIVE_FINANCE=false`) | Owner + Accountant sign-off after trial day |

> **Separation of Duties Note:** The single hosted administrator (**Maurya Aman Satyendra**) cannot sign both sides of an approval (maker-checker blocks `created_by = approved_by` and `requested_by = approved_by = debit_confirmed_by`). Before live activation, the school must invite separate named staff profiles for Accountant, Cashier, and Principal/Director (each with MFA AAL2).

## 5. Printable Accountant Trial-Day Sign-Off Checklist
- [ ] Chart of accounts codes reviewed (`BANK_CLEARING`, `CASH_ON_HAND`, `ACCOUNTS_RECEIVABLE`, `UNAPPLIED_CREDIT`, `OPERATING_EXPENSE`).
- [ ] Receipt serial numbering & financial-year reset confirmed.
- [ ] Receiving bank account passbook & UPI beneficiary name independently verified by Principal/Director.
- [ ] Excess-credit handling policy signed off (keep as credit vs manual refund/resolution).
- [ ] Counter cash opening float, closing count, variance note, and distinct handover sign-off rehearsed.
- [ ] 3-person refund rule (request -> approve -> confirmed unique bank debit) rehearsed.
- [ ] Trial-day worksheet printed from `/staff/finance` → **Reports & trial-day sheet** shows **Journal imbalance = ₹0** and **Unexplained day-close variance = ₹0**.

Signatures:
- Cashier: _______________________ Date: __________
- Accountant: ____________________ Date: __________
- Principal / Director: ____________ Date: __________
