-- 20261231000022_phase5_academics_teacher_family.sql
-- SKP School OS 2.0 — Phase 5: Academics, Timetable, Attendance, Learning, Exams, Report Revisions & Family Actions
-- Forward-only additive migration ordered strictly after 20261231000021_phase4_f_corrections.sql.
-- Preserves all existing records, roles, MFA rules, and Phase 1-4 boundaries.
-- Zero seed/demo rows inserted. Zero anon access to private academic/family data.
-- Does NOT auto-grant marks.publish, results.publish, results.correct, or cases.family.handle to `admin`.

-- ─── P5-B: Scoped Academic & Family Permission Catalogue Additions ───────────

INSERT INTO public.permissions (code, description) VALUES
  ('academics.timetable.manage', 'Configure rooms, period grids, drafts, approvals and publish timetables'),
  ('academics.substitute.manage', 'Review teacher leave and publish time-scoped lesson substitutions'),
  ('learning.manage', 'Manage lesson topics, plans, assignments, feedback, questions and practice quizzes'),
  ('learning.submit', 'Submit own homework and practice quiz attempts'),
  ('family.leave.request', 'Submit or withdraw leave requests for self or permitted linked child'),
  ('family.leave.review', 'Review and decide student leave requests'),
  ('family.consent.respond', 'Respond to published activity consent forms for permitted linked child'),
  ('family.ptm.manage', 'Publish PTM slots and view scheduled bookings'),
  ('family.ptm.book', 'Book, reschedule, or cancel PTM slots for permitted linked child'),
  ('cases.family.submit', 'Submit help, feedback, attendance correction, or confidential grievance'),
  ('cases.family.handle', 'Review and respond to assigned family cases and confidential grievances'),
  ('reports.reissue', 'Approve and reissue corrected published report card revisions')
ON CONFLICT (code) DO NOTHING;

-- Map strictly to scoped roles (NEVER auto-grant marks.publish/results.publish/cases.family.handle to admin!)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('academic_coordinator', 'academics.timetable.manage'),
  ('academic_coordinator', 'academics.substitute.manage'),
  ('academic_coordinator', 'learning.manage'),
  ('academic_coordinator', 'family.leave.review'),
  ('academic_coordinator', 'family.ptm.manage'),
  ('academic_coordinator', 'reports.reissue'),
  ('principal', 'academics.timetable.manage'),
  ('principal', 'academics.substitute.manage'),
  ('principal', 'family.leave.review'),
  ('principal', 'family.ptm.manage'),
  ('principal', 'cases.family.handle'),
  ('principal', 'reports.reissue'),
  ('teacher', 'learning.manage'),
  ('teacher', 'family.leave.review'),
  ('teacher', 'family.ptm.manage'),
  ('student', 'learning.submit'),
  ('student', 'family.leave.request'),
  ('student', 'cases.family.submit'),
  ('guardian', 'family.leave.request'),
  ('guardian', 'family.consent.respond'),
  ('guardian', 'family.ptm.book'),
  ('guardian', 'cases.family.submit')
) AS m(role_code, perm_code)
JOIN public.roles r ON r.code = m.role_code
JOIN public.permissions p ON p.code = m.perm_code
ON CONFLICT DO NOTHING;

-- ─── P5-A: School Setup, Policies, Rooms, Period Grid & Subject Offerings ────

-- Prevent overlapping terms inside the same academic year (btree_gist in extensions)
DO $$
BEGIN
  PERFORM set_config('search_path', 'public, extensions', true);
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'excl_terms_no_overlap') THEN
    ALTER TABLE public.terms
      ADD CONSTRAINT excl_terms_no_overlap
      EXCLUDE USING gist (
        school_id WITH =,
        academic_year_id WITH =,
        daterange(starts_on, ends_on, '[]') WITH &&
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.academic_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('attendance', 'grading', 'promotion', 'calendar')),
  code text NOT NULL,
  label text NOT NULL,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  effective_from date NOT NULL,
  effective_to date,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  UNIQUE (school_id, id),
  UNIQUE (school_id, kind, code)
);
CREATE INDEX IF NOT EXISTS idx_acad_pol_lookup ON public.academic_policies (school_id, kind, status, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_acad_pol_created_by ON public.academic_policies (created_by);
CREATE INDEX IF NOT EXISTS idx_acad_pol_approved_by ON public.academic_policies (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'classroom' CHECK (kind IN ('classroom', 'lab', 'hall', 'ground')),
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 500),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, code),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_rooms_branch ON public.rooms (school_id, branch_id) WHERE branch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.period_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7), -- 1=Mon..7=Sun
  slot_order integer NOT NULL CHECK (slot_order > 0),
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'period' CHECK (kind IN ('assembly', 'period', 'break', 'lunch')),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  CHECK (ends_at > starts_at),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, day_of_week, slot_order),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_period_slots_ay ON public.period_slots (school_id, academic_year_id, day_of_week, slot_order);

CREATE TABLE IF NOT EXISTS public.subject_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  weekly_periods integer NOT NULL DEFAULT 5 CHECK (weekly_periods BETWEEN 0 AND 40),
  requires_lab boolean NOT NULL DEFAULT false,
  is_elective boolean NOT NULL DEFAULT false,
  elective_group text,
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, class_id, subject_id),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_so_ay ON public.subject_offerings (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_so_class ON public.subject_offerings (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_so_subject ON public.subject_offerings (school_id, subject_id);

CREATE TABLE IF NOT EXISTS public.teacher_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  period_slot_id uuid NOT NULL,
  is_available boolean NOT NULL DEFAULT false,
  reason text,
  UNIQUE (school_id, academic_year_id, teacher_profile_id, period_slot_id),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, period_slot_id) REFERENCES public.period_slots(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_ta_teacher ON public.teacher_availability (school_id, teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_ta_slot ON public.teacher_availability (school_id, period_slot_id);
CREATE INDEX IF NOT EXISTS idx_ta_ay ON public.teacher_availability (school_id, academic_year_id);

ALTER TABLE public.teaching_assignments
  ADD COLUMN IF NOT EXISTS valid_from date NOT NULL DEFAULT DATE '2020-01-01',
  ADD COLUMN IF NOT EXISTS valid_to date,
  ADD COLUMN IF NOT EXISTS is_class_mentor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended'));

-- ─── P5-C: Timetable Versions, Entries, Teacher Leave & Substitutions ────────

CREATE TABLE IF NOT EXISTS public.timetable_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  version_no integer NOT NULL CHECK (version_no > 0),
  label text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'published', 'superseded')),
  effective_from date NOT NULL,
  effective_to date,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, version_no),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_ttv_ay ON public.timetable_versions (school_id, academic_year_id, status);
