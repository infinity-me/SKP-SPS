-- 20261220000004_academics_cms_messaging.sql
-- SKP School OS 2.0 — Phases 5–6: Attendance, Exams/Marks, CMS Revisions, Deterministic Bot, Inbox/Outbox, Private Storage

-- ─── Attendance ─────────────────────────────────────────────────────────────
CREATE TABLE public.attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  section_id uuid NOT NULL,
  session_date date NOT NULL,
  period integer,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'finalised', 'corrected')),
  roster_version integer NOT NULL DEFAULT 1,
  finalised_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finalised_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_att_session_section_date_period
  ON public.attendance_sessions (school_id, section_id, session_date, COALESCE(period, 0));

CREATE TABLE public.attendance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  session_id uuid NOT NULL,
  enrolment_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave')),
  marked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, session_id, enrolment_id),
  FOREIGN KEY (school_id, session_id) REFERENCES public.attendance_sessions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT
);

-- ─── Examinations, Grading & Marks ──────────────────────────────────────────
CREATE TABLE public.grading_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  rules jsonb NOT NULL, -- approved grade bands, rounding step, exempt/absent rules
  effective_from date NOT NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE public.examinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  term_id uuid NOT NULL,
  grading_version_id uuid NOT NULL,
  name text NOT NULL,
  state text NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'scheduled', 'marks_open', 'review', 'locked', 'published')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, term_id) REFERENCES public.terms(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, grading_version_id) REFERENCES public.grading_versions(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.papers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  examination_id uuid NOT NULL,
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  max_score numeric(7,2) NOT NULL CHECK (max_score > 0),
  weight numeric(6,2) NOT NULL DEFAULT 100 CHECK (weight > 0),
  pass_score numeric(7,2) CHECK (pass_score IS NULL OR (pass_score >= 0 AND pass_score <= max_score)),
  UNIQUE (school_id, id),
  UNIQUE (school_id, examination_id, section_id, subject_id),
  FOREIGN KEY (school_id, examination_id) REFERENCES public.examinations(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  paper_id uuid NOT NULL,
  enrolment_id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  outcome text NOT NULL CHECK (outcome IN ('scored', 'absent', 'exempt', 'missing')),
  score numeric(7,2),
  entered_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((outcome = 'scored' AND score IS NOT NULL AND score >= 0) OR (outcome <> 'scored' AND score IS NULL)),
  UNIQUE (school_id, paper_id, enrolment_id, revision),
  FOREIGN KEY (school_id, paper_id) REFERENCES public.papers(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  examination_id uuid NOT NULL,
  enrolment_id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'approved', 'released', 'superseded')),
  snapshot jsonb NOT NULL,
  released_at timestamptz,
  UNIQUE (school_id, examination_id, enrolment_id, revision),
  FOREIGN KEY (school_id, examination_id) REFERENCES public.examinations(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT
);

-- ─── CMS Pages & Deterministic Bot ──────────────────────────────────────────
CREATE TABLE public.pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  slug text NOT NULL,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  published_revision_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, slug, locale)
);

CREATE TABLE public.page_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  page_id uuid NOT NULL,
  revision_no integer NOT NULL,
  title text NOT NULL,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'archived')),
  publish_at timestamptz,
  expire_at timestamptz,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, page_id, revision_no),
  FOREIGN KEY (school_id, page_id) REFERENCES public.pages(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.bot_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  intent_key text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('en', 'hi', 'hinglish')),
  trigger_phrases text[] NOT NULL,
  answer_text text NOT NULL,
  action_link text,
  priority integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  effective_from date,
  effective_until date,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ─── In-App Inbox & Durable Event Outbox ────────────────────────────────────
CREATE TABLE public.inbox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  recipient_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  event_key text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  action_link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_inbox_recipient_unread ON public.inbox_messages (recipient_profile_id, created_at DESC) WHERE read_at IS NULL;

CREATE TABLE public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  event_id uuid NOT NULL,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'email', 'whatsapp', 'push')),
  template_key text NOT NULL,
  template_version integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'accepted', 'delivered', 'failed', 'bounced', 'suppressed', 'manual_required')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, recipient_id, channel, template_version)
);

CREATE INDEX idx_outbox_ready ON public.notification_outbox (status, next_attempt_at)
  WHERE status IN ('queued', 'failed');

CREATE TABLE public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, provider_event_id)
);

-- ─── RLS Policies (Default-Deny) ────────────────────────────────────────────
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;

-- Published CMS & approved bot answers: readable by anon/authenticated (no drafts leaked!)
CREATE POLICY "pages_select_published" ON public.pages
  FOR SELECT TO anon, authenticated
  USING (published_revision_id IS NOT NULL);

CREATE POLICY "page_revisions_select_published_or_cms" ON public.page_revisions
  FOR SELECT TO anon, authenticated
  USING (
    (status = 'published'
     AND (publish_at IS NULL OR publish_at <= now())
     AND (expire_at IS NULL OR expire_at > now()))
    OR app_private.has_capability(school_id, 'cms.publish')
  );

CREATE POLICY "bot_answers_select_approved" ON public.bot_answers
  FOR SELECT TO anon, authenticated
  USING (
    (status = 'approved'
     AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
     AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
    OR app_private.has_capability(school_id, 'cms.publish')
  );

-- Inbox: strictly recipient's own rows
CREATE POLICY "inbox_select_self" ON public.inbox_messages
  FOR SELECT TO authenticated
  USING (recipient_profile_id = app_private.current_profile_id());

CREATE POLICY "inbox_update_mark_read" ON public.inbox_messages
  FOR UPDATE TO authenticated
  USING (recipient_profile_id = app_private.current_profile_id())
  WITH CHECK (recipient_profile_id = app_private.current_profile_id());

-- Report snapshots: ONLY released snapshots for self or academic guardian
CREATE POLICY "reports_select_released_scoped" ON public.report_snapshots
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'marks.publish')
    OR (
      state = 'released'
      AND EXISTS (
        SELECT 1 FROM public.enrolments e
        JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
        WHERE e.id = report_snapshots.enrolment_id AND e.school_id = report_snapshots.school_id
          AND (s.profile_id = app_private.current_profile_id()
               OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
      )
    )
  );

-- ─── Private Storage Buckets (Zero Public Access for Restricted Docs!) ──────
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('student-documents', 'student-documents', false),
  ('payment-proofs', 'payment-proofs', false),
  ('staff-records', 'staff-records', false),
  ('application-files', 'application-files', false),
  ('public-media', 'public-media', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "public_media_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'public-media');
