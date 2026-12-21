# Phase 2 Migration Reconciliation Report Template (Sanitised)

> **Privacy Rule:** Keep raw rows, pupil names, admission numbers, contacts, national IDs, bank references, and documents in restricted school-controlled storage **outside Git, chat, and CI artifacts**. Commit ONLY aggregate counts and sign-off status.

| Field | Value |
| :--- | :--- |
| Environment / Target | `<disposable-local | school-isolated>` |
| Mapping Version | `v2.0.0` |
| Target Schema Version | `20261221000015` |
| VIDYAOne Digest (SHA-256) | `<64-hex>` |
| Neon Snapshot Digest (SHA-256) | `<64-hex or unavailable>` |
| Plan Digest (SHA-256) | `<64-hex>` |
| Snapshot Timestamp (IST) | `<YYYY-MM-DD HH:mm IST>` |

## 8-Label Source Accounting (Must Balance!)

| Label | VIDYAOne | Neon | Combined Total |
| :--- | ---: | ---: | ---: |
| `CREATE` | 0 | 0 | 0 |
| `LINK` | 0 | 0 | 0 |
| `UPDATE` | 0 | 0 | 0 |
| `UNCHANGED` | 0 | 0 | 0 |
| `DUPLICATE` | 0 | 0 | 0 |
| `CONFLICT` | 0 | 0 | 0 |
| `REJECT` | 0 | 0 | 0 |
| `EXCLUDED` | 0 | 0 | 0 |
| **Total Input Rows** | **0** | **0** | **0** |

## Domain Reconciliation Checks

- [ ] Source accounting balanced (`sum of 8 labels === totalRows`)
- [ ] Identity crosswalks unique (`0` orphan records, `0` unexplained merges)
- [ ] Placement counts reconciled by session/class/section/status as of `<YYYY-MM-DD>` (`0` overlaps, `0` duplicate roll slots)
- [ ] Candidate contacts vs. verified guardian links counted separately (`0` inferred grants)
- [ ] Historical attendance/results coverage recorded (`missing` distinct from `0`)
- [ ] Financial comparison completed in integer paise (`0` receipts minted from legacy mock-paid flags)
- [ ] Private Storage file counts & SHA-256 checksums reconciled (`0` broken metadata links)
- [ ] Recovery verified (dry-run 0 writes, 2nd run 0 duplicates, interrupt/resume & restore passed)

## Actual School Sign-Off (Never Fabricate!)

- **Reviewer Name & Role:** `<pending>`
- **Excluded / Deferred Scope:** `<pending>`
- **Review Date:** `<pending>`
- **Decision:** `PENDING SCHOOL REVIEW`
