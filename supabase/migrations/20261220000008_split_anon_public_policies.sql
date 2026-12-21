-- 20261220000008_split_anon_public_policies.sql
-- SKP School OS 2.0 — Keep `app_private` completely inaccessible to `anon`!
-- Splits public-projection SELECT policies so `anon` evaluates ONLY published/approved checks
-- without invoking `app_private.has_capability()`.

DROP POLICY IF EXISTS "school_settings_public_select" ON public.school_settings_public;
CREATE POLICY "school_settings_public_select_anon" ON public.school_settings_public
  FOR SELECT TO anon
  USING (status = 'published');
CREATE POLICY "school_settings_public_select_auth" ON public.school_settings_public
  FOR SELECT TO authenticated
  USING (status = 'published' OR app_private.has_capability(school_id, 'cms.publish'));

DROP POLICY IF EXISTS "notices_select_published_or_cms" ON public.notices;
CREATE POLICY "notices_select_anon" ON public.notices
  FOR SELECT TO anon
  USING (
    status = 'published'
    AND (publish_at IS NULL OR publish_at <= now())
    AND (expire_at IS NULL OR expire_at > now())
  );
CREATE POLICY "notices_select_auth" ON public.notices
  FOR SELECT TO authenticated
  USING (
    (status = 'published'
     AND (publish_at IS NULL OR publish_at <= now())
     AND (expire_at IS NULL OR expire_at > now()))
    OR app_private.has_capability(school_id, 'cms.publish')
  );

DROP POLICY IF EXISTS "calendar_select_published_or_cms" ON public.calendar_events;
CREATE POLICY "calendar_select_anon" ON public.calendar_events
  FOR SELECT TO anon
  USING (status = 'published');
CREATE POLICY "calendar_select_auth" ON public.calendar_events
  FOR SELECT TO authenticated
  USING (status = 'published' OR app_private.has_capability(school_id, 'cms.publish'));

DROP POLICY IF EXISTS "fee_plans_select_published_or_finance" ON public.fee_plans;
CREATE POLICY "fee_plans_select_anon" ON public.fee_plans
  FOR SELECT TO anon
  USING (
    status = 'published'
    AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );
CREATE POLICY "fee_plans_select_auth" ON public.fee_plans
  FOR SELECT TO authenticated
  USING (
    (status = 'published'
     AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
     AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
    OR app_private.has_capability(school_id, 'finance.plan.manage')
    OR app_private.has_capability(school_id, 'finance.claim.review')
  );

DROP POLICY IF EXISTS "fee_plan_items_select_published_or_finance" ON public.fee_plan_items;
CREATE POLICY "fee_plan_items_select_anon" ON public.fee_plan_items
  FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.fee_plans fp
      WHERE fp.id = fee_plan_items.fee_plan_id AND fp.school_id = fee_plan_items.school_id
        AND fp.status = 'published'
        AND (fp.effective_from IS NULL OR fp.effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
        AND (fp.effective_until IS NULL OR fp.effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    )
  );
CREATE POLICY "fee_plan_items_select_auth" ON public.fee_plan_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fee_plans fp
      WHERE fp.id = fee_plan_items.fee_plan_id AND fp.school_id = fee_plan_items.school_id
        AND (
          (fp.status = 'published'
           AND (fp.effective_from IS NULL OR fp.effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
           AND (fp.effective_until IS NULL OR fp.effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
          OR app_private.has_capability(fp.school_id, 'finance.plan.manage')
          OR app_private.has_capability(fp.school_id, 'finance.claim.review')
        )
    )
  );

DROP POLICY IF EXISTS "page_revisions_select_published_or_cms" ON public.page_revisions;
CREATE POLICY "page_revisions_select_anon" ON public.page_revisions
  FOR SELECT TO anon
  USING (
    status = 'published'
    AND (publish_at IS NULL OR publish_at <= now())
    AND (expire_at IS NULL OR expire_at > now())
  );
CREATE POLICY "page_revisions_select_auth" ON public.page_revisions
  FOR SELECT TO authenticated
  USING (
    (status = 'published'
     AND (publish_at IS NULL OR publish_at <= now())
     AND (expire_at IS NULL OR expire_at > now()))
    OR app_private.has_capability(school_id, 'cms.publish')
  );

DROP POLICY IF EXISTS "bot_answers_select_approved" ON public.bot_answers;
CREATE POLICY "bot_answers_select_anon" ON public.bot_answers
  FOR SELECT TO anon
  USING (
    status = 'approved'
    AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );
CREATE POLICY "bot_answers_select_auth" ON public.bot_answers
  FOR SELECT TO authenticated
  USING (
    (status = 'approved'
     AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
     AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
    OR app_private.has_capability(school_id, 'cms.publish')
  );
