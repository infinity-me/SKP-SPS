# 03 · Security, privacy and access

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [13-FINANCE](13-FINANCE.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

## Action policy

Define capabilities such as records.read_assigned, attendance.finalise, marks.publish, finance.claim.review, finance.destination.approve, cms.publish and permissions.grant. Resolve the active school and role on every action. Check the record relationship separately. A grant to view a screen never grants export, correction or approval. Never use a broad admin override for health or counselling. Require a reason, expiry and review for exceptional access.

For student documents, payment proofs, staff records and application files use distinct private buckets or policies. Create server-authorized upload intents with random object keys, size and accepted type. Check file signatures and quarantine until validated. Issue brief read URLs after fresh authorization. Avoid caching restricted content on shared devices. Log access without recording document contents or tokens.

For suspected exposure, suspend affected access, preserve redacted evidence, rotate impacted credentials, determine affected data and notify the designated school lead for response. Record remediation and re-test. Maintain a retention schedule by record type, responsible person, legal hold and disposal method. Obtain owner approval before enabling optional sensitive collection.

## 6. Phase 1 • Supabase foundation, identity and Cloudflare Workers staging

Create isolated local, staging and production environments. Preview deployments must never use production data, mail lists or keys. Configure separate project URLs, publishable keys, server secret keys, allowed redirects, school domain, SMTP and worker secrets. Commit names and safe examples only. Validate configuration at startup. Keep privileged functions narrowly scoped and audit their use.

Use Supabase Auth with server-side session handling following installed SDK documentation. Disable public staff and student signup. Replace Google login with verified invitation, password and recovery. Support email or school-issued login ID. Resolve ID server-side to a unique Auth identity with generic failures and throttling. For students without email use a school-controlled unique alias and supervised guardian activation. No delivery to fake domains. Do not treat shared parent phone/email as unique student identity. Implement offline office recovery after documented verification. Never derive passwords from DOB, admission numbers or phone. Require MFA for staff with sensitive access. Revoke access on exit, role change or lost device. Migrate Google-only accounts through verified linking before retiring OAuth. Never merge accounts solely by matching email. Guests can enquire without a permanent account.

Implement default-deny Supabase row-level security on exposed tables, views and private storage. Use user-scoped clients for ordinary requests. Validate school, role, active membership, class assignment, guardian relationship, record state and action on the server and in policies. Keep sensitive internal tables in private schemas. Restrict execution grants on database functions, pin search paths and avoid privileged functions unless necessary. Separate public projections from private records. Test direct database API access with synthetic identities. Do not trust roles in localStorage, user-editable metadata, query strings or hidden navigation. Protect cookie mutations against cross-site requests. Prevent shared caching of private pages.

| Actor | Allow | Restrict |
|---|---|---|
| Visitor/applicant | Published content and own verified application status | No roster, fee account or recruitment list |
| Student | Own published learning, results and records | No peers, draft grades or staff notes |
| Guardian | Explicitly linked children and permitted actions | Respect expiry, custody and finance restrictions |
| Teacher/substitute | Assigned class, subject and date range | No unrestricted roster export or payroll |
| Coordinator/exam controller | Review and publish assigned exams | No unrelated finance permissions |
| Reception/admissions | Enquiries, verification, visitor records | No receipt approval |
| Cashier/accountant | Record claims and reconcile as assigned | No self-approval of destination changes |
| Principal/director | Aggregates and delegated approvals | Sensitive records only with specific need |
| CMS editor/publisher | Draft, review and publish content | No school finance or identity administration |
| HR, librarian, nurse, counsellor, warden, driver, guard | Separate scoped workspaces | Never give full admin for convenience |
| IT admin/platform operator | Account lifecycle and technical health | No routine access to private student data |

Use school-scoped memberships and optional branch scopes. A person can have multiple roles with deliberate switching. Enforce separation of duties across all roles of the same person. Log actor, scope, action, record ID, reason, time and redacted changes. Keep security and financial audit trails append-only for ordinary operators.

Exit after verifying invitations, recovery, logout, role changes, direct URL denial, blocked cross-family reads, denied file downloads and staging deployment. Document backup coverage for database, Auth, Storage objects and configuration separately. Rehearse restoration.
