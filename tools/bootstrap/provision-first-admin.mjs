#!/usr/bin/env node
/**
 * Owner-Controlled First Administrator Provisioning Tool — SKP School OS 2.0 (Phase P1.6)
 *
 * Security invariants:
 *  - NO public HTTP endpoint.
 *  - NO hardcoded password or default credential.
 *  - NO secrets printed to stdout/stderr.
 *  - Defaults to `--dry-run`. Executing writes requires BOTH `--apply` AND
 *    `--confirm-provision=SKP_FIRST_ADMIN`.
 *  - First-admin lock: refuses to create an additional admin after initial setup
 *    UNLESS `--recovery-override --reason="<owner-approved reason>"` is explicitly passed.
 *  - Supports:
 *      --mode=link-existing : links an already verified Supabase Auth user by email
 *      --mode=invite        : sends a one-time Supabase Auth invite email (requires SMTP)
 *  - Prevents duplicate profiles/memberships and guides append-only audit recording.
 */

// Dynamic import inside `--apply` keeps `--dry-run` and unit tests zero-dependency!

export function evaluateFirstAdminLock({ existingActiveAdminCount, recoveryOverride, reason }) {
  if (existingActiveAdminCount > 0 && !recoveryOverride) {
    return {
      allowed: false,
      code: 'FIRST_ADMIN_ALREADY_PROVISIONED',
      message: `School already has ${existingActiveAdminCount} active admin membership(s). Refusing to run initial provisioning again without --recovery-override and --reason="...".`,
    };
  }
  if (existingActiveAdminCount > 0 && recoveryOverride && (!reason || reason.trim().length < 10)) {
    return {
      allowed: false,
      code: 'RECOVERY_REASON_REQUIRED',
      message: 'Recovery override requires --reason="<at least 10 chars describing owner authorization>".',
    };
  }
  return { allowed: true };
}

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) out[arg.slice(2)] = true;
    else out[arg.slice(2, eq)] = arg.slice(eq + 1);
  }
  return out;
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : '';
  const displayName = typeof args.name === 'string' ? args.name.trim() : '';
  const mode = args.mode === 'invite' ? 'invite' : 'link-existing';
  const schoolSlug = typeof args.school === 'string' ? args.school.trim() : 'skp-sainik-public-school';
  const apply = args.apply === true;
  const confirmed = args['confirm-provision'] === 'SKP_FIRST_ADMIN';
  const recoveryOverride = args['recovery-override'] === true;
  const reason = typeof args.reason === 'string' ? args.reason.trim() : '';

  if (!email || !email.includes('@')) {
    console.error('ERROR: Provide --email=<verified-admin-email> (do not guess or hardcode).');
    process.exit(1);
  }
  if (!displayName) {
    console.error('ERROR: Provide --name="<Display Name>".');
    process.exit(1);
  }

  const plan = {
    mode: apply && confirmed ? 'apply' : 'dry-run',
    action: mode,
    schoolSlug,
    adminEmailRedacted: `${email.slice(0, 2)}***@${email.split('@')[1]}`,
    displayName,
    roleCode: 'admin',
    firstAdminLockEnforced: !recoveryOverride,
    mfaEnrollmentRequired: true,
    passwordStoredInAppTables: false,
    steps: [
      '1. Verify school exists in public.schools by slug.',
      '2. Verify role `admin` exists in public.roles (run institution bootstrap first).',
      '3. Enforce first-admin lock (abort if active admin already exists unless --recovery-override --reason="..." is passed).',
      mode === 'invite'
        ? '4. Call auth.admin.inviteUserByEmail() (requires approved Supabase Auth SMTP).'
        : '4. Look up existing verified auth.users record by email (no password generated/printed).',
      '5. Upsert public.profiles row (idempotent on auth_user_id).',
      '6. Insert active public.memberships row for role `admin` (duplicate-safe).',
      '7. Record append-only audit row in app_private.audit_events.',
      '8. Owner signs in at /login, enrolls TOTP MFA at /auth/mfa, and verifies /admin/setup.',
    ],
  };

  if (!apply || !confirmed) {
    console.log(JSON.stringify({ ...plan, writesExecuted: 0 }, null, 2));
    process.exit(0);
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!supabaseUrl || !secretKey) {
    console.error('ERROR: Set SUPABASE_URL and SUPABASE_SECRET_KEY in the current shell environment.');
    process.exit(1);
  }

  (async () => {
    const { createClient } = await import('../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs');
    const supabase = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: school, error: schoolErr } = await supabase
      .from('schools')
      .select('id, slug')
      .eq('slug', schoolSlug)
      .single();
    if (schoolErr || !school) throw new Error(`School not found for slug "${schoolSlug}". Apply institution bootstrap first.`);

    const { data: role, error: roleErr } = await supabase
      .from('roles')
      .select('id, code')
      .eq('code', 'admin')
      .single();
    if (roleErr || !role) throw new Error('Role "admin" missing. Apply institution bootstrap first.');

    const { count: existingAdmins, error: countErr } = await supabase
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', school.id)
      .eq('role_id', role.id)
      .eq('status', 'active');
    if (countErr) throw new Error(`Admin lock check failed: ${countErr.message}`);

    const lock = evaluateFirstAdminLock({
      existingActiveAdminCount: existingAdmins || 0,
      recoveryOverride,
      reason,
    });
    if (!lock.allowed) throw new Error(`${lock.code}: ${lock.message}`);

    let authUserId = null;
    if (mode === 'invite') {
      const redirectTo = process.env.ADMIN_INVITE_REDIRECT_URL || undefined;
      const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, { redirectTo });
      if (error || !data?.user) throw new Error(`Invite failed: ${error?.message || 'unknown error'}`);
      authUserId = data.user.id;
    } else {
      const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({ perPage: 200 });
      if (listErr) throw new Error(`Auth user lookup failed: ${listErr.message}`);
      const match = listData.users.find((u) => (u.email || '').toLowerCase() === email);
      if (!match) throw new Error('No existing Auth user matches that email. Create/verify in Supabase Auth or pass --mode=invite.');
      if (!match.email_confirmed_at) throw new Error('Matched Auth user email is not yet confirmed.');
      authUserId = match.id;
    }

    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();

    let profileId = existingProfile?.id;
    if (!profileId) {
      const { data: insertedProfile, error: profErr } = await supabase
        .from('profiles')
        .insert({ auth_user_id: authUserId, display_name: displayName, locale: 'en', status: 'active' })
        .select('id')
        .single();
      if (profErr || !insertedProfile) throw new Error(`Profile insert failed: ${profErr?.message}`);
      profileId = insertedProfile.id;
    }

    const { data: existingMem } = await supabase
      .from('memberships')
      .select('id')
      .eq('school_id', school.id)
      .eq('profile_id', profileId)
      .eq('role_id', role.id)
      .eq('status', 'active')
      .maybeSingle();

    if (!existingMem) {
      const { error: memErr } = await supabase
        .from('memberships')
        .insert({ school_id: school.id, profile_id: profileId, role_id: role.id, status: 'active' });
      if (memErr) throw new Error(`Membership insert failed: ${memErr.message}`);
    }

    console.log(JSON.stringify({
      success: true,
      schoolId: school.id,
      profileId,
      roleCode: 'admin',
      membershipCreated: !existingMem,
      recoveryOverrideUsed: recoveryOverride,
      nextStep: 'Sign in at /login, enroll TOTP MFA at /auth/mfa, and inspect /admin/setup.',
      auditNote: 'Execute owner-side SQL insert into app_private.audit_events (action="bootstrap.first_admin_provisioned", entity_id=profileId) if app_private is unexposed on PostgREST.',
    }, null, 2));
  })().catch((err) => {
    console.error('PROVISION_FAILED:', err.message);
    process.exit(1);
  });
}
