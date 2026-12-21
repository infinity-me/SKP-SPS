/**
 * Fail-closed destination guard for Phase 2 migration tooling (E1 / R18).
 *
 * Refuses ANY write target that is not explicitly:
 *   1. mode === 'rehearse'
 *   2. confirmDisposable === 'SKP_ISOLATED_REHEARSAL'
 *   3. target URL hostname strictly in {'127.0.0.1', 'localhost'}
 *   4. NOT matching ANY known hosted/staging/production/legacy domain or project ref
 *   5. ENABLE_EXTERNAL_DELIVERY !== 'true'
 */

const FORBIDDEN_SUBSTRINGS = Object.freeze([
  'pbabwsihoffmlujgykdp',
  'fmmslmpkcibobnuqhota',
  '.supabase.co',
  '.neon.tech',
  'skpsps.in',
  '.workers.dev',
  '.onrender.com',
  'vercel.app',
]);

export function assertTargetSafeForWrite({
  mode,
  targetUrl,
  confirmDisposable,
  externalDeliveryEnv = process.env.ENABLE_EXTERNAL_DELIVERY,
} = {}) {
  if (externalDeliveryEnv === 'true') {
    throw new Error('TARGET_GUARD_ABORT: ENABLE_EXTERNAL_DELIVERY must be false during migration rehearsal.');
  }

  if (mode !== 'rehearse') {
    throw new Error(`TARGET_GUARD_ABORT: Writes are forbidden in mode "${mode}". Only "rehearse" may write to a disposable target.`);
  }

  if (confirmDisposable !== 'SKP_ISOLATED_REHEARSAL') {
    throw new Error('TARGET_GUARD_ABORT: Missing explicit --confirm-disposable=SKP_ISOLATED_REHEARSAL confirmation flag.');
  }

  if (!targetUrl || typeof targetUrl !== 'string') {
    throw new Error('TARGET_GUARD_ABORT: Explicit target URL is required for rehearsal writes.');
  }

  const lower = targetUrl.toLowerCase();
  for (const bad of FORBIDDEN_SUBSTRINGS) {
    if (lower.includes(bad)) {
      throw new Error(`TARGET_GUARD_ABORT: Target URL matches forbidden hosted/production identifier "${bad}".`);
    }
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error(`TARGET_GUARD_ABORT: Invalid target URL "${targetUrl}".`);
  }

  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error(`TARGET_GUARD_ABORT: Rehearsal writes only allow loopback targets (127.0.0.1 / localhost), got "${parsed.hostname}".`);
  }

  return {
    ok: true,
    hostname: parsed.hostname,
    port: parsed.port || null,
  };
}

export function assertDryRunReadOnly(url) {
  if (!url) return { ok: true };
  const lower = String(url).toLowerCase();
  for (const bad of FORBIDDEN_SUBSTRINGS) {
    if (lower.includes(bad) && bad === 'pbabwsihoffmlujgykdp') {
      throw new Error('SAFETY_ABORT: Automated fixtures must never target hosted skpsps.');
    }
  }
  return { ok: true };
}