CREATE INDEX IF NOT EXISTS idx_ttv_created_by ON public.timetable_versions (created_by);
CREATE INDEX IF NOT EXISTS idx_ttv_approved_by ON public.timetable_versions (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.timetable_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  room_id uuid,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  period_slot_id uuid NOT NULL,
  is_fixed boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, version_id) REFERENCES public.timetable_versions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, room_id) REFERENCES public.rooms(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, period_slot_id) REFERENCES public.period_slots(school_id, id) ON DELETE RESTRICT
);
-- Hard DB uniqueness blocks double-booked section, teacher, or room in an active version!
CREATE UNIQUE INDEX IF NOT EXISTS uq_tte_section_slot ON public.timetable_entries (school_id, version_id, section_id, day_of_week, period_slot_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_tte_teacher_slot ON public.timetable_entries (school_id, version_id, teacher_profile_id, day_of_week, period_slot_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_tte_room_slot ON public.timetable_entries (school_id, version_id, room_id, day_of_week, period_slot_id) WHERE status = 'active' AND room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tte_version ON public.timetable_entries (school_id, version_id);
CREATE INDEX IF NOT EXISTS idx_tte_section ON public.timetable_entries (school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_tte_subject ON public.timetable_entries (school_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_tte_teacher ON public.timetable_entries (school_id, teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_tte_room ON public.timetable_entries (school_id, room_id) WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tte_slot ON public.timetable_entries (school_id, period_slot_id);

CREATE TABLE IF NOT EXISTS public.teacher_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decision_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  UNIQUE (school_id, id)
);
CREATE INDEX IF NOT EXISTS idx_tlr_teacher ON public.teacher_leave_requests (school_id, teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_tlr_reviewed_by ON public.teacher_leave_requests (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.substitutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  timetable_entry_id uuid NOT NULL,
  leave_request_id uuid,
  substitute_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  substitute_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  reason text,
  published_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, timetable_entry_id, substitute_date),
  FOREIGN KEY (school_id, timetable_entry_id) REFERENCES public.timetable_entries(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, leave_request_id) REFERENCES public.teacher_leave_requests(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_sub_entry ON public.substitutions (school_id, timetable_entry_id);
CREATE INDEX IF NOT EXISTS idx_sub_leave ON public.substitutions (school_id, leave_request_id) WHERE leave_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sub_teacher_date ON public.substitutions (school_id, substitute_profile_id, substitute_date, status);
CREATE INDEX IF NOT EXISTS idx_sub_pub_by ON public.substitutions (published_by) WHERE published_by IS NOT NULL;

-- Deterministic UUID helper backed by pgcrypto SHA-256 (avoids uuid-ossp dependency)
CREATE OR REPLACE FUNCTION app_private.deterministic_uuid(p_key text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT (
    substr(h, 1, 8) || '-' ||
    substr(h, 9, 4) || '-' ||
    '5' || substr(h, 14, 3) || '-' ||
    'a' || substr(h, 18, 3) || '-' ||
    substr(h, 21, 12)
  )::uuid
  FROM (SELECT encode(extensions.digest(p_key, 'sha256'), 'hex') AS h) sub;
$$;
REVOKE ALL ON FUNCTION app_private.deterministic_uuid(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.deterministic_uuid(text) TO authenticated, service_role;

-- Helper checking live teaching assignment OR active published substitution on a specific date!
CREATE OR REPLACE FUNCTION app_private.is_teacher_for_section_date(
  p_school_id uuid,
  p_section_id uuid,
  p_on_date date,
  p_subject_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teaching_assignments ta
    WHERE ta.school_id = p_school_id
      AND ta.section_id = p_section_id
      AND ta.teacher_profile_id = app_private.current_profile_id()
      AND ta.status = 'active'
      AND (p_subject_id IS NULL OR ta.subject_id = p_subject_id)
      AND ta.valid_from <= p_on_date
      AND (ta.valid_to IS NULL OR ta.valid_to >= p_on_date)
  )
  OR EXISTS (
    SELECT 1 FROM public.substitutions sb
    JOIN public.timetable_entries te ON te.id = sb.timetable_entry_id AND te.school_id = sb.school_id
    WHERE sb.school_id = p_school_id
      AND te.section_id = p_section_id
      AND (p_subject_id IS NULL OR te.subject_id = p_subject_id)
      AND sb.substitute_profile_id = app_private.current_profile_id()
      AND sb.substitute_date = p_on_date
      AND sb.status = 'published'
  );
$$;
REVOKE ALL ON FUNCTION app_private.is_teacher_for_section_date(uuid, uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_teacher_for_section_date(uuid, uuid, date, uuid) TO authenticated, service_role;

-- ─── P5-D: Attendance Extensions & Correction History ───────────────────────

ALTER TABLE public.attendance_sessions
  ADD COLUMN IF NOT EXISTS subject_id uuid,
  ADD COLUMN IF NOT EXISTS timetable_entry_id uuid,
  ADD COLUMN IF NOT EXISTS attendance_mode text NOT NULL DEFAULT 'daily' CHECK (attendance_mode IN ('daily', 'period')),
  ADD COLUMN IF NOT EXISTS policy_id uuid,
  ADD COLUMN IF NOT EXISTS is_cancelled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancelled_reason text;

ALTER TABLE public.attendance_sessions DROP CONSTRAINT IF EXISTS att_sess_subject_fk;
ALTER TABLE public.attendance_sessions ADD CONSTRAINT att_sess_subject_fk
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT;
ALTER TABLE public.attendance_sessions DROP CONSTRAINT IF EXISTS att_sess_tte_fk;
ALTER TABLE public.attendance_sessions ADD CONSTRAINT att_sess_tte_fk
  FOREIGN KEY (school_id, timetable_entry_id) REFERENCES public.timetable_entries(school_id, id) ON DELETE RESTRICT;
ALTER TABLE public.attendance_sessions DROP CONSTRAINT IF EXISTS att_sess_policy_fk;
ALTER TABLE public.attendance_sessions ADD CONSTRAINT att_sess_policy_fk
  FOREIGN KEY (school_id, policy_id) REFERENCES public.academic_policies(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_att_sess_subject ON public.attendance_sessions (school_id, subject_id) WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_att_sess_tte ON public.attendance_sessions (school_id, timetable_entry_id) WHERE timetable_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_att_sess_policy ON public.attendance_sessions (school_id, policy_id) WHERE policy_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  entry_id uuid NOT NULL REFERENCES public.attendance_entries(id) ON DELETE RESTRICT,
  enrolment_id uuid NOT NULL,
  prior_status text NOT NULL CHECK (prior_status IN ('present', 'absent', 'late', 'leave')),
  new_status text NOT NULL CHECK (new_status IN ('present', 'absent', 'late', 'leave')),
  reason text NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, session_id) REFERENCES public.attendance_sessions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_att_corr_sess ON public.attendance_corrections (school_id, session_id);
CREATE INDEX IF NOT EXISTS idx_att_corr_entry ON public.attendance_corrections (entry_id);
CREATE INDEX IF NOT EXISTS idx_att_corr_enrol ON public.attendance_corrections (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_att_corr_req_by ON public.attendance_corrections (requested_by);
CREATE INDEX IF NOT EXISTS idx_att_corr_app_by ON public.attendance_corrections (approved_by) WHERE approved_by IS NOT NULL;

-- Atomic Attendance Finalisation RPC (idempotent replay, optimistic lock, no unmarked->absent, single absence alert!)
CREATE OR REPLACE FUNCTION public.academics_finalise_attendance(
  p_school_id uuid,
  p_session_id uuid,
  p_expected_version integer,
  p_entries jsonb -- [{ enrolmentId, status, reason }]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.attendance_sessions%ROWTYPE;
  v_entry jsonb;
  v_enrol_id uuid;
  v_status text;
  v_reason text;
  v_req_count integer;
  v_marked_count integer := 0;
  v_student_id uuid;
  v_student_name text;
  v_g RECORD;
  v_event_id uuid;
  v_alerts integer := 0;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_sess FROM public.attendance_sessions
  WHERE id = p_session_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'attendance.correct')
    OR (app_private.has_capability(p_school_id, 'attendance.finalise')
        AND app_private.is_teacher_for_section_date(p_school_id, v_sess.section_id, v_sess.session_date, v_sess.subject_id))
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- Idempotent replay of already-finalised session produces zero duplicate entries or alerts!
  IF v_sess.state IN ('finalised', 'corrected') THEN
    SELECT count(*) INTO v_marked_count FROM public.attendance_entries
    WHERE school_id = p_school_id AND session_id = v_sess.id;
    RETURN jsonb_build_object('replayed', true, 'sessionId', v_sess.id, 'state', v_sess.state, 'markedCount', v_marked_count, 'alertsQueued', 0);
  END IF;

  IF v_sess.is_cancelled THEN RAISE EXCEPTION 'SESSION_CANCELLED' USING ERRCODE = '22023'; END IF;
  IF p_expected_version IS NOT NULL AND v_sess.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  -- Count eligible active roster effective on session_date
  SELECT count(*) INTO v_req_count FROM public.enrolments e
  WHERE e.school_id = p_school_id AND e.section_id = v_sess.section_id
    AND e.status IN ('active', 'promoted')
    AND e.effective_from <= v_sess.session_date
    AND (e.effective_to IS NULL OR e.effective_to >= v_sess.session_date);

  IF p_entries IS NULL OR jsonb_array_length(p_entries) < v_req_count THEN
    RAISE EXCEPTION 'INCOMPLETE_REGISTER' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
    v_enrol_id := (v_entry->>'enrolmentId')::uuid;
    v_status := v_entry->>'status';
    v_reason := NULLIF(trim(COALESCE(v_entry->>'reason', '')), '');
    IF v_status NOT IN ('present', 'absent', 'late', 'leave') THEN
      RAISE EXCEPTION 'INVALID_ATTENDANCE_STATUS' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.attendance_entries (school_id, session_id, enrolment_id, status, marked_by, reason)
    VALUES (p_school_id, v_sess.id, v_enrol_id, v_status, v_actor, v_reason)
    ON CONFLICT (school_id, session_id, enrolment_id) DO UPDATE
      SET status = EXCLUDED.status, marked_by = v_actor, reason = EXCLUDED.reason, version = public.attendance_entries.version + 1, updated_at = now();
    v_marked_count := v_marked_count + 1;

    -- Queue single in-app absence alert ONLY after finalisation, strictly to active academic-scoped guardians!
    IF v_status = 'absent' THEN
      SELECT e.student_id, s.full_name INTO v_student_id, v_student_name
      FROM public.enrolments e JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
      WHERE e.id = v_enrol_id AND e.school_id = p_school_id;

      v_event_id := app_private.deterministic_uuid('att.absent:' || v_sess.id::text || ':' || v_enrol_id::text);
      FOR v_g IN
        SELECT g.profile_id
        FROM public.guardian_student_links gsl
        JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
        WHERE gsl.school_id = p_school_id AND gsl.student_id = v_student_id
          AND gsl.revoked_at IS NULL
          AND gsl.starts_at <= v_sess.session_date
          AND (gsl.ends_at IS NULL OR gsl.ends_at >= v_sess.session_date)
          AND 'academic' = ANY(gsl.scopes)
          AND g.profile_id IS NOT NULL
      LOOP
        INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
        VALUES (
          p_school_id, v_event_id, v_g.profile_id, 'in_app', 'attendance.absent',
          jsonb_build_object('studentId', v_student_id, 'sessionId', v_sess.id, 'sessionDate', v_sess.session_date),
          'delivered'
        ) ON CONFLICT DO NOTHING;

        IF FOUND THEN
          INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
          VALUES (
            p_school_id, v_g.profile_id, 'attendance.absent',
            'Absence recorded for ' || COALESCE(v_student_name, 'your child'),
            'Marked absent on ' || v_sess.session_date::text || '. Open Academics to view details or request a correction.',
            '/parent?tab=academics&child=' || v_student_id::text
          );
          v_alerts := v_alerts + 1;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  UPDATE public.attendance_sessions
  SET state = 'finalised', finalised_by = v_actor, finalised_at = now(), version = version + 1, updated_at = now()
  WHERE id = v_sess.id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.attendance.finalised', 'attendance_session', v_sess.id::text, 'Register finalised', jsonb_build_object('markedCount', v_marked_count, 'alertsQueued', v_alerts));

  RETURN jsonb_build_object('replayed', false, 'sessionId', v_sess.id, 'state', 'finalised', 'markedCount', v_marked_count, 'alertsQueued', v_alerts, 'version', v_sess.version + 1);
END;
$$;
REVOKE ALL ON FUNCTION public.academics_finalise_attendance(uuid, uuid, integer, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_finalise_attendance(uuid, uuid, integer, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.academics_correct_attendance(
  p_school_id uuid,
  p_entry_id uuid,
  p_new_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_entry public.attendance_entries%ROWTYPE;
  v_sess public.attendance_sessions%ROWTYPE;
  v_corr_id uuid;
  v_student_id uuid;
  v_student_name text;
  v_g RECORD;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_capability(p_school_id, 'attendance.correct') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_new_status NOT IN ('present', 'absent', 'late', 'leave') THEN
    RAISE EXCEPTION 'INVALID_ATTENDANCE_STATUS' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_entry FROM public.attendance_entries
  WHERE id = p_entry_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ENTRY_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sess FROM public.attendance_sessions
  WHERE id = v_entry.session_id AND school_id = p_school_id FOR UPDATE;

  INSERT INTO public.attendance_corrections (
    school_id, session_id, entry_id, enrolment_id, prior_status, new_status, reason, requested_by, approved_by, status
  ) VALUES (
    p_school_id, v_entry.session_id, v_entry.id, v_entry.enrolment_id, v_entry.status, p_new_status, trim(p_reason), v_actor, v_actor, 'approved'
  ) RETURNING id INTO v_corr_id;

  UPDATE public.attendance_entries
  SET status = p_new_status, reason = trim(p_reason), version = version + 1, updated_at = now()
  WHERE id = v_entry.id;

  UPDATE public.attendance_sessions
  SET state = 'corrected', version = version + 1, updated_at = now()
  WHERE id = v_sess.id;

  SELECT e.student_id, s.full_name INTO v_student_id, v_student_name
  FROM public.enrolments e JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
  WHERE e.id = v_entry.enrolment_id AND e.school_id = p_school_id;

  FOR v_g IN
    SELECT g.profile_id FROM public.guardian_student_links gsl
    JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
    WHERE gsl.school_id = p_school_id AND gsl.student_id = v_student_id
      AND gsl.revoked_at IS NULL AND 'academic' = ANY(gsl.scopes) AND g.profile_id IS NOT NULL
  LOOP
    INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
    VALUES (
      p_school_id, v_g.profile_id, 'attendance.corrected',
      'Attendance updated for ' || COALESCE(v_student_name, 'your child'),
      'Attendance on ' || v_sess.session_date::text || ' changed from ' || v_entry.status || ' to ' || p_new_status || '.',
      '/parent?tab=academics&child=' || v_student_id::text
    );
  END LOOP;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.attendance.corrected', 'attendance_entry', v_entry.id::text, trim(p_reason), jsonb_build_object('priorStatus', v_entry.status, 'newStatus', p_new_status, 'correctionId', v_corr_id));

  RETURN jsonb_build_object('correctionId', v_corr_id, 'priorStatus', v_entry.status, 'newStatus', p_new_status, 'sessionState', 'corrected');
END;
$$;
REVOKE ALL ON FUNCTION public.academics_correct_attendance(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_correct_attendance(uuid, uuid, text, text) TO authenticated;

-- ─── P5-E: Lessons, Assignments, Private Submissions, Question Bank & Quizzes ─

CREATE TABLE IF NOT EXISTS public.lesson_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  code text NOT NULL,
  title text NOT NULL,
  summary text,
  sort_order integer NOT NULL DEFAULT 1,
  is_covered boolean NOT NULL DEFAULT false,
  covered_on date,
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, class_id, subject_id, code),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_lt_lookup ON public.lesson_topics (school_id, academic_year_id, class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_lt_class ON public.lesson_topics (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_lt_subject ON public.lesson_topics (school_id, subject_id);

CREATE TABLE IF NOT EXISTS public.lesson_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  topic_id uuid,
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  planned_date date,
  title text NOT NULL,
  content text NOT NULL DEFAULT '',
  is_template boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, topic_id) REFERENCES public.lesson_topics(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_lp_topic ON public.lesson_plans (school_id, topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lp_section ON public.lesson_plans (school_id, section_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_lp_teacher ON public.lesson_plans (teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_lp_subject ON public.lesson_plans (school_id, subject_id);

CREATE TABLE IF NOT EXISTS public.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  topic_id uuid,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  instructions text NOT NULL DEFAULT '',
  due_at timestamptz,
  max_score numeric(7,2) CHECK (max_score IS NULL OR max_score > 0),
  rubric jsonb NOT NULL DEFAULT '[]'::jsonb,
  allow_late boolean NOT NULL DEFAULT true,
  allowed_mimes text[] NOT NULL DEFAULT ARRAY['application/pdf','image/jpeg','image/png'],
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'scheduled', 'published', 'closed')),
  reopen_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, topic_id) REFERENCES public.lesson_topics(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_asg_sec_state ON public.assignments (school_id, section_id, state, due_at);
CREATE INDEX IF NOT EXISTS idx_asg_subject ON public.assignments (school_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_asg_topic ON public.assignments (school_id, topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asg_teacher ON public.assignments (teacher_profile_id);

CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  assignment_id uuid NOT NULL,
  student_id uuid NOT NULL,
  revision_no integer NOT NULL DEFAULT 1 CHECK (revision_no > 0),
  text_body text,
  file_object_key text,
  file_name text,
  file_mime text,
  file_size bigint,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'reviewed', 'returned', 'resubmitted')),
  score numeric(7,2),
  rubric_scores jsonb,
  feedback text,
  feedback_released_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_late boolean NOT NULL DEFAULT false,
  idempotency_key text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, assignment_id, student_id, revision_no),
  FOREIGN KEY (school_id, assignment_id) REFERENCES public.assignments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem ON public.assignment_submissions (school_id, assignment_id, student_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asg_sub_asg ON public.assignment_submissions (school_id, assignment_id, student_id);
CREATE INDEX IF NOT EXISTS idx_asg_sub_student ON public.assignment_submissions (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_asg_sub_rev_by ON public.assignment_submissions (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL,
  class_id uuid NOT NULL,
  topic_id uuid,
  question_type text NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short')),
  prompt text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_answer text,
  explanation text,
  max_marks numeric(5,2) NOT NULL DEFAULT 1 CHECK (max_marks > 0),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, topic_id) REFERENCES public.lesson_topics(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_qq_lookup ON public.quiz_questions (school_id, class_id, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_qq_subject ON public.quiz_questions (school_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_qq_topic ON public.quiz_questions (school_id, topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_qq_created_by ON public.quiz_questions (created_by);
CREATE INDEX IF NOT EXISTS idx_qq_approved_by ON public.quiz_questions (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  title text NOT NULL,
  instructions text NOT NULL DEFAULT '',
  question_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  attempt_limit integer NOT NULL DEFAULT 1 CHECK (attempt_limit BETWEEN 1 AND 10),
  is_practice boolean NOT NULL DEFAULT true,
  available_from timestamptz,
  available_until timestamptz,
  release_answers_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_quiz_sec ON public.quizzes (school_id, section_id, status);
CREATE INDEX IF NOT EXISTS idx_quiz_subject ON public.quizzes (school_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_quiz_created_by ON public.quizzes (created_by);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  quiz_id uuid NOT NULL,
  student_id uuid NOT NULL,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric(7,2),
  max_score numeric(7,2),
  needs_teacher_review boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, quiz_id, student_id, attempt_no),
  FOREIGN KEY (school_id, quiz_id) REFERENCES public.quizzes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_qa_quiz ON public.quiz_attempts (school_id, quiz_id, student_id);
CREATE INDEX IF NOT EXISTS idx_qa_student ON public.quiz_attempts (school_id, student_id);

-- ─── P5-F: Exam Components, Seating, Report Revisions & Re-evaluation ────────

ALTER TABLE public.grading_versions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved' CHECK (status IN ('draft', 'approved', 'archived')),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_gv_created_by ON public.grading_versions (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gv_approved_by ON public.grading_versions (approved_by) WHERE approved_by IS NOT NULL;

ALTER TABLE public.papers
  ADD COLUMN IF NOT EXISTS component_code text NOT NULL DEFAULT 'MAIN',
  ADD COLUMN IF NOT EXISTS component_type text NOT NULL DEFAULT 'overall' CHECK (component_type IN ('theory', 'practical', 'internal', 'overall')),
  ADD COLUMN IF NOT EXISTS exam_date date,
  ADD COLUMN IF NOT EXISTS starts_at time,
  ADD COLUMN IF NOT EXISTS ends_at time,
  ADD COLUMN IF NOT EXISTS room_id uuid,
  ADD COLUMN IF NOT EXISTS invigilator_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.papers DROP CONSTRAINT IF EXISTS papers_school_id_examination_id_section_id_subject_id_key;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'papers_exam_sec_sub_comp_key') THEN
    ALTER TABLE public.papers ADD CONSTRAINT papers_exam_sec_sub_comp_key
      UNIQUE (school_id, examination_id, section_id, subject_id, component_code);
  END IF;
END $$;
ALTER TABLE public.papers DROP CONSTRAINT IF EXISTS papers_room_fk;
ALTER TABLE public.papers ADD CONSTRAINT papers_room_fk
  FOREIGN KEY (school_id, room_id) REFERENCES public.rooms(school_id, id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_papers_room ON public.papers (school_id, room_id) WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_papers_invig ON public.papers (invigilator_profile_id) WHERE invigilator_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_papers_exam ON public.papers (school_id, examination_id);
CREATE INDEX IF NOT EXISTS idx_papers_sec ON public.papers (school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_papers_sub ON public.papers (school_id, subject_id);

CREATE TABLE IF NOT EXISTS public.exam_seating (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  paper_id uuid NOT NULL,
  enrolment_id uuid NOT NULL,
  seat_label text NOT NULL,
  attendance_status text NOT NULL DEFAULT 'expected' CHECK (attendance_status IN ('expected', 'present', 'absent')),
  UNIQUE (school_id, paper_id, enrolment_id),
  UNIQUE (school_id, paper_id, seat_label),
  FOREIGN KEY (school_id, paper_id) REFERENCES public.papers(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_es_paper ON public.exam_seating (school_id, paper_id);
CREATE INDEX IF NOT EXISTS idx_es_enrol ON public.exam_seating (school_id, enrolment_id);

ALTER TABLE public.report_snapshots
  ADD COLUMN IF NOT EXISTS school_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS released_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS superseded_by_id uuid,
  ADD COLUMN IF NOT EXISTS revision_reason text,
  ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pdf_object_key text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_snapshots_school_id_id_key') THEN
    ALTER TABLE public.report_snapshots ADD CONSTRAINT report_snapshots_school_id_id_key UNIQUE (school_id, id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_report_current_per_exam_enrol
  ON public.report_snapshots (school_id, examination_id, enrolment_id)
  WHERE is_current = true AND state = 'released';
CREATE INDEX IF NOT EXISTS idx_rs_exam ON public.report_snapshots (school_id, examination_id);
CREATE INDEX IF NOT EXISTS idx_rs_enrol ON public.report_snapshots (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_rs_app_by ON public.report_snapshots (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rs_rel_by ON public.report_snapshots (released_by) WHERE released_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.re_evaluation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  examination_id uuid NOT NULL,
  enrolment_id uuid NOT NULL,
  paper_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'under_review', 'approved', 'rejected', 'reissued')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decision_note text,
  new_outcome text CHECK (new_outcome IS NULL OR new_outcome IN ('scored', 'absent', 'exempt')),
  new_score numeric(7,2),
  new_report_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, examination_id) REFERENCES public.examinations(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolment_id) REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, paper_id) REFERENCES public.papers(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_reeval_exam ON public.re_evaluation_requests (school_id, examination_id, status);
CREATE INDEX IF NOT EXISTS idx_reeval_enrol ON public.re_evaluation_requests (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_reeval_paper ON public.re_evaluation_requests (school_id, paper_id);
CREATE INDEX IF NOT EXISTS idx_reeval_req_by ON public.re_evaluation_requests (requested_by);
CREATE INDEX IF NOT EXISTS idx_reeval_rev_by ON public.re_evaluation_requests (reviewed_by) WHERE reviewed_by IS NOT NULL;

-- Atomic Publish Exam Reports RPC (exact weighted math, freezes school + grading policy, single release!)
CREATE OR REPLACE FUNCTION public.academics_publish_exam_reports(
  p_school_id uuid,
  p_examination_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_exam public.examinations%ROWTYPE;
  v_gv public.grading_versions%ROWTYPE;
  v_school jsonb;
  v_enrol RECORD;
  v_paper RECORD;
  v_mark public.marks%ROWTYPE;
  v_w_sum numeric;
  v_wr_sum numeric;
  v_pct numeric;
  v_grade text;
  v_band jsonb;
  v_comp_json jsonb;
  v_snap jsonb;
  v_count integer := 0;
  v_rs_id uuid;
  v_absent_zero boolean;
  v_g RECORD;
  v_ev_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'results.publish')
    OR app_private.has_capability(p_school_id, 'marks.publish')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_exam FROM public.examinations WHERE id = p_examination_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_exam.state = 'published' THEN
    SELECT count(*) INTO v_count FROM public.report_snapshots
    WHERE school_id = p_school_id AND examination_id = v_exam.id AND is_current = true AND state = 'released';
    RETURN jsonb_build_object('replayed', true, 'examinationId', v_exam.id, 'releasedCount', v_count);
  END IF;
  IF v_exam.state NOT IN ('locked', 'review') THEN
    RAISE EXCEPTION 'EXAM_NOT_READY_FOR_PUBLISH' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gv FROM public.grading_versions WHERE id = v_exam.grading_version_id AND school_id = p_school_id;
  v_absent_zero := COALESCE((v_gv.rules->>'absentCountsAsZero')::boolean, true);

  SELECT jsonb_build_object(
    'school_name', sp.school_name, 'village', sp.village, 'road', sp.road,
    'block_city', sp.block_city, 'district', sp.district, 'state', sp.state, 'pin_code', sp.pin_code
  ) INTO v_school
  FROM public.school_settings_public sp WHERE sp.school_id = p_school_id LIMIT 1;

  -- Every enrolment sitting in a section that has papers in this exam
  FOR v_enrol IN
    SELECT DISTINCT e.id AS enrolment_id, e.student_id, e.section_id, e.roll_no, s.full_name, s.admission_no, s.profile_id, c.name AS class_name, sec.name AS section_name
    FROM public.enrolments e
    JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
    JOIN public.sections sec ON sec.id = e.section_id AND sec.school_id = e.school_id
    JOIN public.classes c ON c.id = e.class_id AND c.school_id = e.school_id
    WHERE e.school_id = p_school_id
      AND e.academic_year_id = v_exam.academic_year_id
      AND e.status IN ('active', 'promoted', 'retained')
      AND (e.effective_to IS NULL OR e.effective_to >= (SELECT t.starts_on FROM public.terms t WHERE t.id = v_exam.term_id))
      AND EXISTS (SELECT 1 FROM public.papers p WHERE p.school_id = p_school_id AND p.examination_id = v_exam.id AND p.section_id = e.section_id)
  LOOP
    v_w_sum := 0;
    v_wr_sum := 0;
    v_comp_json := '[]'::jsonb;

    FOR v_paper IN
      SELECT p.*, sub.name AS subject_name
      FROM public.papers p
      JOIN public.subjects sub ON sub.id = p.subject_id AND sub.school_id = p.school_id
      WHERE p.school_id = p_school_id AND p.examination_id = v_exam.id AND p.section_id = v_enrol.section_id
      ORDER BY sub.name, p.component_code
    LOOP
      SELECT * INTO v_mark FROM public.marks m
      WHERE m.school_id = p_school_id AND m.paper_id = v_paper.id AND m.enrolment_id = v_enrol.enrolment_id
      ORDER BY m.revision DESC LIMIT 1;

      IF NOT FOUND OR v_mark.outcome = 'missing' THEN
        RAISE EXCEPTION 'INCOMPLETE_MARKS' USING ERRCODE = '22023';
      END IF;

      IF v_mark.outcome = 'scored' THEN
        v_w_sum := v_w_sum + v_paper.weight;
        v_wr_sum := v_wr_sum + (v_mark.score / v_paper.max_score) * v_paper.weight;
      ELSIF v_mark.outcome = 'absent' AND v_absent_zero THEN
        v_w_sum := v_w_sum + v_paper.weight;
      END IF;

      v_comp_json := v_comp_json || jsonb_build_array(jsonb_build_object(
        'paperId', v_paper.id, 'subjectName', v_paper.subject_name, 'componentCode', v_paper.component_code,
        'componentType', v_paper.component_type, 'maxScore', v_paper.max_score, 'weight', v_paper.weight,
        'outcome', v_mark.outcome, 'score', v_mark.score, 'revision', v_mark.revision
      ));
    END LOOP;

    IF v_w_sum <= 0 THEN RAISE EXCEPTION 'ZERO_ACTIVE_WEIGHT' USING ERRCODE = '22023'; END IF;
    v_pct := round(((v_wr_sum / v_w_sum) * 100)::numeric, COALESCE((v_gv.rules->>'roundingDecimals')::integer, 2));
    v_grade := NULL;
    FOR v_band IN SELECT value FROM jsonb_array_elements(COALESCE(v_gv.rules->'gradeBands', '[]'::jsonb)) ORDER BY (value->>'minPercent')::numeric DESC LOOP
      IF v_pct >= (v_band->>'minPercent')::numeric THEN
        v_grade := v_band->>'grade';
        EXIT;
      END IF;
    END LOOP;

    v_snap := jsonb_build_object(
      'examinationName', v_exam.name,
      'studentName', v_enrol.full_name, 'admissionNo', v_enrol.admission_no,
      'className', v_enrol.class_name, 'sectionName', v_enrol.section_name, 'rollNo', v_enrol.roll_no,
      'percentage', v_pct, 'grade', v_grade, 'components', v_comp_json, 'revision', 1, 'issuedAt', now()
    );

    INSERT INTO public.report_snapshots (
      school_id, examination_id, enrolment_id, revision, state, snapshot,
      school_snapshot, policy_snapshot, approved_by, approved_at, released_by, released_at, is_current
    ) VALUES (
      p_school_id, v_exam.id, v_enrol.enrolment_id, 1, 'released', v_snap,
      COALESCE(v_school, '{}'::jsonb), v_gv.rules, v_actor, now(), v_actor, now(), true
    ) RETURNING id INTO v_rs_id;

    v_count := v_count + 1;
    v_ev_id := app_private.deterministic_uuid('res.rel:' || v_rs_id::text);

    IF v_enrol.profile_id IS NOT NULL THEN
      INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
      VALUES (p_school_id, v_enrol.profile_id, 'results.released', 'Report card published — ' || v_exam.name, 'Your term report card is now available.', '/student/results');
    END IF;
    FOR v_g IN
      SELECT g.profile_id FROM public.guardian_student_links gsl
      JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
      WHERE gsl.school_id = p_school_id AND gsl.student_id = v_enrol.student_id
        AND gsl.revoked_at IS NULL AND 'academic' = ANY(gsl.scopes) AND g.profile_id IS NOT NULL
    LOOP
      INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
      VALUES (p_school_id, v_ev_id, v_g.profile_id, 'in_app', 'results.released', jsonb_build_object('reportId', v_rs_id, 'studentId', v_enrol.student_id), 'delivered')
      ON CONFLICT DO NOTHING;
      IF FOUND THEN
        INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
        VALUES (p_school_id, v_g.profile_id, 'results.released', 'Report published for ' || v_enrol.full_name, v_exam.name || ' report card is ready to view.', '/parent?tab=academics&child=' || v_enrol.student_id::text);
      END IF;
    END LOOP;
  END LOOP;

  UPDATE public.examinations SET state = 'published', published_at = now(), version = version + 1, updated_at = now()
  WHERE id = v_exam.id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.exam.published', 'examination', v_exam.id::text, 'Reports published', jsonb_build_object('releasedCount', v_count));

  RETURN jsonb_build_object('replayed', false, 'examinationId', v_exam.id, 'releasedCount', v_count);
END;
$$;
REVOKE ALL ON FUNCTION public.academics_publish_exam_reports(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_publish_exam_reports(uuid, uuid) TO authenticated;

-- Atomic Re-evaluation Correction & Report Reissue RPC (retains revision 1 untouched!)
CREATE OR REPLACE FUNCTION public.academics_reissue_corrected_report(
  p_school_id uuid,
  p_reeval_id uuid,
  p_new_outcome text,
  p_new_score numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_req public.re_evaluation_requests%ROWTYPE;
  v_old_rs public.report_snapshots%ROWTYPE;
  v_paper public.papers%ROWTYPE;
  v_latest_mark_rev integer;
  v_new_rev integer;
  v_w_sum numeric := 0;
  v_wr_sum numeric := 0;
  v_pct numeric;
  v_grade text;
  v_band jsonb;
  v_comp jsonb := '[]'::jsonb;
  v_p RECORD;
  v_m public.marks%ROWTYPE;
  v_new_rs_id uuid;
  v_absent_zero boolean;
  v_new_snap jsonb;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'results.correct')
    OR app_private.has_capability(p_school_id, 'reports.reissue')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req FROM public.re_evaluation_requests
  WHERE id = p_reeval_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REEVAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status = 'reissued' THEN
    RETURN jsonb_build_object('replayed', true, 'reevalId', v_req.id, 'newReportId', v_req.new_report_id);
  END IF;

  SELECT * INTO v_paper FROM public.papers WHERE id = v_req.paper_id AND school_id = p_school_id;
  IF p_new_outcome = 'scored' AND (p_new_score IS NULL OR p_new_score < 0 OR p_new_score > v_paper.max_score) THEN
    RAISE EXCEPTION 'INVALID_SCORE' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(MAX(revision), 0) + 1 INTO v_latest_mark_rev
  FROM public.marks WHERE school_id = p_school_id AND paper_id = v_paper.id AND enrolment_id = v_req.enrolment_id;

  INSERT INTO public.marks (school_id, paper_id, enrolment_id, revision, outcome, score, entered_by, reason)
  VALUES (p_school_id, v_paper.id, v_req.enrolment_id, v_latest_mark_rev, p_new_outcome,
          CASE WHEN p_new_outcome = 'scored' THEN p_new_score ELSE NULL END, v_actor, trim(p_reason));

  SELECT * INTO v_old_rs FROM public.report_snapshots
  WHERE school_id = p_school_id AND examination_id = v_req.examination_id AND enrolment_id = v_req.enrolment_id AND is_current = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRIOR_REPORT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  -- Freeze original policy snapshot from v_old_rs (later policy changes NEVER rewrite prior reports!)
  v_absent_zero := COALESCE((v_old_rs.policy_snapshot->>'absentCountsAsZero')::boolean, true);

  FOR v_p IN
    SELECT p.*, sub.name AS subject_name FROM public.papers p
    JOIN public.subjects sub ON sub.id = p.subject_id AND sub.school_id = p.school_id
    WHERE p.school_id = p_school_id AND p.examination_id = v_req.examination_id
      AND p.section_id = (SELECT section_id FROM public.enrolments WHERE id = v_req.enrolment_id)
    ORDER BY sub.name, p.component_code
  LOOP
    SELECT * INTO v_m FROM public.marks m
    WHERE m.school_id = p_school_id AND m.paper_id = v_p.id AND m.enrolment_id = v_req.enrolment_id
    ORDER BY m.revision DESC LIMIT 1;

    IF v_m.outcome = 'scored' THEN
      v_w_sum := v_w_sum + v_p.weight;
      v_wr_sum := v_wr_sum + (v_m.score / v_p.max_score) * v_p.weight;
    ELSIF v_m.outcome = 'absent' AND v_absent_zero THEN
      v_w_sum := v_w_sum + v_p.weight;
    END IF;
    v_comp := v_comp || jsonb_build_array(jsonb_build_object(
      'paperId', v_p.id, 'subjectName', v_p.subject_name, 'componentCode', v_p.component_code,
      'componentType', v_p.component_type, 'maxScore', v_p.max_score, 'weight', v_p.weight,
      'outcome', v_m.outcome, 'score', v_m.score, 'revision', v_m.revision
    ));
  END LOOP;

  v_pct := round(((v_wr_sum / v_w_sum) * 100)::numeric, COALESCE((v_old_rs.policy_snapshot->>'roundingDecimals')::integer, 2));
  v_grade := NULL;
  FOR v_band IN SELECT value FROM jsonb_array_elements(COALESCE(v_old_rs.policy_snapshot->'gradeBands', '[]'::jsonb)) ORDER BY (value->>'minPercent')::numeric DESC LOOP
    IF v_pct >= (v_band->>'minPercent')::numeric THEN v_grade := v_band->>'grade'; EXIT; END IF;
  END LOOP;

  v_new_rev := v_old_rs.revision + 1;
  v_new_snap := v_old_rs.snapshot || jsonb_build_object(
    'percentage', v_pct, 'grade', v_grade, 'components', v_comp,
    'revision', v_new_rev, 'revisionReason', trim(p_reason), 'issuedAt', now()
  );

  -- Mark prior revision superseded BEFORE inserting new current row (respects partial unique index!)
  UPDATE public.report_snapshots SET state = 'superseded', is_current = false WHERE id = v_old_rs.id;

  INSERT INTO public.report_snapshots (
    school_id, examination_id, enrolment_id, revision, state, snapshot,
    school_snapshot, policy_snapshot, approved_by, approved_at, released_by, released_at,
    revision_reason, is_current
  ) VALUES (
    p_school_id, v_req.examination_id, v_req.enrolment_id, v_new_rev, 'released', v_new_snap,
    v_old_rs.school_snapshot, v_old_rs.policy_snapshot, v_actor, now(), v_actor, now(),
    trim(p_reason), true
  ) RETURNING id INTO v_new_rs_id;

  UPDATE public.report_snapshots SET superseded_by_id = v_new_rs_id WHERE id = v_old_rs.id;

  UPDATE public.re_evaluation_requests
  SET status = 'reissued', reviewed_by = v_actor, decision_note = trim(p_reason),
      new_outcome = p_new_outcome, new_score = CASE WHEN p_new_outcome = 'scored' THEN p_new_score ELSE NULL END,
      new_report_id = v_new_rs_id, resolved_at = now()
  WHERE id = v_req.id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.report.reissued', 'report_snapshot', v_new_rs_id::text, trim(p_reason),
          jsonb_build_object('priorReportId', v_old_rs.id, 'revision', v_new_rev, 'percentage', v_pct));

  RETURN jsonb_build_object('replayed', false, 'priorReportId', v_old_rs.id, 'newReportId', v_new_rs_id, 'revision', v_new_rev, 'percentage', v_pct, 'grade', v_grade);
END;
$$;
REVOKE ALL ON FUNCTION public.academics_reissue_corrected_report(uuid, uuid, text, numeric, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_reissue_corrected_report(uuid, uuid, text, numeric, text) TO authenticated;

-- ─── P5-H: Leave, Consents, PTM Slots, Class Notices & Confidential Cases ────

CREATE TABLE IF NOT EXISTS public.student_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text NOT NULL,
  evidence_object_key text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decision_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_slr_student ON public.student_leave_requests (school_id, student_id, status);
CREATE INDEX IF NOT EXISTS idx_slr_req_by ON public.student_leave_requests (requested_by);
CREATE INDEX IF NOT EXISTS idx_slr_rev_by ON public.student_leave_requests (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.consent_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  section_id uuid,
  title text NOT NULL,
  activity_details text NOT NULL,
  deadline_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cf_sec ON public.consent_forms (school_id, section_id) WHERE section_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cf_created_by ON public.consent_forms (created_by);

CREATE TABLE IF NOT EXISTS public.consent_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  form_id uuid NOT NULL,
  form_version integer NOT NULL DEFAULT 1,
  student_id uuid NOT NULL,
  responder_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('approved', 'declined')),
  note text,
  responded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, form_id, form_version, student_id),
  FOREIGN KEY (school_id, form_id) REFERENCES public.consent_forms(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cr_form ON public.consent_responses (school_id, form_id);
CREATE INDEX IF NOT EXISTS idx_cr_student ON public.consent_responses (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_cr_resp_by ON public.consent_responses (responder_profile_id);

CREATE TABLE IF NOT EXISTS public.ptm_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  slot_date date NOT NULL,
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  room_label text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'booked', 'cancelled')),
  booked_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  booked_student_id uuid,
  booked_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_at > starts_at),
  UNIQUE (school_id, id),
  UNIQUE (school_id, teacher_profile_id, slot_date, starts_at),
  FOREIGN KEY (school_id, booked_student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_ptm_lookup ON public.ptm_slots (school_id, slot_date, status);
CREATE INDEX IF NOT EXISTS idx_ptm_teacher ON public.ptm_slots (teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_ptm_booked_by ON public.ptm_slots (booked_by_profile_id) WHERE booked_by_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ptm_student ON public.ptm_slots (school_id, booked_student_id) WHERE booked_student_id IS NOT NULL;

-- Atomic PTM booking RPC (one concurrent winner + prevents guardian/sibling overlap!)
CREATE OR REPLACE FUNCTION public.family_book_ptm_slot(
  p_school_id uuid,
  p_slot_id uuid,
  p_student_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_slot public.ptm_slots%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_guardian_scope(p_school_id, p_student_id, 'ptm')
     AND NOT app_private.has_guardian_scope(p_school_id, p_student_id, 'academic') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_slot FROM public.ptm_slots
  WHERE id = p_slot_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SLOT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_slot.status <> 'open' THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE' USING ERRCODE = '23505';
  END IF;

  -- Block guardian overlapping booking across siblings on same date/time!
  IF EXISTS (
    SELECT 1 FROM public.ptm_slots s
    WHERE s.school_id = p_school_id AND s.status = 'booked'
      AND s.booked_by_profile_id = v_actor
      AND s.slot_date = v_slot.slot_date
      AND (s.starts_at < v_slot.ends_at AND s.ends_at > v_slot.starts_at)
  ) THEN
    RAISE EXCEPTION 'PTM_TIME_CLASH' USING ERRCODE = '23505';
  END IF;

  UPDATE public.ptm_slots
  SET status = 'booked', booked_by_profile_id = v_actor, booked_student_id = p_student_id,
      booked_at = now(), version = version + 1
  WHERE id = v_slot.id;

  INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
  VALUES
    (p_school_id, v_actor, 'ptm.booked', 'PTM slot confirmed', 'Booked on ' || v_slot.slot_date::text || ' at ' || v_slot.starts_at::text, '/parent?tab=tasks&child=' || p_student_id::text),
    (p_school_id, v_slot.teacher_profile_id, 'ptm.booked', 'New PTM booking', 'Guardian booked ' || v_slot.slot_date::text || ' at ' || v_slot.starts_at::text, '/teacher/notice');

  RETURN jsonb_build_object('slotId', v_slot.id, 'status', 'booked', 'slotDate', v_slot.slot_date, 'startsAt', v_slot.starts_at);
END;
$$;
REVOKE ALL ON FUNCTION public.family_book_ptm_slot(uuid, uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.family_book_ptm_slot(uuid, uuid, uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.class_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  author_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  body text NOT NULL,
  reply_hours text,
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cn_sec ON public.class_notices (school_id, section_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_cn_author ON public.class_notices (author_profile_id);

CREATE TABLE IF NOT EXISTS public.family_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  case_ref text NOT NULL,
  category text NOT NULL CHECK (category IN ('feedback', 'help', 'attendance_correction', 'grievance')),
  student_id uuid,
  opened_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_confidential boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'escalated', 'resolved', 'closed')),
  subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, case_ref),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_fc_opened_by ON public.family_cases (school_id, opened_by);
CREATE INDEX IF NOT EXISTS idx_fc_assigned_to ON public.family_cases (assigned_to) WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fc_student ON public.family_cases (school_id, student_id) WHERE student_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.family_case_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  case_id uuid NOT NULL,
  author_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_staff_internal boolean NOT NULL DEFAULT false,
  body text NOT NULL,
  attachment_object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, case_id) REFERENCES public.family_cases(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_fcm_case ON public.family_case_messages (school_id, case_id, created_at);
CREATE INDEX IF NOT EXISTS idx_fcm_author ON public.family_case_messages (author_profile_id);

-- ─── Private Storage Bucket for Academic Work, Leave Evidence & Report PDFs ──
INSERT INTO storage.buckets (id, name, public)
VALUES ('academic-files', 'academic-files', false)
ON CONFLICT (id) DO NOTHING;

-- ─── RLS & Least-Privilege Grants Across ALL New Phase 5 Tables ──────────────

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'academic_policies', 'rooms', 'period_slots', 'subject_offerings', 'teacher_availability',
    'timetable_versions', 'timetable_entries', 'teacher_leave_requests', 'substitutions',
    'attendance_corrections', 'lesson_topics', 'lesson_plans', 'assignments', 'assignment_submissions',
    'quiz_questions', 'quizzes', 'quiz_attempts', 'exam_seating', 're_evaluation_requests',
    'student_leave_requests', 'consent_forms', 'consent_responses', 'ptm_slots', 'class_notices',
    'family_cases', 'family_case_messages'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO service_role', t);
    EXECUTE format('REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM service_role', t);
  END LOOP;
END $$;

-- Strictly append-only: revoke UPDATE on correction/message logs from service_role too
REVOKE UPDATE ON TABLE
  public.attendance_corrections,
  public.family_case_messages,
  public.report_snapshots
FROM service_role;

-- Scoped SELECT policies (never leak confidential grievances, internal notes, unreleased marks, or quiz keys!)
CREATE POLICY "acad_pol_read" ON public.academic_policies FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));
CREATE POLICY "rooms_read" ON public.rooms FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));
CREATE POLICY "period_slots_read" ON public.period_slots FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));
CREATE POLICY "subject_offerings_read" ON public.subject_offerings FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));
CREATE POLICY "teacher_avail_read" ON public.teacher_availability FOR SELECT TO authenticated
  USING (teacher_profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'academics.timetable.manage'));
CREATE POLICY "ttv_read" ON public.timetable_versions FOR SELECT TO authenticated
  USING (status = 'published' OR app_private.has_capability(school_id, 'academics.timetable.manage') OR app_private.has_capability(school_id, 'reports.management'));
CREATE POLICY "tte_read" ON public.timetable_entries FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.timetable_versions tv WHERE tv.id = version_id AND tv.status = 'published')
    OR app_private.has_capability(school_id, 'academics.timetable.manage')
  );
CREATE POLICY "tlr_read" ON public.teacher_leave_requests FOR SELECT TO authenticated
  USING (teacher_profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'academics.substitute.manage') OR app_private.has_capability(school_id, 'hr.read'));
CREATE POLICY "sub_read" ON public.substitutions FOR SELECT TO authenticated
  USING (
    (substitute_profile_id = app_private.current_profile_id() AND status = 'published')
    OR app_private.has_capability(school_id, 'academics.substitute.manage')
  );
CREATE POLICY "att_corr_read" ON public.attendance_corrections FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'attendance.correct')
    OR requested_by = app_private.current_profile_id()
    OR EXISTS (
      SELECT 1 FROM public.enrolments e JOIN public.students s ON s.id = e.student_id
      WHERE e.id = enrolment_id AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
    )
  );
CREATE POLICY "lt_read" ON public.lesson_topics FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));
CREATE POLICY "lp_read" ON public.lesson_plans FOR SELECT TO authenticated
  USING (teacher_profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'reports.management') OR status = 'published');
CREATE POLICY "asg_read" ON public.assignments FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'learning.manage')
    OR (state IN ('published', 'closed') AND EXISTS (
      SELECT 1 FROM public.enrolments e JOIN public.students s ON s.id = e.student_id
      WHERE e.section_id = assignments.section_id AND e.status IN ('active', 'promoted')
        AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
    ))
  );
CREATE POLICY "asg_sub_read" ON public.assignment_submissions FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'learning.manage')
    OR EXISTS (
      SELECT 1 FROM public.students s WHERE s.id = student_id
        AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(s.school_id, s.id, 'academic'))
    )
  );
-- Keep quiz_questions private to staff (correct answers NEVER exposed to students directly via PostgREST!)
CREATE POLICY "qq_read_staff" ON public.quiz_questions FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'learning.manage'));
CREATE POLICY "quiz_read" ON public.quizzes FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'learning.manage')
    OR (status IN ('published', 'closed') AND EXISTS (
      SELECT 1 FROM public.enrolments e JOIN public.students s ON s.id = e.student_id
      WHERE e.section_id = quizzes.section_id AND e.status IN ('active', 'promoted')
        AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
    ))
  );
CREATE POLICY "qa_read" ON public.quiz_attempts FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'learning.manage')
    OR EXISTS (
      SELECT 1 FROM public.students s WHERE s.id = student_id
        AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(s.school_id, s.id, 'academic'))
    )
  );
