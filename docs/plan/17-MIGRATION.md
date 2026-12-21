# 17 · Neon and VIDYAOne migration runbook

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [13-FINANCE](13-FINANCE.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

## Mapping decisions

| Source | Target | Review rule |
|---|---|---|
| User.id and Student.userId | identity crosswalk plus student profile | Never treat User.id as Student.id. |
| AdmissionNo and SrNo | permanent admission string and external reference | Preserve zeros. Flag missing or conflicting identifiers. |
| ClassName and Section | year-specific placement | Explicit school mapping. No default class or truncation. |
| Mobile, ParentMobile, Email | unverified contact candidates | Preserve source separately. Never grant access by phone match. |
| FatherName and MotherName | candidate guardian associations | Office must verify relationship before activation. |
| DOB and AdmissionDate | date-only values | Quarantine ambiguous dates. |
| Result.marks and total | paper result with source term | Preserve original denominator and exceptions. |
| Legacy Fee paid flag | staged finance evidence | Reconcile against actual books because mock payment existed. |

Keep export tooling under tools/migration. Use an explicit secured output folder and UTF-8. Ensure one unambiguous active source session. Use an established CSV parser in both preview and import. Stage with source, batch ID, source key, row hash, validation status and reason. A dry run never creates Auth users. Record source count = created + linked/skipped + unresolved + rejected using disjoint categories.

Trial sign-off must record batch checksum, environment, reviewer, row totals, financial totals, document checks, unresolved exclusions and restore-test evidence. Rehearse rollback before production. If a final source export changes after sign-off, repeat differential checks.

Migration procedure

1. Inventory Neon tables, relationships, attachments, base64 avatars, active accounts, duplicate IDs, fees and historical sessions. Inventory VIDYAOne separately. Decide which source owns each field and session with office staff. The existing active-student CSV covers neither the full fee ledger nor historical enrolments. Obtain approved separate exports or reconciled opening balances. Never infer payment history.
2. Export read-only to restricted encrypted storage. Record checksums, source date, counts and totals per class/year/status. Exclude unnecessary Aadhaar, religion and category data by default. Define retention, purpose and disposal with the school. Never put raw imports in Git, logs or public buckets.
3. Stage rows by batch and source key. Handle BOM, quoted commas, multiline addresses, Hindi, leading zeroes, invalid dates, shared contacts and unknown classes. Preserve original values for review. Do not silently assign Class I or section A. Produce dry-run counts for create, match, conflict, skip and reject. Provide restricted error download with spreadsheet formula protection.
4. Validate links and collisions. Approve merges explicitly. Import dependency order, with transactions and resumable chunks. Track auth provisioning separately with retry and orphan cleanup because remote Auth creation is not part of a SQL transaction. Keep invitations unsent. Migrate images to private buckets and verify object hashes. Never copy JWTs or default passwords.
5. Re-run identical input and prove zero duplicate enrolments, payments and accounts. Compare source and target counts, ambiguous rows, family links, report samples, balance totals in paise and printable documents. Require zero unexplained differences. Test failed batch recovery and restore into a clean staging project.

Exit when office staff can locate a synthetic student, see correct history, promote or transfer without overwriting prior records, and reconcile all trial imports.
