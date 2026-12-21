# 05 · Public website and admissions

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [04-DESIGN-SYSTEM](04-DESIGN-SYSTEM.md) · [06-ADMIN-CMS](06-ADMIN-CMS.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [13-FINANCE](13-FINANCE.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

## Route plan

| URL | Required content and behaviour |
|---|---|
| / | School identity, latest approved notices, session-aware admissions CTA, events, real achievements, facilities preview, contact. Degrade gracefully when content is unavailable. |
| /about, /principal, /academics, /facilities | Approved description, leadership, programmes, facilities and accessible media. Show only verified offerings. |
| /admission | Eligibility, deadlines, fees, process, accessible multi-step form, secure resume and status. |
| /fees, /pay-fees | Public class-wise schedule by session and protected checkout entry. Never return a pupil ledger publicly. |
| /calendar, /notices, /circulars, /rules | Search, date filters, archive, accessible attachment and clear effective dates. |
| /gallery, /toppers | Category and year filters, consented media, caption and removal process. |
| /store | Catalogue and availability. Require authorised context before ordering. |
| /apply-teacher, /contact | Open vacancies, secure application, office details and enquiry acknowledgement. |
| /disclosures, /policies, /alumni, /visit | Current documents, dates, consented registration and available appointments. |
| /[slug] | Published CMS revisions only. Unknown or unpublished slug returns 404. |

Application steps are target year and class, applicant details, guardian and verified contact, required documents, declarations, review and receipt of reference. Validate each step and revalidate server-side. Autosave only authorised drafts. Never put names or sensitive references in analytics. Show contact recovery when a reference expires. Test deadline crossing during submission.

## 8. Phase 3 • Public website, CMS and admissions

Preserve existing public URLs and improve mobile navigation, search, keyboard operation, contrast, skip links, labels, descriptive images and low-bandwidth loading. Target WCAG 2.2 AA. Use genuine school photography with consent. Centralise approved address, contacts, branding, hours, social links, principal, affiliation and academic session. Validate disclosures with the school. Include about, leadership, academics, faculty, infrastructure, life, clubs, scholarships, achievements, disclosures, policies, calendar, notices, circulars, gallery, FAQs, alumni, careers, prospectus, visit booking and emergency banners. Publish only verified facilities and achievements. Provide sitemap, canonical links, metadata and redirect tests. Never publish personal dues, contact lists, medical details or rankings. Use consented achievements.

CMS flow is draft → preview → review → scheduled/published → archived. Version each edit, support restore and expiry. Render hero, features, content and CTA through the same validated schema in preview and production. Sanitize rich text and URLs. Reject reserved slugs and unsupported blocks. Restrict promotional popup frequency. Keep private uploads separate from published copies. Implement vacancy → application → restricted review → decision. For stationery, support catalogue, available stock, order, reservation, fulfilment and cancellation. Keep store charges distinct from tuition.

Admission flow is enquiry → application draft → submission reference → verified status access → document review → correction request → assessment/visit if needed → offer, waitlist or decline → accepted offer → required payment verification → enrolment → guardian linking → account activation. Allow verified status access without Google login. Apply deadline, seat and class rules on the server. Lock seat allocation to prevent oversubscription. Expired offers release reservations. Retry conversion without duplicating students. Provision admission charges against the application before a student ID exists. Link them once at conversion. Send acknowledgement even if review is pending. Avoid disclosing applicant existence through sequential public IDs.

Exit after testing one last seat with two applicants, correction and resubmission, document access, accepted and rejected applications, payment pending, conversion retry, content rollback and expired notices.
