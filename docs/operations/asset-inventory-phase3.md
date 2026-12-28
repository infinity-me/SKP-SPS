# Phase 3 Asset Inventory & Neon Retirement Record

**Date:** 2026-12-21  
**Branch:** `phase3/website-cms-admissions`  
**Generator:** [`tools/assets/build-brand-and-images.py`](../../tools/assets/build-brand-and-images.py) (Python 3.14 + Pillow `12.2.0`, deterministic build-time script; zero runtime image processing required on Cloudflare Workers)  
**Manifest:** [`frontend/public/brand/asset-manifest.json`](../../frontend/public/brand/asset-manifest.json)

## 1. Preserved Untouched Local SVG Masters

Kept locally at repository root (NOT duplicated as oversized public assets and NOT committed as 9 MB masters):

| Master File | Bytes | Role |
| :--- | ---: | :--- |
| `logo.svg` | `8,981,208` | Regular crest master (Canva SVG wrapping 3264×3264 RGB + alpha mask) |
| `transparent logo.svg` | `8,981,014` | Transparent crest master (Canva SVG wrapping 3264×3264 RGB + alpha mask) |

## 2. Generated Deployable Web Branding & Compressed Images

| Generated Public Path | Bytes | Purpose / Slot |
| :--- | ---: | :--- |
| `/brand/logo.svg` | `69,368` | Clean web SVG crest (no `xlink`/filters/scripts/external refs) |
| `/brand/logo-transparent.svg` | `69,321` | Transparent crest for dark/colored/navigation surfaces |
| `/brand/favicon.svg` | `24,569` | Primary vector favicon (`?v=3`) |
| `/favicon.ico` | `10,449` | Multi-resolution RGBA ICO (`16`, `32`, `48` px) |
| `/brand/apple-touch-icon.png` | `42,617` | `180×180` Apple touch icon |
| `/brand/icon-192.png` | `48,447` | `192×192` web manifest icon |
| `/brand/icon-512.png` | `50,449` | `512×512` web manifest icon |
| `/brand/icon-512-maskable.png` | `37,039` | `512×512` padded maskable manifest icon |
| `/brand/crest-128.png` | `7,403` | Compact raster crest helper |
| `/brand/og-campus.jpg` | `183,552` | `1200×630` OpenGraph campus share image |
| `/images/campus-hero-480.webp` | `28,530` | Responsive campus hero (`480w`) |
| `/images/campus-hero-768.webp` | `67,954` | Responsive campus hero (`768w`, mobile hero target `<180 KB` met) |
| `/images/campus-hero-1280.webp` | `157,084` | Responsive campus hero (`1280w`, desktop hero target `<350 KB` met) |
| `/images/campus-hero-1920.webp` | `269,894` | Responsive campus hero (`1920w`, desktop hero target `<350 KB` met) |
| `/images/campus-front-480.webp` | `23,468` | Campus front (`480w`, rotated `0°` upright after EXIF check) |
| `/images/campus-front-768.webp` | `58,466` | Campus front (`768w`) |
| `/images/campus-front-1280.webp` | `155,052` | Campus front (`1280w`; hidden on mobile login via `<picture>`) |
| `/images/campus-vertical-480.webp` | `40,292` | Vertical campus photo (`480w`) |
| `/images/campus-vertical-768.webp` | `96,814` | Vertical campus photo (`768w`) |
| `/images/bot-icon-128.webp` | `2,396` | Chatbot launcher icon (`128w`, icon target `<50 KB` met) |
| `/images/bot-icon-256.webp` | `5,306` | Chatbot launcher icon (`256w`, icon target `<50 KB` met) |
| **Total generated assets** | **`1,418,520`** (`~1.35 MB`) | **All under Phase 3 design targets** |

## 3. Superseded Originals Deleted from Active Repository & Deployment

All 7 giant original raster files were removed with `git rm` after verifying replacement visual rendering, orientation, alpha transparency, and redirecting legacy URLs via [`frontend/legacy-redirects.mjs`](../../frontend/legacy-redirects.mjs):

