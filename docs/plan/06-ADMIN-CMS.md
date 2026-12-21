# 06 · Admin panel and CMS

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [03-SECURITY](03-SECURITY.md) · [05-PUBLIC-WEBSITE](05-PUBLIC-WEBSITE.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [15-CHATBOT](15-CHATBOT.md) · [19-TESTING](19-TESTING.md)

## Consolidation map

| Old admin work | Destination | Owner |
|---|---|---|
| content, pages, popup | /cms/pages and /cms/campaigns | Publisher |
| gallery, categories, toppers | /cms/media and /cms/achievements | Media editor |
| notices, calendar, circulars | /cms/publications | Communications officer |
| students, teachers, applications | /staff/registry and /staff/hr | Registrar and HR |
| admissions, fees, results, store | /staff/admissions, /staff/finance, /staff/exams, /staff/store | Assigned department |
| analytics | /management for authorised roles | Principal |
| bot rules | /cms/assistant | Approved content editor |
| branding, permissions, logs | /settings with separate tabs and capabilities | Authorised administrator |

Use one settings service with validated public and private projections. Changing school details updates future headers, footers, chatbot contact data and printouts. Issued receipt snapshots stay unchanged. Validate recipients and require separate approval for financial settings. Replace hardcoded audit rows with a restricted filterable history.

Create versioned block schemas for hero, features, rich text and CTA. Require heading hierarchy, alt text and allowed links. Validate draft and publish independently. A revision includes locale, author, review, publish_at, expire_at and previous revision. Reject stale revisions. Preview through restricted routes with no indexing. After publishing invalidate only affected public caches. Removing an image used by a live page requires replacement or explicit unpublish.

Acceptance: author edits CTA, reviewer previews mobile and publishes, public visitor sees revision, rollback restores previous copy. A draft remains inaccessible to public users. Invalid URLs and colliding system pages cannot publish.
