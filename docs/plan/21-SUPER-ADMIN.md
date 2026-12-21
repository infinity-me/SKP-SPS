# 21 · Optional multi-school administration

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [03-SECURITY](03-SECURITY.md) · [11-MANAGEMENT](11-MANAGEMENT.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

Keep this phase disabled until the school explicitly elects expansion. Reserve school-scoped keys from the beginning. Do not introduce a global operator password, cross-school search of children or unrestricted data export.

| Area | Flow and restriction |
|---|---|
| Onboarding | Verify school owner, reserve unique domain, provision isolated configuration, invite first administrator, test access before activation. |
| Branding | Verify domain ownership and approved media. Prevent another tenant claiming a hostname. |
| Entitlements | Version plan, features, dates and limits. Disable paid options without deleting historical records. |
| Support | Ticket, school approval, named scope, expiry, redacted session history and automatic revocation. |
| Reporting | Aggregate technical usage and service health. Exclude raw family and academic data. |
| Closure | Authorised export, checksum, owner receipt, retention review, scheduled disposal and completion record. |

Test two schools with identical local admission numbers, separate storage paths, simultaneous tasks, domain changes and revoked support access. Enforce isolation in jobs, logs, notification recipients, caches, exports and backups. Confirm a disabled school can follow its approved recovery and export process.

Only after single-school acceptance, add branch transfer, consolidated reporting, scoped branding and branch permissions. For commercial rollout add tenant onboarding, subscription entitlements, domains, provisioning, usage limits, support tickets, time-limited audited support access, tenant exports and closure. Require tenant isolation tests across every resource before onboarding another school.