CREATE POLICY "es_read" ON public.exam_seating FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'results.review')
    OR app_private.has_capability(school_id, 'results.publish')
    OR EXISTS (
      SELECT 1 FROM public.enrolments e JOIN public.students s ON s.id = e.student_id
      WHERE e.id = enrolment_id AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
    )
  );
CREATE POLICY "reeval_read" ON public.re_evaluation_requests FOR SELECT TO authenticated
  USING (
    requested_by = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'results.review')
    OR app_private.has_capability(school_id, 'results.correct')
    OR app_private.has_capability(school_id, 'reports.reissue')
  );
CREATE POLICY "slr_read" ON public.student_leave_requests FOR SELECT TO authenticated
  USING (
    requested_by = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'family.leave.review')
    OR EXISTS (SELECT 1 FROM public.students s WHERE s.id = student_id AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(s.school_id, s.id, 'academic')))
  );
CREATE POLICY "cf_read" ON public.consent_forms FOR SELECT TO authenticated
  USING (status <> 'draft' OR app_private.has_capability(school_id, 'academics.timetable.manage') OR app_private.has_capability(school_id, 'reports.management'));
CREATE POLICY "cr_read" ON public.consent_responses FOR SELECT TO authenticated
  USING (
    responder_profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'reports.management')
  );
