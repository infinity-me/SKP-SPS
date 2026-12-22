# Phase 3 Website Editor, Admissions & Office Workflows Guide

This guide covers daily school-office workflows added in Phase 3 on top of the bilingual EN/HI office shell (`OfficeShell`), Cloudflare Workers (`vinext`), and Supabase PostgreSQL.

## 1. Navigation (Role-Aware Office Menu)

Signed-in staff see only the sections their role permits:

- **Website** (`/cms/pages`, `/cms/campaigns`, `/cms/publications`, `/cms/media`, `/cms/achievements`) — edit drafts, upload approved media, submit for review, publish, schedule/expire in IST, and roll back cleanly.
- **Admissions** (`/staff/admissions`) — configure academic-year/class intakes and seat quotas, review applications, request corrections, issue offers/waitlists, manage document checks, and hand off eligible accepted applicants to the student registry.
- **Enquiries & staff** (`/staff/operations`) — handle family enquiries, campus visit slots/bookings, consent-based alumni entries, teacher vacancies & private applications, and store inventory/reservations.
- **Student Registry** (`/staff/registry`) — preserved Phase 2 canonical registry (live bulk CSV imports remain disabled with `403 LIVE_IMPORT_DISABLED`).

## 2. Draft vs. Published Separation (Optimistic Locking)

- Editing **School profile** when `school_settings_public.status = 'published'` saves changes into `draft_payload` without overwriting the live published profile shown to parents.
- `PATCH /api/v1/admin/institution` accepts `expected_version` and rejects stale concurrent saves with HTTP `409 VERSION_CONFLICT`.
- Forward trigger `app_private.touch_updated_at_and_version()` automatically increments `version` and advances `updated_at` on `school_settings_public`, `notices`, `calendar_events`, `applications`, `seat_quotas`, and `fee_plans`.

## 3. Website CMS Block Rules & Reserved Slugs

- Eight typed Zod block types in [`frontend/src/lib/cms/blocks.ts`](../../frontend/src/lib/cms/blocks.ts): `hero`, `features`, `rich_text`, `cta`, `image`, `gallery`, `faq`, and `documents`.
- Unsafe URLs (`javascript:`, `data:`), raw HTML templates, and reserved route slugs (`admission`, `about`, `login`, `admin`, `staff`, `cms`, `api`, etc.) are blocked server-side and by the database trigger `guard_reserved_page_slug`.
- Drafts and preview links are never publicly cacheable (`Cache-Control: private, no-store`). Unapproved/unpublished/expired CMS slugs return HTTP `404`.
- All dates shown to staff use **IST (`Asia/Kolkata`)**; server queries filter scheduled/expired publications against server time.

## 4. Admissions & Phase 4 Boundary

- If no open `admission_intakes` row exists for the current session/class, `/admission` shows an honest **closed/unconfigured** notice and routes families to the tracked enquiry form instead of displaying invented dates or fees.
- Seat offers lock `seat_quotas` row-level (`FOR UPDATE`) via `public.offer_application_seat()` so two officers cannot offer the last seat simultaneously. `public.release_application_hold()` frees a held seat exactly once on decline/withdrawal/expiry.
- Family resume/status links use SHA-256-hashed, expiring, attempt-limited tokens (`application_access_tokens`). A reference number, phone, or DOB alone never unlocks an application.
- **Phase 4 Payment Boundary:** Payable applications stop honestly at **`payment_pending` ("Payment verification pending")**. `public.convert_application_to_student()` refuses to convert payable applications while `payment_verified_at IS NULL`. School UPI/QR/bank configuration, UTR/TID review, independent credit verification, ledger posting, and receipt issuance belong to **Phase 4** (not yet started).
- External email/WhatsApp dispatch remains disabled (`ENABLE_EXTERNAL_DELIVERY=false`). Office staff receive printable on-screen acknowledgements and reference codes.

## 5. Supporting Queues & Store Safety

- **Campus Visits:** `public.book_visit_slot()` locks the slot row (`FOR UPDATE`) to prevent double booking and issues a hashed cancellation token.
- **Alumni & Directory:** Public listings require `consent_verified = true` / `consent_public_listing = true`. No personal contact numbers or student marksheets are exposed publicly.
- **Recruitment / HR:** Vacancies publish only when `status = 'open'`; applicant resumes and notes stay strictly inside HR/authorised staff routes.
- **School Store:** `public.reserve_store_order()` locks products in deterministic UUID order with `idempotency_key` deduplication so two buyers cannot reserve the final item. Store stationery orders stay strictly separate from tuition fees.
