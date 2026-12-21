# Legacy Neon Read-Only Extraction Guide

## Purpose

Export approved legacy Prisma/Neon tables (`User`, `Student`, `Attendance`, `Result`, `Fee`) as an offline JSON snapshot for local reconciliation using [`tools/migration/neon-adapter.mjs`](../../tools/migration/neon-adapter.mjs).

## Hard Security Rules

- Use a **read-only** PostgreSQL role or an approved offline dump outside Git and web roots.
- **NEVER** commit raw snapshots, connection strings, or student rows.
- **NEVER** extract or migrate `User.password`, `User.googleId`, session tokens, or OAuth secrets (`neon-adapter.mjs` strips them defensively too).
- **Fee evidence warning:** Legacy `Fee.status = 'paid'` may originate from the retired mock payment flow. `neon-adapter.mjs` keeps `Fee` rows strictly as unverified reconciliation evidence and **ALWAYS** reports `receiptsMinted: 0`.
- **Marks fidelity:** Keep `missing`, `absent`, `exempt`, and numeric `0` distinct.
- **Photos:** Legacy base64/URL photos are inventoried for separate validation into private `student-documents` Storage (checksum-checked; never public permanent pupil URLs).

## Running Local Read-Only Dry-Run Comparison

```powershell
node tools/migration/run-migration.mjs `
  --mode=dry-run `
  --vidyaone-csv="C:\SKP-Restricted\vidyaone_students_2026-27.csv" `
  --neon-json="C:\SKP-Restricted\neon_snapshot_readonly.json" `
  --out-summary="C:\SKP-Restricted\reconciliation-summary.json"
```

Only share the **sanitised aggregate summary** (`counts`, `balanced`, `planDigest`, `excludedSensitiveHeaders`, `legacyFeeReceiptsMinted`). Never share raw pupil names, admission numbers, phones, emails, or rejected rows in chat or CI.
