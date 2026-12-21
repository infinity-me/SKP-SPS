-- 20261221000016_phase3_website_cms_admissions.sql
-- SKP School OS 2.0 — Phase 3:
--   1. Fix school_settings_public updated_at/version bump trigger & separate draft_payload column.
--   2. Drop the 2 proven-identical duplicate indexes (idx_mig_batches_created_by, idx_students_branch).
--   3. Extend pages/page_revisions (reserved slug guard, SEO fields, review notes, version/updated_at).
--   4. Add CMS media library, campaigns, publications (circulars/rules/disclosures/policies/prospectus/faq),
--      consented achievements (toppers), and consented public faculty profiles.
--   5. Add Admissions intakes, seat_quotas held/enrolled tracking, application_events, application_documents,
--      application_offers, hashed application_access_tokens, and atomic FOR UPDATE seat/conversion RPCs.
--   6. Add Enquiries, Campus Visit Slots/Bookings (double-booking lock), Alumni, Careers/HR, and Store
--      (atomic FOR UPDATE stock reservation RPCs, separate from tuition).
--   Zero fake rows inserted. Zero anon writes. Zero DELETE grants on ordinary roles.

-- ─── 1. Reusable updated_at + version bump trigger ───────────────────────────
CREATE OR REPLACE FUNCTION app_private.touch_updated_at_and_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.version := COALESCE(OLD.version, 1) + 1;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.touch_updated_at_and_version() FROM PUBLIC, anon, authenticated;

-- Separate draft columns on school_settings_public so live published copy stays intact while drafting
ALTER TABLE public.school_settings_public
  ADD COLUMN IF NOT EXISTS draft_payload jsonb,
  ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS draft_updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_school_settings_public_draft_by
  ON public.school_settings_public (draft_updated_by) WHERE draft_updated_by IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'school_settings_public',
    'notices',
    'calendar_events',
    'applications',
    'seat_quotas',
    'fee_plans'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version()',
      t, t
    );
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_touch_bot_answers ON public.bot_answers;
CREATE TRIGGER trg_touch_bot_answers
  BEFORE UPDATE ON public.bot_answers
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();

-- ─── 2. Drop 2 proven-identical duplicate indexes ────────────────────────────
DROP INDEX IF EXISTS public.idx_mig_batches_created_by;
DROP INDEX IF EXISTS public.idx_students_branch;