| Deleted Original Path | Bytes | Notes |
| :--- | ---: | :--- |
| `frontend/public/images/logo.png` | `7,349,947` | Replaced by `/brand/logo.svg?v=3` (redirect preserved) |
| `scl logo.png` | `7,349,947` | SHA-256 duplicate of `frontend/public/images/logo.png` |
| `school img1.jpeg` | `4,568,411` | Replaced by `/images/campus-front-*.webp` (camera EXIF `orient=6` corrected to `0°`) |
| `frontend/public/images/school-img3.jpeg` | `3,570,707` | Replaced by `/images/campus-hero-*.webp` & `/brand/og-campus.jpg` |
| `frontend/public/images/about-bg.jpg` | `3,041,165` | Replaced by `/images/campus-vertical-*.webp` |
| `school img2.jpeg` | `3,041,165` | SHA-256 duplicate of `frontend/public/images/about-bg.jpg` |
| `frontend/public/images/bot-icon.png` | `394,328` | Disguised JPEG replaced by `/images/bot-icon-{128,256}.webp` |
| **Total deleted** | **`29,315,670`** (`~27.96 MB`) | **Net reduction: `~95.2%` (`27.90 MB` saved)** |

## 4. Old Neon Retirement & Remote Deletion Handoff

### Code & Repository Removal (`DONE` — commit `2e857ac`)
- Removed `@neondatabase/serverless`, `@prisma/adapter-neon`, and `ws` from `backend/package.json` and refreshed `backend/package-lock.json`.
- Replaced `backend/db.js` with plain `PrismaClient` (no Neon WebSocket bootstrap or remote startup ping).
- Removed `tools/migration/neon-adapter.mjs` and `backend/.agents/skills/neon-postgres/SKILL.md`.
- Made `tools/migration/{reconcile-engine,run-migration,rehearse-postgres}.mjs`, `reconcile-operator.ps1`, and `tools/migration/tests/rehearsal.test.mjs` provider-neutral (`secondaryRows` / `secondaryCsv`; zero `--neon-json`).
- Retained `.neon.tech` **solely** inside `tools/migration/target-guard.mjs` `FORBIDDEN_SUBSTRINGS` as a defensive block.
- `frontend/` and `student-fee-app/` have zero Neon dependencies or runtime configuration.

### Remote Neon Test Project Deletion (`DELETED` from active list — recoverable until `2027-01-04T16:23:12Z`)
- **Verified unique endpoint-to-project mapping (read-only API verification on `2026-12-28`):**
  - Compute endpoint ID: `ep-broad-grass-a43o5251` (`us-east-1.aws.neon.tech`, idle since `2026-12-20T14:17:59Z`)
  - Branch ID: `br-dry-wildflower-a4mt3mu6` (`production`, `archived` since `2026-12-21T14:26:54Z`, DB `neondb`)
  - Parent Project ID: **`delicate-king-02365524`** (`name: "SKP SPS"`, `org_id: org-noisy-thunder-73235857`, `pg_version: 17`, `aws-us-east-1`)
- **Deletion timestamp:** **`2026-12-28T16:23:25.970Z`** via `npx neonctl@latest projects delete delicate-king-02365524`.
- **Active vs Recoverable status:**
  - Confirmed **absent** from active projects list (`GET /projects/delicate-king-02365524` returned `project not found`).
  - Confirmed in Neon recoverable list with **`recoverable_until: "2027-01-04T16:23:12Z"`** (**NOT** permanently erased until after that provider recovery window).
  - All unrelated projects in `org-noisy-thunder-73235857` (`Businnex`, `Stock Management`, `samarpan`) and `org-calm-salad-72901150` remain untouched.
- **Local env cleanup:** `ep-broad-grass-a43o5251` URLs were already removed from local `backend/.env` and `backend/.env.local` during Phase 3 completion.
- **VIDYAOne separation:** This retired Neon resource was disposable test data only; the future real student import (`P2-G`) via the admin panel remains completely separate and deferred.
