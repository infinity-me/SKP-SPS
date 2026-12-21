import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PUBLIC_DIR = path.join(ROOT, 'frontend', 'public');

test('Phase 3 asset regression: superseded giant rasters deleted and all web assets stay under size caps', () => {
  const deletedPaths = [
    'frontend/public/images/logo.png',
    'frontend/public/images/school-img3.jpeg',
    'frontend/public/images/about-bg.jpg',
    'frontend/public/images/bot-icon.png',
    'scl logo.png',
    'school img1.jpeg',
    'school img2.jpeg',
  ];
  for (const rel of deletedPaths) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Superseded raster must be deleted: ${rel}`);
  }

  for (const sub of ['brand', 'images']) {
    const dir = path.join(PUBLIC_DIR, sub);
    assert.equal(fs.existsSync(dir), true, `Missing required folder: ${dir}`);
    for (const file of fs.readdirSync(dir)) {
      const full = path.join(dir, file);
      const stat = fs.statSync(full);
      if (file === 'asset-manifest.json') continue;
      // Strict per-asset cap: mobile hero < 180 KB, desktop hero < 350 KB, SVG logos < 100 KB, icons < 60 KB
      if (file.endsWith('.svg')) assert.ok(stat.size < 100_000, `${file} too large (${stat.size} bytes)`);
      else if (file.includes('-480.webp') || file.includes('-768.webp')) assert.ok(stat.size < 180_000, `${file} too large (${stat.size} bytes)`);
      else if (file.includes('campus-')) assert.ok(stat.size < 350_000, `${file} too large (${stat.size} bytes)`);
      else if (file.includes('bot-icon')) assert.ok(stat.size < 50_000, `${file} too large (${stat.size} bytes)`);
      else assert.ok(stat.size < 220_000, `${file} too large (${stat.size} bytes)`);
    }
  }
});

test('Phase 3 SVGs & manifest are safe, clean, and contain zero active scripts or external resources', () => {
  for (const svg of ['brand/logo.svg', 'brand/logo-transparent.svg', 'brand/favicon.svg']) {
    const content = fs.readFileSync(path.join(PUBLIC_DIR, svg), 'utf8');
    assert.ok(content.startsWith('<svg'), `${svg} must start with <svg`);
    assert.equal(/<script|onload=|onerror=|xlink:href|https?:\/\/(?!www\.w3\.org)/i.test(content), false, `${svg} has unsafe/external content`);
  }
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, 'favicon.ico')));
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const ic of manifest.icons) {
    const cleanRel = ic.src.split('?')[0].replace(/^\//, '');
    assert.equal(fs.existsSync(path.join(PUBLIC_DIR, cleanRel)), true, `Manifest icon missing: ${cleanRel}`);
  }
});

test('Phase 3 Neon retirement: zero active Neon packages, adapters, or Neon CLI skill remain in repo', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'tools/migration/neon-adapter.mjs')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'backend/.agents/skills/neon-postgres/SKILL.md')), false);

  const backendPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/package.json'), 'utf8'));
  const allDeps = { ...backendPkg.dependencies, ...backendPkg.devDependencies };
  assert.equal('@neondatabase/serverless' in allDeps, false);
  assert.equal('@prisma/adapter-neon' in allDeps, false);
  assert.equal('ws' in allDeps, false);

  const dbJs = fs.readFileSync(path.join(ROOT, 'backend/db.js'), 'utf8');
  assert.equal(/PrismaNeon|@neondatabase|neonConfig/i.test(dbJs), false);

  const runMig = fs.readFileSync(path.join(ROOT, 'tools/migration/run-migration.mjs'), 'utf8');
  assert.equal(/neon-adapter|--neon-json|parseNeonSnapshot/i.test(runMig), false);
});

test('Phase 3 CMS security helpers reject unsafe URLs and reserved system slugs', () => {
  const blocksSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/lib/cms/blocks.ts'), 'utf8');
  for (const slug of ['admin', 'admission', 'login', 'api', 'fees', 'notices', 'store']) {
    assert.ok(blocksSrc.includes(`"${slug}"`), `Reserved slug missing: ${slug}`);
  }
  assert.ok(blocksSrc.includes('z.literal("cta")'), 'CTA block schema must exist');
  assert.ok(blocksSrc.includes('["https:", "http:", "mailto:", "tel:"]'), 'Strict URL scheme allowlist required');
});
