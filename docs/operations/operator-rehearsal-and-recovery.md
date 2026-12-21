# Operator Rehearsal, Exception Resolution & Recovery Runbook

## 1. Safe Operating Modes

- **`dry-run` (default):** Zero DB writes, zero Storage writes, zero Auth changes, zero messages.
- **`rehearse`:** Strictly guarded by [`tools/migration/target-guard.mjs`](../../tools/migration/target-guard.mjs) — requires `--confirm-disposable=SKP_ISOLATED_REHEARSAL`, loopback target (`127.0.0.1` / `localhost`), and `ENABLE_EXTERNAL_DELIVERY=false`. Explicitly rejects `pbabwsihoffmlujgykdp`, `*.supabase.co`, `*.neon.tech`, `skpsps.in`, `*.workers.dev`, `*.onrender.com`, and `vercel.app`.
- **Hosted live import:** Out of scope for Phase 2 (`403 LIVE_IMPORT_DISABLED`).

## 2. Reproducible Synthetic Operator Exercise (Zero Real Data)

```powershell
# Local dry-run scale benchmark (500 pupils + deliberate conflict + reject + duplicate + Neon overlap)
node tools/migration/run-migration.mjs --mode=dry-run --synthetic-scale=500

# Isolated CI/local Postgres write rehearsal (interrupt group 2 -> resume -> zero-dup 2nd run)
$env:CONFIRM_DISPOSABLE_REHEARSAL = "SKP_ISOLATED_REHEARSAL"
$env:ENABLE_EXTERNAL_DELIVERY = "false"
node tools/migration/rehearse-postgres.mjs
```

**Measured local dry-run baseline (2026-12-21, Node 24):** `503` rows (`CREATE: 500`, `DUPLICATE: 1`, `CONFLICT: 1`, `REJECT: 1`, `balanced: true`, `excludedSensitiveHeaders: ["Category","Religion","AadharNo"]`, `legacyFeeReceiptsMinted: 0`), `durationMs: 61`, `peakRssMB: 49`.

## 3. Exception Resolution Procedure (8 Mutually Exclusive Labels)

1. `CREATE` — Valid new pupil ready for isolated rehearsal.
2. `LINK` — Approved cross-source link verified by office against crosswalk/identity.
3. `UPDATE` — Approved field change via verified crosswalk (reason recorded).
4. `UNCHANGED` — Already matches canonical crosswalked record.
5. `DUPLICATE` — Duplicate `AdmissionNo` inside the same file (investigate join multiplication or repeat export).
6. `CONFLICT` — Overlapping `AdmissionNo` across sources OR mismatched name/DOB. Office reviews both records side by side; **never pick the newer file automatically**.
7. `REJECT` — Missing required field, unknown class/section, ambiguous `DD/MM/YYYY` date, or malformed CSV row. Correct source sheet and re-run dry-run (fresh `planDigest` required!).
8. `EXCLUDED` — Explicitly excluded by written scope decision (plus sensitive columns dropped at parse boundary).

## 4. Failure Recovery & Rollback

1. If a rehearsal fails midway (`status = 'failed'`, `checkpoint_group = N`), inspect the failing group logs (sanitised), fix the root cause, and resume from checkpoint `N`. Crosswalk uniqueness (`source_system, source_entity, source_session, source_id`) guarantees zero duplicate students/enrolments on retry.
2. To revert an isolated rehearsal completely, restore the pre-rehearsal `pg_dump --format=custom` snapshot into a clean disposable DB (`pg_restore --exit-on-error`) — never run destructive `DELETE` cascades over unrelated tables.
3. For live hosted staging (`skp-school-os-staging`), rollback deploys strictly by promoting the previous verified Cloudflare Worker version (`cf versions list` / rollback) without altering `skpsps.in` DNS or database history.
