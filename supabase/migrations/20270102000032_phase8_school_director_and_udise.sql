-- 20270102000032_phase8_school_director_and_udise.sql
-- SKP School OS 2.0 — Phase 8 Migration B (INDEPENDENTLY REVIEWABLE — NOT APPLIED TO HOSTED STAGING)
--
-- Adds nullable, admin-editable official school identity fields to `public.school_settings_public`:
--   - `director_name`: Unicode text (supports honorifics, punctuation, and Devanagari), 1..120 chars when non-null
--   - `udise_code`: exact 11 ASCII digits as text (preserves leading zeroes), never auto-generated
--
-- Guarantees:
--   - Zero backfill of hosted or existing rows (director_name and udise_code start NULL).
--   - Existing published values, pending `draft_payload`, and `version` remain completely untouched.
--   - Existing table-level RLS & column-explicit public projections keep drafts private and blank rows hidden.

ALTER TABLE public.school_settings_public
  ADD COLUMN IF NOT EXISTS director_name text,
  ADD COLUMN IF NOT EXISTS udise_code text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'school_settings_public_director_name_check'
      AND conrelid = 'public.school_settings_public'::regclass
  ) THEN
    ALTER TABLE public.school_settings_public
      ADD CONSTRAINT school_settings_public_director_name_check
      CHECK (
        director_name IS NULL
        OR (
          char_length(btrim(director_name)) BETWEEN 1 AND 120
          AND director_name !~ '[[:cntrl:]]'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'school_settings_public_udise_code_check'
      AND conrelid = 'public.school_settings_public'::regclass
  ) THEN
    ALTER TABLE public.school_settings_public
      ADD CONSTRAINT school_settings_public_udise_code_check
      CHECK (
        udise_code IS NULL
        OR udise_code ~ '^[0-9]{11}$'
      );
  END IF;
END $$;

COMMENT ON COLUMN public.school_settings_public.director_name IS
  'Optional approved director name displayed publicly only when status = published. Supports Unicode/Devanagari.';
COMMENT ON COLUMN public.school_settings_public.udise_code IS
  'Optional official 11-digit UDISE+ school code stored as text to preserve leading zeroes. Never auto-generated.';