-- ─── 3. Extend pages & page_revisions + reserved slug guard ──────────────────
ALTER TABLE public.pages
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text,
  ADD COLUMN IF NOT EXISTS summary text,
  ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.page_revisions
  ADD COLUMN IF NOT EXISTS previous_revision_id uuid REFERENCES public.page_revisions(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_page_revisions_prev ON public.page_revisions (previous_revision_id) WHERE previous_revision_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pages_published_rev ON public.pages (school_id, published_revision_id) WHERE published_revision_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_touch_pages ON public.pages;
CREATE TRIGGER trg_touch_pages BEFORE UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

DROP TRIGGER IF EXISTS trg_touch_page_revisions ON public.page_revisions;
CREATE TRIGGER trg_touch_page_revisions BEFORE UPDATE ON public.page_revisions
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

-- Enforce reserved system slugs at DB layer too
CREATE OR REPLACE FUNCTION app_private.guard_reserved_page_slug()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_slug text := lower(trim(NEW.slug));
  v_reserved text[] := ARRAY[
    'admin','staff','api','auth','login','signup','dashboard','student','teacher','parent',
    'cms','management','settings','about','principal','academics','faculty','facilities',
    'school-life','clubs','scholarships','admission','prospectus','visit','fees','pay-fees',
    'notices','circulars','calendar','rules','gallery','toppers','achievements','disclosures',
    'policies','faq','contact','alumni','careers','apply-teacher','store','profile','search',
    'sitemap','robots','favicon','manifest','brand','images'
  ];
BEGIN
  IF v_slug = '' OR v_slug !~ '^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$' THEN
    RAISE EXCEPTION 'INVALID_PAGE_SLUG' USING ERRCODE = '22023';
  END IF;
  IF NOT NEW.is_system AND v_slug = ANY(v_reserved) THEN
    RAISE EXCEPTION 'RESERVED_PAGE_SLUG' USING ERRCODE = '22023';
  END IF;
  NEW.slug := v_slug;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.guard_reserved_page_slug() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_reserved_page_slug ON public.pages;
CREATE TRIGGER trg_guard_reserved_page_slug
  BEFORE INSERT OR UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_reserved_page_slug();

-- ─── 4. CMS Media, Campaigns, Publications, Achievements & Faculty ───────────
CREATE TABLE IF NOT EXISTS public.cms_media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  bucket_id text NOT NULL CHECK (bucket_id IN ('public-media', 'application-files', 'staff-records')),
  object_key text NOT NULL,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  mime_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0),
  width integer,
  height integer,
  sha256 text,
  category text NOT NULL DEFAULT 'general',
  year_label text,
  alt_en text NOT NULL DEFAULT '',
  alt_hi text,
  caption_en text,
  caption_hi text,
  consent_verified boolean NOT NULL DEFAULT false,
  consent_reference text,
  usage_count integer NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (bucket_id, object_key)
);
CREATE INDEX IF NOT EXISTS idx_cms_media_school_status ON public.cms_media_assets (school_id, visibility, status, category);
CREATE INDEX IF NOT EXISTS idx_cms_media_uploaded_by ON public.cms_media_assets (uploaded_by) WHERE uploaded_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_cms_media_assets ON public.cms_media_assets;
CREATE TRIGGER trg_touch_cms_media_assets BEFORE UPDATE ON public.cms_media_assets
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.cms_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  kind text NOT NULL DEFAULT 'banner' CHECK (kind IN ('banner', 'popup')),
  audience text NOT NULL DEFAULT 'public' CHECK (audience IN ('public', 'families', 'staff')),
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  title text NOT NULL,
  body text NOT NULL,
  cta_label text,
  cta_link text,
  dismiss_key text NOT NULL,
  frequency_hours integer NOT NULL DEFAULT 24 CHECK (frequency_hours >= 1 AND frequency_hours <= 720),
  starts_at timestamptz,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_cms_campaigns_lookup ON public.cms_campaigns (school_id, status, audience, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_cms_campaigns_created_by ON public.cms_campaigns (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cms_campaigns_reviewed_by ON public.cms_campaigns (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_cms_campaigns ON public.cms_campaigns;
CREATE TRIGGER trg_touch_cms_campaigns BEFORE UPDATE ON public.cms_campaigns
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  pub_type text NOT NULL CHECK (pub_type IN ('circular', 'rule', 'disclosure', 'policy', 'prospectus', 'faq')),
  category text NOT NULL DEFAULT 'general',
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  title text NOT NULL,
  summary text,
  body text NOT NULL DEFAULT '',
  effective_on date,
  expires_on date,
  file_object_key text,
  file_mime text,
  file_bytes integer,
  revision_no integer NOT NULL DEFAULT 1 CHECK (revision_no > 0),
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (expires_on IS NULL OR effective_on IS NULL OR expires_on >= effective_on)
);
CREATE INDEX IF NOT EXISTS idx_publications_lookup ON public.publications (school_id, pub_type, status, locale, sort_order);
CREATE INDEX IF NOT EXISTS idx_publications_created_by ON public.publications (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_publications_reviewed_by ON public.publications (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_publications ON public.publications;
CREATE TRIGGER trg_touch_publications BEFORE UPDATE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  category text NOT NULL DEFAULT 'academic' CHECK (category IN ('academic', 'sports', 'cultural', 'ncc', 'school_award')),
  year_label text NOT NULL,
  class_label text,
  title text NOT NULL,
  honoree_display_name text,
  score_summary text,
  caption text,
  media_asset_id uuid,
  consent_verified boolean NOT NULL DEFAULT false,
  consent_reference text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  FOREIGN KEY (school_id, media_asset_id) REFERENCES public.cms_media_assets(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_achievements_public ON public.achievements (school_id, status, consent_verified, year_label);
CREATE INDEX IF NOT EXISTS idx_achievements_media ON public.achievements (school_id, media_asset_id) WHERE media_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_achievements_created_by ON public.achievements (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_achievements_reviewed_by ON public.achievements (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_achievements ON public.achievements;
CREATE TRIGGER trg_touch_achievements BEFORE UPDATE ON public.achievements
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.faculty_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  display_name text NOT NULL,
  designation text NOT NULL,
  department text NOT NULL DEFAULT 'General',
  qualification text,
  bio text,
  media_asset_id uuid,
  consent_verified boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  FOREIGN KEY (school_id, media_asset_id) REFERENCES public.cms_media_assets(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_faculty_public ON public.faculty_profiles (school_id, status, consent_verified, sort_order);
CREATE INDEX IF NOT EXISTS idx_faculty_media ON public.faculty_profiles (school_id, media_asset_id) WHERE media_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_faculty_created_by ON public.faculty_profiles (created_by) WHERE created_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_faculty_profiles ON public.faculty_profiles;
CREATE TRIGGER trg_touch_faculty_profiles BEFORE UPDATE ON public.faculty_profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

-- ─── 5. Admissions Intakes, Seat Locks, Offers, Docs, Events & Tokens ────────
ALTER TABLE public.seat_quotas
  ADD COLUMN IF NOT EXISTS held_seats integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS enrolled_seats integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_seat_quotas_capacity') THEN
    ALTER TABLE public.seat_quotas
      ADD CONSTRAINT chk_seat_quotas_capacity
      CHECK (held_seats >= 0 AND enrolled_seats >= 0 AND held_seats + enrolled_seats <= total_seats);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.admission_intakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  opens_at timestamptz,
  closes_at timestamptz,
  eligibility text,
  required_docs jsonb NOT NULL DEFAULT '[]'::jsonb,
  fee_summary text,
  payable_on_apply boolean NOT NULL DEFAULT false,
  application_fee_paise bigint NOT NULL DEFAULT 0 CHECK (application_fee_paise >= 0),
  waitlist_enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, academic_year_id, class_id),
  CHECK (closes_at IS NULL OR opens_at IS NULL OR closes_at > opens_at),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_admission_intakes_year ON public.admission_intakes (school_id, academic_year_id, status);
CREATE INDEX IF NOT EXISTS idx_admission_intakes_class ON public.admission_intakes (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_admission_intakes_created_by ON public.admission_intakes (created_by) WHERE created_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_admission_intakes ON public.admission_intakes;
CREATE TRIGGER trg_touch_admission_intakes BEFORE UPDATE ON public.admission_intakes
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

-- Allow 'withdrawn' and 'assessment' states cleanly on applications
DO $$
BEGIN
  ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_status_check;
  ALTER TABLE public.applications ADD CONSTRAINT applications_status_check CHECK (
    status IN (
      'draft','submitted','under_review','correction_requested','assessment',
      'offered','waitlisted','accepted','payment_pending','enrolled','expired','declined','withdrawn'
    )
  );
END $$;

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS intake_id uuid REFERENCES public.admission_intakes(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS assigned_reviewer_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS internal_note text,
  ADD COLUMN IF NOT EXISTS family_message text,
  ADD COLUMN IF NOT EXISTS payment_required_paise bigint NOT NULL DEFAULT 0 CHECK (payment_required_paise >= 0),
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_applications_intake ON public.applications (intake_id) WHERE intake_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_applications_reviewer ON public.applications (assigned_reviewer_id) WHERE assigned_reviewer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_applications_school_status ON public.applications (school_id, status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS public.application_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  application_id uuid NOT NULL,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  from_status text,
  to_status text NOT NULL,
  is_family_visible boolean NOT NULL DEFAULT false,
  reason text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_app_events_app ON public.application_events (school_id, application_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_events_actor ON public.application_events (actor_profile_id) WHERE actor_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  application_id uuid NOT NULL,
  doc_type text NOT NULL,
  original_filename text NOT NULL,
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL,
  validation_status text NOT NULL DEFAULT 'pending_check' CHECK (validation_status IN ('pending_check', 'verified', 'rejected')),
  version_no integer NOT NULL DEFAULT 1 CHECK (version_no > 0),
  reviewer_note text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  FOREIGN KEY (school_id, application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_app_docs_app ON public.application_documents (school_id, application_id);
CREATE INDEX IF NOT EXISTS idx_app_docs_reviewer ON public.application_documents (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_application_documents ON public.application_documents;
CREATE TRIGGER trg_touch_application_documents BEFORE UPDATE ON public.application_documents
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.application_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  application_id uuid NOT NULL,
  seat_quota_id uuid NOT NULL REFERENCES public.seat_quotas(id) ON DELETE RESTRICT,
  offered_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'accepted', 'declined', 'expired', 'released')),
  released_at timestamptz,
  CHECK (expires_at > offered_at),
  FOREIGN KEY (school_id, application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_offers_one_active
  ON public.application_offers (application_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_app_offers_quota ON public.application_offers (seat_quota_id);
CREATE INDEX IF NOT EXISTS idx_app_offers_by ON public.application_offers (offered_by) WHERE offered_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_app_offers_school_app ON public.application_offers (school_id, application_id);

-- Scoped expiring resume/status tokens (ONLY SHA-256 hash stored — never plaintext!)
CREATE TABLE IF NOT EXISTS public.application_access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  application_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scope text NOT NULL CHECK (scope IN ('resume', 'status')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  issued_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_app_tokens_app ON public.application_access_tokens (school_id, application_id);
CREATE INDEX IF NOT EXISTS idx_app_tokens_issuer ON public.application_access_tokens (issued_by_profile_id) WHERE issued_by_profile_id IS NOT NULL;

-- ─── 6. Enquiries, Campus Visits, Alumni, Careers/HR, Store ──────────────────
CREATE TABLE IF NOT EXISTS public.enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  reference_code text NOT NULL,
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'admission', 'transport', 'callback')),
  name text NOT NULL,
  phone text NOT NULL,
  email text,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'closed')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, reference_code)
);
CREATE INDEX IF NOT EXISTS idx_enquiries_school_status ON public.enquiries (school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_assigned ON public.enquiries (assigned_to) WHERE assigned_to IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_enquiries ON public.enquiries;
CREATE TRIGGER trg_touch_enquiries BEFORE UPDATE ON public.enquiries
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.visit_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  slot_date date NOT NULL,
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity > 0),
  booked_count integer NOT NULL DEFAULT 0 CHECK (booked_count >= 0 AND booked_count <= capacity),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_at > starts_at),
  UNIQUE (school_id, id),
  UNIQUE (school_id, slot_date, starts_at)
);
CREATE INDEX IF NOT EXISTS idx_visit_slots_created_by ON public.visit_slots (created_by) WHERE created_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_visit_slots ON public.visit_slots;
CREATE TRIGGER trg_touch_visit_slots BEFORE UPDATE ON public.visit_slots
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.visit_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  reference_code text NOT NULL,
  visitor_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text,
  purpose text NOT NULL DEFAULT 'campus_tour',
  cancel_token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, reference_code),
  FOREIGN KEY (school_id, slot_id) REFERENCES public.visit_slots(school_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_visit_booking_active_phone
  ON public.visit_bookings (school_id, slot_id, contact_phone) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS idx_visit_bookings_slot ON public.visit_bookings (school_id, slot_id);
DROP TRIGGER IF EXISTS trg_touch_visit_bookings ON public.visit_bookings;
CREATE TRIGGER trg_touch_visit_bookings BEFORE UPDATE ON public.visit_bookings
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.alumni_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  graduation_year integer NOT NULL CHECK (graduation_year >= 1950 AND graduation_year <= 2100),
  contact_phone text,
  contact_email text,
  current_city text,
  occupation text,
  consent_public_listing boolean NOT NULL DEFAULT false,
  consent_recorded_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_alumni_school_status ON public.alumni_registrations (school_id, status, graduation_year DESC);
CREATE INDEX IF NOT EXISTS idx_alumni_reviewed_by ON public.alumni_registrations (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_alumni_registrations ON public.alumni_registrations;
CREATE TRIGGER trg_touch_alumni_registrations BEFORE UPDATE ON public.alumni_registrations
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.job_vacancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title text NOT NULL,
  department text NOT NULL,
  employment_type text NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time', 'part_time', 'contract')),
  description text NOT NULL,
  qualifications text,
  opens_on date,
  closes_on date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  CHECK (closes_on IS NULL OR opens_on IS NULL OR closes_on >= opens_on)
);
CREATE INDEX IF NOT EXISTS idx_job_vacancies_public ON public.job_vacancies (school_id, status, closes_on);
CREATE INDEX IF NOT EXISTS idx_job_vacancies_created_by ON public.job_vacancies (created_by) WHERE created_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_job_vacancies ON public.job_vacancies;
CREATE TRIGGER trg_touch_job_vacancies BEFORE UPDATE ON public.job_vacancies
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.job_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  vacancy_id uuid NOT NULL,
  reference_code text NOT NULL,
  applicant_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text,
  summary text,
  resume_object_key text,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'under_review', 'interview', 'offered', 'declined', 'withdrawn')),
  internal_note text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, reference_code),
  FOREIGN KEY (school_id, vacancy_id) REFERENCES public.job_vacancies(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_job_apps_vacancy ON public.job_applications (school_id, vacancy_id, status);
CREATE INDEX IF NOT EXISTS idx_job_apps_reviewed_by ON public.job_applications (reviewed_by) WHERE reviewed_by IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_job_applications ON public.job_applications;
CREATE TRIGGER trg_touch_job_applications BEFORE UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.store_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'stationery',
  description text,
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  stock_qty integer NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reserved_qty integer NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0 AND reserved_qty <= stock_qty),
  media_asset_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, sku),
  FOREIGN KEY (school_id, media_asset_id) REFERENCES public.cms_media_assets(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_store_products_public ON public.store_products (school_id, status, category);
CREATE INDEX IF NOT EXISTS idx_store_products_media ON public.store_products (school_id, media_asset_id) WHERE media_asset_id IS NOT NULL;
DROP TRIGGER IF EXISTS trg_touch_store_products ON public.store_products;
CREATE TRIGGER trg_touch_store_products BEFORE UPDATE ON public.store_products
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.store_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  order_ref text NOT NULL,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'fulfilled', 'cancelled')),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, order_ref),
  UNIQUE (school_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_store_orders_profile ON public.store_orders (school_id, profile_id, created_at DESC);
DROP TRIGGER IF EXISTS trg_touch_store_orders ON public.store_orders;
CREATE TRIGGER trg_touch_store_orders BEFORE UPDATE ON public.store_orders
  FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at_and_version();

CREATE TABLE IF NOT EXISTS public.store_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty integer NOT NULL CHECK (qty > 0),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  FOREIGN KEY (school_id, order_id) REFERENCES public.store_orders(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, product_id) REFERENCES public.store_products(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_store_items_order ON public.store_order_items (school_id, order_id);
CREATE INDEX IF NOT EXISTS idx_store_items_product ON public.store_order_items (school_id, product_id);

-- ─── 7. Atomic Concurrency-Safe RPCs (Service-Role Only) ────────────────────
-- 7a. Offer a seat with transactional FOR UPDATE lock on seat_quotas
CREATE OR REPLACE FUNCTION public.offer_application_seat(
  p_school_id uuid,
  p_application_id uuid,
  p_expires_at timestamptz,
  p_reason text,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_quota public.seat_quotas%ROWTYPE;
  v_offer_id uuid;
BEGIN
  SELECT * INTO v_app FROM public.applications
  WHERE id = p_application_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_app.status NOT IN ('submitted', 'under_review', 'assessment', 'waitlisted') THEN
    RAISE EXCEPTION 'INVALID_APPLICATION_TRANSITION' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() THEN
    RAISE EXCEPTION 'INVALID_OFFER_EXPIRY' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_quota FROM public.seat_quotas
  WHERE school_id = p_school_id AND academic_year_id = v_app.academic_year_id AND class_id = v_app.target_class_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEAT_QUOTA_NOT_CONFIGURED' USING ERRCODE = 'P0002';
  END IF;
  IF (v_quota.held_seats + v_quota.enrolled_seats) >= v_quota.total_seats THEN
    RAISE EXCEPTION 'NO_SEAT_AVAILABLE' USING ERRCODE = '23514';
  END IF;

  UPDATE public.seat_quotas
  SET held_seats = held_seats + 1
  WHERE id = v_quota.id;

  INSERT INTO public.application_offers (school_id, application_id, seat_quota_id, offered_by, expires_at, status)
  VALUES (p_school_id, p_application_id, v_quota.id, p_actor_profile_id, p_expires_at, 'active')
  RETURNING id INTO v_offer_id;

  UPDATE public.applications
  SET status = 'offered', family_message = COALESCE(p_reason, family_message)
  WHERE id = p_application_id;

  INSERT INTO public.application_events (school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload)
  VALUES (p_school_id, p_application_id, p_actor_profile_id, v_app.status, 'offered', true, p_reason, jsonb_build_object('offerId', v_offer_id, 'expiresAt', p_expires_at));

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, p_actor_profile_id, 'application.seat_offered', 'applications', p_application_id::text, p_reason, jsonb_build_object('offerId', v_offer_id));

  RETURN jsonb_build_object('offerId', v_offer_id, 'status', 'offered', 'expiresAt', p_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.offer_application_seat(uuid, uuid, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.offer_application_seat(uuid, uuid, timestamptz, text, uuid) TO service_role;

-- 7b. Release an active seat hold exactly once (expired / declined / withdrawn)
CREATE OR REPLACE FUNCTION public.release_application_hold(
  p_school_id uuid,
  p_application_id uuid,
  p_new_status text,
  p_reason text,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_offer public.application_offers%ROWTYPE;
  v_released boolean := false;
BEGIN
  IF p_new_status NOT IN ('expired', 'declined', 'withdrawn') THEN
    RAISE EXCEPTION 'INVALID_RELEASE_STATUS' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app FROM public.applications
  WHERE id = p_application_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_offer FROM public.application_offers
  WHERE application_id = p_application_id AND school_id = p_school_id AND status = 'active'
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.application_offers
    SET status = CASE WHEN p_new_status = 'expired' THEN 'expired' WHEN p_new_status = 'declined' THEN 'declined' ELSE 'released' END,
        released_at = now()
    WHERE id = v_offer.id;

    UPDATE public.seat_quotas
    SET held_seats = GREATEST(held_seats - 1, 0)
    WHERE id = v_offer.seat_quota_id;
    v_released := true;
  END IF;

  IF v_app.status <> p_new_status THEN
    UPDATE public.applications
    SET status = p_new_status, family_message = COALESCE(p_reason, family_message)
    WHERE id = p_application_id;

    INSERT INTO public.application_events (school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload)
    VALUES (p_school_id, p_application_id, p_actor_profile_id, v_app.status, p_new_status, true, p_reason, jsonb_build_object('seatReleased', v_released));
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, p_actor_profile_id, 'application.hold_released', 'applications', p_application_id::text, p_reason, jsonb_build_object('toStatus', p_new_status, 'seatReleased', v_released));

  RETURN jsonb_build_object('status', p_new_status, 'seatReleased', v_released);
END;
$$;
REVOKE ALL ON FUNCTION public.release_application_hold(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_application_hold(uuid, uuid, text, text, uuid) TO service_role;

-- 7c. Idempotent application -> student enrolment conversion (blocks unpaid payable apps!)
CREATE OR REPLACE FUNCTION public.convert_application_to_student(
  p_school_id uuid,
  p_application_id uuid,
  p_section_id uuid,
  p_admission_no text,
  p_effective_from date,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_sec public.sections%ROWTYPE;
  v_offer public.application_offers%ROWTYPE;
  v_student_id uuid;
  v_debtor_id uuid;
  v_enrolment_id uuid;
BEGIN
  SELECT * INTO v_app FROM public.applications
  WHERE id = p_application_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- Idempotent retry: already converted -> return existing record without creating duplicates!
  IF v_app.enrolled_student_id IS NOT NULL THEN
    RETURN jsonb_build_object('studentId', v_app.enrolled_student_id, 'replayed', true, 'status', 'enrolled');
  END IF;

  -- Block premature conversion of payable applications lacking verified Phase 4 payment
  IF v_app.payment_required_paise > 0 AND v_app.payment_verified_at IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_VERIFICATION_PENDING' USING ERRCODE = '22023';
  END IF;

  IF v_app.status NOT IN ('accepted', 'payment_pending') THEN
    RAISE EXCEPTION 'INVALID_CONVERSION_STATUS' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sec FROM public.sections
  WHERE id = p_section_id AND school_id = p_school_id;
  IF NOT FOUND OR v_sec.class_id <> v_app.target_class_id THEN
    RAISE EXCEPTION 'SECTION_CLASS_MISMATCH' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.students (
    school_id, profile_id, admission_no, full_name, dob, admission_date, admission_source, contacts_json, status
  ) VALUES (
    p_school_id, NULL, trim(p_admission_no), v_app.applicant_name, v_app.applicant_dob, p_effective_from, 'application',
    jsonb_build_object('guardianName', v_app.guardian_name, 'phone', v_app.contact_phone, 'email', v_app.contact_email),
    'active'
  ) RETURNING id INTO v_student_id;

  INSERT INTO public.enrolments (
    school_id, student_id, academic_year_id, class_id, section_id, effective_from, status
  ) VALUES (
    p_school_id, v_student_id, v_app.academic_year_id, v_app.target_class_id, p_section_id, p_effective_from, 'active'
  ) RETURNING id INTO v_enrolment_id;

  -- Link or create debtor account once (never auto-creates verified guardian login!)
  SELECT id INTO v_debtor_id FROM public.debtor_accounts
  WHERE school_id = p_school_id AND application_id = p_application_id LIMIT 1;
  IF FOUND THEN
    UPDATE public.debtor_accounts SET student_id = v_student_id WHERE id = v_debtor_id;
  ELSE
    INSERT INTO public.debtor_accounts (school_id, student_id, application_id)
    VALUES (p_school_id, v_student_id, p_application_id)
    RETURNING id INTO v_debtor_id;
  END IF;

  -- Convert held seat -> enrolled seat once
  SELECT * INTO v_offer FROM public.application_offers
  WHERE application_id = p_application_id AND school_id = p_school_id AND status IN ('active', 'accepted')
  FOR UPDATE LIMIT 1;
  IF FOUND THEN
    UPDATE public.application_offers SET status = 'accepted' WHERE id = v_offer.id;
    UPDATE public.seat_quotas
    SET held_seats = GREATEST(held_seats - 1, 0),
        enrolled_seats = enrolled_seats + 1
    WHERE id = v_offer.seat_quota_id;
  END IF;

  UPDATE public.applications
  SET status = 'enrolled', enrolled_student_id = v_student_id
  WHERE id = p_application_id;

  INSERT INTO public.application_events (school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload)
  VALUES (p_school_id, p_application_id, p_actor_profile_id, v_app.status, 'enrolled', true, 'Converted to canonical student record', jsonb_build_object('studentId', v_student_id, 'enrolmentId', v_enrolment_id));

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, redacted_diff)
  VALUES (p_school_id, p_actor_profile_id, 'application.converted', 'applications', p_application_id::text, jsonb_build_object('studentId', v_student_id, 'debtorId', v_debtor_id));

  RETURN jsonb_build_object('studentId', v_student_id, 'enrolmentId', v_enrolment_id, 'debtorId', v_debtor_id, 'replayed', false, 'status', 'enrolled');
END;
$$;
REVOKE ALL ON FUNCTION public.convert_application_to_student(uuid, uuid, uuid, text, date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_application_to_student(uuid, uuid, uuid, text, date, uuid) TO service_role;

-- 7d. Atomic Campus Visit Booking (prevents double booking under race!)
CREATE OR REPLACE FUNCTION public.book_visit_slot(
  p_school_id uuid,
  p_slot_id uuid,
  p_reference_code text,
  p_visitor_name text,
  p_contact_phone text,
  p_contact_email text,
  p_purpose text,
  p_cancel_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_slot public.visit_slots%ROWTYPE;
  v_booking_id uuid;
BEGIN
  SELECT * INTO v_slot FROM public.visit_slots
  WHERE id = p_slot_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_slot.status <> 'open' THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE' USING ERRCODE = '22023';
  END IF;
  IF v_slot.booked_count >= v_slot.capacity THEN
    RAISE EXCEPTION 'SLOT_FULL' USING ERRCODE = '23514';
  END IF;

  UPDATE public.visit_slots SET booked_count = booked_count + 1 WHERE id = v_slot.id;
  INSERT INTO public.visit_bookings (
    school_id, slot_id, reference_code, visitor_name, contact_phone, contact_email, purpose, cancel_token_hash, status
  ) VALUES (
    p_school_id, p_slot_id, p_reference_code, p_visitor_name, p_contact_phone, p_contact_email, p_purpose, p_cancel_token_hash, 'confirmed'
  ) RETURNING id INTO v_booking_id;

  RETURN jsonb_build_object('bookingId', v_booking_id, 'referenceCode', p_reference_code, 'slotDate', v_slot.slot_date, 'startsAt', v_slot.starts_at);
END;
$$;
REVOKE ALL ON FUNCTION public.book_visit_slot(uuid, uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_visit_slot(uuid, uuid, text, text, text, text, text, text) TO service_role;

-- 7e. Atomic Store Stock Reservation (prevents two buyers grabbing last item!)
CREATE OR REPLACE FUNCTION public.reserve_store_order(
  p_school_id uuid,
  p_profile_id uuid,
  p_order_ref text,
  p_idempotency_key text,
  p_note text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.store_orders%ROWTYPE;
  v_item jsonb;
  v_prod public.store_products%ROWTYPE;
  v_total bigint := 0;
  v_order_id uuid;
  v_pid uuid;
  v_qty int;
BEGIN
  SELECT * INTO v_existing FROM public.store_orders
  WHERE school_id = p_school_id AND idempotency_key = p_idempotency_key LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('orderId', v_existing.id, 'orderRef', v_existing.order_ref, 'totalPaise', v_existing.total_paise, 'status', v_existing.status, 'replayed', true);
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_ORDER' USING ERRCODE = '22023';
  END IF;

  -- Lock products in deterministic UUID order to prevent deadlocks
  FOR v_item IN
    SELECT elem FROM jsonb_array_elements(p_items) elem
    ORDER BY (elem->>'productId')
  LOOP
    v_pid := (v_item->>'productId')::uuid;
    v_qty := (v_item->>'qty')::int;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QTY' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_prod FROM public.store_products
    WHERE id = v_pid AND school_id = p_school_id AND status = 'published' FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF (v_prod.stock_qty - v_prod.reserved_qty) < v_qty THEN
      RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '23514';
    END IF;
    UPDATE public.store_products SET reserved_qty = reserved_qty + v_qty WHERE id = v_pid;
    v_total := v_total + (v_prod.unit_price_paise * v_qty);
  END LOOP;

  INSERT INTO public.store_orders (school_id, order_ref, profile_id, idempotency_key, status, total_paise, note)
  VALUES (p_school_id, p_order_ref, p_profile_id, p_idempotency_key, 'reserved', v_total, p_note)
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT elem FROM jsonb_array_elements(p_items) elem LOOP
    v_pid := (v_item->>'productId')::uuid;
    v_qty := (v_item->>'qty')::int;
    SELECT unit_price_paise INTO v_prod.unit_price_paise FROM public.store_products WHERE id = v_pid;
    INSERT INTO public.store_order_items (school_id, order_id, product_id, qty, unit_price_paise)
    VALUES (p_school_id, v_order_id, v_pid, v_qty, v_prod.unit_price_paise);
  END LOOP;

  RETURN jsonb_build_object('orderId', v_order_id, 'orderRef', p_order_ref, 'totalPaise', v_total, 'status', 'reserved', 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_store_order(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_store_order(uuid, uuid, text, text, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_store_order(
  p_school_id uuid,
  p_order_id uuid,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord public.store_orders%ROWTYPE;
  v_line public.store_order_items%ROWTYPE;
BEGIN
  SELECT * INTO v_ord FROM public.store_orders
  WHERE id = p_order_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_ord.status = 'cancelled' THEN
    RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'cancelled', 'replayed', true);
  END IF;
  IF v_ord.status <> 'reserved' THEN
    RAISE EXCEPTION 'ORDER_CANNOT_CANCEL' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN
    SELECT * FROM public.store_order_items WHERE order_id = p_order_id AND school_id = p_school_id ORDER BY product_id
  LOOP
    UPDATE public.store_products SET reserved_qty = GREATEST(reserved_qty - v_line.qty, 0) WHERE id = v_line.product_id;
  END LOOP;

  UPDATE public.store_orders SET status = 'cancelled' WHERE id = p_order_id;
  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id)
  VALUES (p_school_id, p_actor_profile_id, 'store_order.cancelled', 'store_orders', p_order_id::text);
  RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'cancelled', 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_store_order(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_store_order(uuid, uuid, uuid) TO service_role;

-- ─── 8. Audit Triggers on New Mutable Tables ─────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'pages', 'page_revisions', 'cms_media_assets', 'cms_campaigns', 'publications',
    'achievements', 'faculty_profiles', 'admission_intakes', 'seat_quotas',
    'applications', 'job_vacancies', 'store_products'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_audit_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.audit_admin_table_change()',
      t, t
    );
  END LOOP;
END $$;

-- ─── 9. RLS, Grants & Zero-Anon-Write Enforcement ────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'cms_media_assets','cms_campaigns','publications','achievements','faculty_profiles',
    'admission_intakes','application_events','application_documents','application_offers',
    'application_access_tokens','enquiries','visit_slots','visit_bookings',
    'alumni_registrations','job_vacancies','job_applications',
    'store_products','store_orders','store_order_items'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- Public projections (SELECT ONLY for anon — zero app_private calls!)
GRANT SELECT ON TABLE
  public.cms_media_assets,
  public.cms_campaigns,
  public.publications,
  public.achievements,
  public.faculty_profiles,
  public.admission_intakes,
  public.visit_slots,
  public.job_vacancies,
  public.store_products
TO anon, authenticated;

GRANT SELECT ON TABLE public.seat_quotas TO authenticated;

-- Authenticated SELECT for private department tables (strictly RLS-scoped)
GRANT SELECT ON TABLE
  public.application_events,
  public.application_documents,
  public.application_offers,
  public.enquiries,
  public.visit_bookings,
  public.alumni_registrations,
  public.job_applications,
  public.store_orders,
  public.store_order_items
TO authenticated;

-- Public anon policies (NO app_private references!)
CREATE POLICY "cms_media_select_anon" ON public.cms_media_assets
  FOR SELECT TO anon USING (visibility = 'public' AND status = 'active' AND consent_verified = true);
CREATE POLICY "cms_media_select_auth" ON public.cms_media_assets
  FOR SELECT TO authenticated
  USING ((visibility = 'public' AND status = 'active' AND consent_verified = true)
    OR app_private.has_capability(school_id, 'cms.edit')
    OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "cms_campaigns_select_anon" ON public.cms_campaigns
  FOR SELECT TO anon
  USING (status = 'published' AND audience = 'public'
    AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now()));
CREATE POLICY "cms_campaigns_select_auth" ON public.cms_campaigns
  FOR SELECT TO authenticated
  USING ((status = 'published' AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now()))
    OR app_private.has_capability(school_id, 'cms.edit')
    OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "publications_select_anon" ON public.publications
  FOR SELECT TO anon
  USING (status = 'published'
    AND (effective_on IS NULL OR effective_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (expires_on IS NULL OR expires_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date));
CREATE POLICY "publications_select_auth" ON public.publications
  FOR SELECT TO authenticated
  USING ((status = 'published'
    AND (effective_on IS NULL OR effective_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (expires_on IS NULL OR expires_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
    OR app_private.has_capability(school_id, 'cms.edit')
    OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "achievements_select_anon" ON public.achievements
  FOR SELECT TO anon USING (status = 'published' AND consent_verified = true);
CREATE POLICY "achievements_select_auth" ON public.achievements
  FOR SELECT TO authenticated
  USING ((status = 'published' AND consent_verified = true)
    OR app_private.has_capability(school_id, 'cms.edit')
    OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "faculty_select_anon" ON public.faculty_profiles
  FOR SELECT TO anon USING (status = 'published' AND consent_verified = true);
CREATE POLICY "faculty_select_auth" ON public.faculty_profiles
  FOR SELECT TO authenticated
  USING ((status = 'published' AND consent_verified = true)
    OR app_private.has_capability(school_id, 'cms.edit')
    OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "admission_intakes_select_anon" ON public.admission_intakes
  FOR SELECT TO anon USING (status = 'open');
CREATE POLICY "admission_intakes_select_auth" ON public.admission_intakes
  FOR SELECT TO authenticated
  USING (status = 'open' OR app_private.has_capability(school_id, 'admission.review'));

CREATE POLICY "seat_quotas_select_auth" ON public.seat_quotas
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));

CREATE POLICY "visit_slots_select_anon" ON public.visit_slots
  FOR SELECT TO anon USING (status = 'open' AND slot_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date);
CREATE POLICY "visit_slots_select_auth" ON public.visit_slots
  FOR SELECT TO authenticated USING (status = 'open' OR app_private.has_capability(school_id, 'admission.review'));

CREATE POLICY "job_vacancies_select_anon" ON public.job_vacancies
  FOR SELECT TO anon USING (status = 'open' AND (closes_on IS NULL OR closes_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date));
CREATE POLICY "job_vacancies_select_auth" ON public.job_vacancies
  FOR SELECT TO authenticated USING (status = 'open' OR app_private.has_capability(school_id, 'hr.read') OR app_private.has_capability(school_id, 'hr.manage'));

CREATE POLICY "store_products_select_anon" ON public.store_products
  FOR SELECT TO anon USING (status = 'published');
CREATE POLICY "store_products_select_auth" ON public.store_products
  FOR SELECT TO authenticated USING (status = 'published' OR app_private.has_capability(school_id, 'settings.manage'));

-- Strictly scoped internal department SELECT policies
CREATE POLICY "app_events_select_staff" ON public.application_events
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "app_docs_select_staff" ON public.application_documents
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "app_offers_select_staff" ON public.application_offers
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "enquiries_select_staff" ON public.enquiries
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "visit_bookings_select_staff" ON public.visit_bookings
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "alumni_select_staff" ON public.alumni_registrations
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'cms.publish') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "job_apps_select_hr" ON public.job_applications
  FOR SELECT TO authenticated USING (app_private.has_capability(school_id, 'hr.read') OR app_private.has_capability(school_id, 'hr.manage'));
CREATE POLICY "store_orders_select_own_or_admin" ON public.store_orders
  FOR SELECT TO authenticated
  USING (profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "store_order_items_select_own_or_admin" ON public.store_order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.store_orders o
      WHERE o.id = store_order_items.order_id AND o.school_id = store_order_items.school_id
        AND (o.profile_id = app_private.current_profile_id() OR app_private.has_capability(o.school_id, 'settings.manage'))
    )
  );
-- NOTE: application_access_tokens has ZERO policies for anon/authenticated (service_role only!).
-- NOTE: CMS editors can also see draft pages/revisions via authenticated SELECT policy.
DROP POLICY IF EXISTS "pages_select_cms_editors" ON public.pages;
CREATE POLICY "pages_select_cms_editors" ON public.pages
  FOR SELECT TO authenticated
  USING (published_revision_id IS NOT NULL OR app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
DROP POLICY IF EXISTS "page_revisions_select_cms_editors" ON public.page_revisions;
CREATE POLICY "page_revisions_select_cms_editors" ON public.page_revisions
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.review'));

-- Scoped staff INSERT/UPDATE grants & RLS (zero DELETE grants, zero anon writes!)
GRANT INSERT, UPDATE ON TABLE
  public.pages,
  public.page_revisions,
  public.notices,
  public.calendar_events,
  public.bot_answers,
  public.cms_media_assets,
  public.cms_campaigns,
  public.publications,
  public.achievements,
  public.faculty_profiles,
  public.admission_intakes,
  public.seat_quotas,
  public.applications,
  public.application_documents,
  public.enquiries,
  public.visit_slots,
  public.alumni_registrations,
  public.job_vacancies,
  public.job_applications,
  public.store_products
TO authenticated;
GRANT INSERT ON TABLE public.application_events TO authenticated;

CREATE POLICY "pages_write_cms" ON public.pages FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "pages_update_cms" ON public.pages FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "page_revisions_insert_cms" ON public.page_revisions FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "page_revisions_update_cms" ON public.page_revisions FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.review') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.review') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "notices_insert_cms" ON public.notices FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "notices_update_cms" ON public.notices FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "calendar_insert_cms" ON public.calendar_events FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "calendar_update_cms" ON public.calendar_events FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "bot_answers_insert_cms" ON public.bot_answers FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "bot_answers_update_cms" ON public.bot_answers FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "cms_media_insert_cms" ON public.cms_media_assets FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "cms_media_update_cms" ON public.cms_media_assets FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "cms_campaigns_insert_cms" ON public.cms_campaigns FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "cms_campaigns_update_cms" ON public.cms_campaigns FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "publications_insert_cms" ON public.publications FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "publications_update_cms" ON public.publications FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "achievements_insert_cms" ON public.achievements FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "achievements_update_cms" ON public.achievements FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "faculty_insert_cms" ON public.faculty_profiles FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));
CREATE POLICY "faculty_update_cms" ON public.faculty_profiles FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.edit') OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "admission_intakes_write" ON public.admission_intakes FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "admission_intakes_update" ON public.admission_intakes FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'));

CREATE POLICY "seat_quotas_write" ON public.seat_quotas FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "seat_quotas_update" ON public.seat_quotas FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.decide') OR app_private.has_capability(school_id, 'settings.manage'));

CREATE POLICY "applications_update_staff" ON public.applications FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.review'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "app_events_insert_staff" ON public.application_events FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "app_docs_update_staff" ON public.application_documents FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.review'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "enquiries_update_staff" ON public.enquiries FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.review'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.review'));
CREATE POLICY "visit_slots_write" ON public.visit_slots FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'admission.review') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "visit_slots_update" ON public.visit_slots FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'admission.review') OR app_private.has_capability(school_id, 'settings.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'admission.review') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "alumni_update_staff" ON public.alumni_registrations FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'cms.publish') OR app_private.has_capability(school_id, 'settings.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'cms.publish') OR app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "job_vacancies_write_hr" ON public.job_vacancies FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'hr.manage'));
CREATE POLICY "job_vacancies_update_hr" ON public.job_vacancies FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'hr.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'hr.manage'));
CREATE POLICY "job_apps_update_hr" ON public.job_applications FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'hr.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'hr.manage'));
CREATE POLICY "store_products_write" ON public.store_products FOR INSERT TO authenticated
  WITH CHECK (app_private.has_capability(school_id, 'settings.manage'));
CREATE POLICY "store_products_update" ON public.store_products FOR UPDATE TO authenticated
  USING (app_private.has_capability(school_id, 'settings.manage'))
  WITH CHECK (app_private.has_capability(school_id, 'settings.manage'));

-- Re-assert zero excess TRUNCATE/TRIGGER/REFERENCES/DELETE grants on new tables
REVOKE TRUNCATE, TRIGGER, REFERENCES, DELETE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
