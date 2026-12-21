# 01 · Architecture and consolidation

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [03-SECURITY](03-SECURITY.md) · [17-MIGRATION](17-MIGRATION.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

## Request path and ownership

A server-rendered web screen calls a use case directly. Native clients and external callbacks use versioned HTTP handlers that call the same use case. Never implement independent rules in each client. A public content read may cache only a published projection. A private read checks current membership before returning an explicit subset of fields. A write validates payload, permission, resource version and transaction, then records audit and notification work together.

Use /api/v1/me for verified roles, /me/children for current permitted links and /me/children/{childId}/overview for scoped summaries. Student self-service uses /me/student/overview. Lists return items and nextCursor. Mutations accept Idempotency-Key where retryable. Bind a key to actor, operation and payload digest. A changed payload under the same key is a conflict. Errors carry code, safe message, fieldErrors and requestId. Use 401 for expired identity, 403 for denied action, 404 to hide unrelated objects, 409 for stale version and 422 for invalid input.

## Move order

Start with a clean build and route inventory. Extract shared validation and data access without changing URLs. Move read-only screens before writes. Cut over each write path to exactly one authoritative implementation. Compare sanitized outputs and move links only after parity tests. Preserve temporary adapters until old callers are accounted for. Record decisions in docs/decisions with context, options, decision, impact and rollback. Keep admin CMS and ERP in distinct navigation groups under one app.

Verify a clean clone can build with documented environment names. Fail CI on browser imports of privileged clients, stale generated types and unexpected dependencies on retired paths.

## 2. Keep, consolidate, remove, add

| Current asset | Action | Retirement condition |
|---|---|---|
| frontend/ public Next.js pages | Preserve URLs, SEO, identity, approved photos, admissions, fees information, notices, gallery, calendar, rules, careers, store and contact. Move into web route groups. | Redirect old links and test all public pages. |
| frontend/admin | Keep CMS, branding, gallery, block editor, publications and chatbot editor. Move operational functions into staff workspace. | Every old action mapped, permissions tested. |
| student-fee-app/ | Reuse strongest student, collection, roster, import and print workflows. Port into the same web app, one feature at a time. | Staff complete parity checklist before removing second app. |
| teacher and student pages | Retain helpful layouts, stationery and result views. Replace placeholder identities, charts, sample tasks and alerts. | Real data or explicit empty/error states. |
| Express, Prisma, Neon | Extract business rules and validations. Translate data constraints into versioned Supabase SQL. Replace endpoints in slices. | All consumers migrated, database checks and rollback rehearsal passed. |
| VIDYAOne | Preserve read-only extraction and mapping tools outside deployable apps. | School signs off records and balances. Retain approved archive separately. |
| Groq context, BotRule, intent matcher | Preserve reviewed rules and bilingual vocabulary. Replace personal-context assembly with scoped deterministic answers. | No external inference requests or keys. |
| Duplicate libraries and helpers | Standardise one lockfile, API contracts, date, money, chart, form, style and auth conventions. | Usage search, build and regression tests clean. |
| Samples, mock saves, dummy credentials, legacy SQL/JSON, scratch files | Quarantine necessary historical evidence outside runtime. Remove obsolete tracked artifacts after review. | Nothing required by import, support or rollback lost. |

Never delete the gitignored VIDYAOne directory, database dumps or owner files as housekeeping. Never commit real exports, proof images, production logs or credentials. Avoid automatic writes on startup or GET requests, including seeded board toppers and automatic deduplication.

## 3. Final repository layout

Use npm workspaces unless the existing root already has another working workspace manager. Keep one Next.js project deployed to **Cloudflare Workers** (`skpsps.in`, via `vinext` — see [ADR 0001](../decisions/0001-cloudflare-over-vercel.md)). Add mobile packages when web workflows stabilise. Create directories as used.

~~~text
apps/
  web/
    src/
      app/
        (public)/                     # existing public URLs
        (auth)/                       # login, activation, recovery
        (protected)/
          student/  parent/  teacher/  staff/  management/  cms/  settings/
        api/v1/                       # HTTP adapters and inbound webhooks
      features/                       # domain screens, forms, view models
      server/                         # server-only use cases and repositories
      components/                     # web shell and shared web controls
      lib/                            # narrow framework adapters
    public/                           # only approved public assets
  family-mobile/                      # later, student and guardian modes
  staff-mobile/                       # later, teacher and assigned operations
packages/
  domain/                             # pure rules, money, state transitions
  contracts/                          # versioned validation and DTOs
  design/                             # tokens, typography, icons
  i18n/                               # English and Hindi messages
  school-bot/                         # deterministic language and menu logic
  database-types/                     # generated types, no credentials
supabase/
  migrations/  functions/  tests/  seed.sql  config.toml
tools/
  migration/vidyaone/  migration/neon/  reconciliation/  maintenance/
tests/
  integration/  e2e/  fixtures/  accessibility/
docs/
  plan/  decisions/  architecture/  workflows/  operations/  training/
.github/workflows/
~~~

Route files compose screens. Server adapters validate identity and inputs. Use cases apply policies. Database transactions enforce invariants. Keep server credentials out of shared packages. Group code by feature, avoid dumping unrelated helpers into utils.ts. Use explicit exports, strict TypeScript, lint checks for dependency direction and generated type drift. Share rules between mobile and web. Keep browser UI and native UI separate. Do not add a second API server, parallel migration system or a speculative microservice.

Target route ownership is /cms for public content, /staff for operations, /management for decisions, /settings for authorised configuration, /teacher, /student and /parent for daily work. Preserve /pay-fees as a sign-in entry with a validated internal return path. Move /profile behind authentication. Redirect /dashboard by verified role. Map every /admin/* and Suite /dashboard/* deep link to a specific replacement, including dues and structure tabs. Preserve origin-specific redirects if both legacy apps use the same path. Reserve system slugs in CMS. Return actual 404 responses.