CREATE POLICY "ptm_read" ON public.ptm_slots FOR SELECT TO authenticated
  USING (
    status = 'open'
    OR teacher_profile_id = app_private.current_profile_id()
    OR booked_by_profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'reports.management')
  );
CREATE POLICY "cn_read" ON public.class_notices FOR SELECT TO authenticated
  USING (
    author_profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'reports.management')
    OR EXISTS (
      SELECT 1 FROM public.enrolments e JOIN public.students s ON s.id = e.student_id
      WHERE e.section_id = class_notices.section_id AND e.status IN ('active', 'promoted')
        AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(e.school_id, s.id, 'academic'))
    )
  );
-- Confidential grievances strictly restricted to opener, assigned handler, or cases.family.handle!
CREATE POLICY "fc_read" ON public.family_cases FOR SELECT TO authenticated
  USING (
    opened_by = app_private.current_profile_id()
    OR assigned_to = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'cases.family.handle')
  );
CREATE POLICY "fcm_read" ON public.family_case_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.family_cases fc WHERE fc.id = case_id AND (
        (app_private.has_capability(fc.school_id, 'cases.family.handle') OR fc.assigned_to = app_private.current_profile_id())
        OR (fc.opened_by = app_private.current_profile_id() AND is_staff_internal = false)
      )
    )
  );
