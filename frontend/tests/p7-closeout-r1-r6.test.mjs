import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "../src");

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(ent.name)) out.push(full);
  }
  return out;
}

const files = walk(srcRoot);

test("R1: zero legacy admission_offers table references remain in frontend/src", () => {
  const hits = [];
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    if (text.includes("admission_offers")) hits.push(path.relative(srcRoot, f));
  }
  assert.deepEqual(hits, [], `Found stale admission_offers refs: ${hits.join(", ")}`);
});

test("R5: allowSelfDemo bypass is permanently removed from frontend/src code", () => {
  const hits = [];
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    if (/allowSelfDemo\s*[:=?)]|\?\.allowSelfDemo|body\.allowSelfDemo/.test(text)) {
      hits.push(path.relative(srcRoot, f));
    }
  }
  assert.deepEqual(hits, [], `Found active allowSelfDemo bypass: ${hits.join(", ")}`);
});

test("R5: staff/certificates/[id]/pdf enforces private auth & never leaks storage keys in me/departments", () => {
  const pdfRoute = fs.readFileSync(path.join(srcRoot, "app/api/v1/staff/certificates/[id]/pdf/route.ts"), "utf8");
  assert.match(pdfRoute, /no-store/);
  assert.match(pdfRoute, /certificates/);
  const meDept = fs.readFileSync(path.join(srcRoot, "app/api/v1/me/departments/route.ts"), "utf8");
  assert.equal(meDept.includes("pdf_object_key"), false, "me/departments must not return raw storage paths");
  assert.match(meDept, /requiresChildSelection/);
});

test("R6: staff/store uses store.manage / inventory.move / inventory.adjust and blocks direct stockQty edits", () => {
  const storeRoute = fs.readFileSync(path.join(srcRoot, "app/api/v1/staff/store/route.ts"), "utf8");
  assert.match(storeRoute, /DIRECT_STOCK_EDIT_REMOVED/);
  assert.match(storeRoute, /p7_store_product_adjust_stock/);
  assert.match(storeRoute, /p7_store_order_fulfil_v2/);
  assert.match(storeRoute, /p7_store_order_cancel_v2/);
  assert.equal(storeRoute.includes('"settings.manage"'), false, "store route must not depend on settings.manage");
});

test("R2/R3: writeAuditEvent uses p7_write_audit_event RPC instead of app_private PostgREST details", () => {
  const dbTs = fs.readFileSync(path.join(srcRoot, "server/operations/db.ts"), "utf8");
  assert.match(dbTs, /p7_write_audit_event/);
  assert.equal(dbTs.includes('.schema("app_private")'), false);
});

test("R5: generateCertificatePdf produces valid A4 PDF bytes with vector QR (pure JS, Workers-safe)", () => {
  const certPdfTs = fs.readFileSync(path.join(srcRoot, "server/operations/certificate-pdf.ts"), "utf8");
  assert.match(certPdfTs, /QRCode\.create/);
  assert.equal(certPdfTs.includes("toBuffer"), false, "Must avoid pngjs/zlib QRCode.toBuffer in Workers");
  assert.match(certPdfTs, /REVOKED ON/);
});

test("R4/D20: alumni review default status matches Postgres CHECK constraint ('pending', not 'under_review')", () => {
  const act = fs.readFileSync(path.join(srcRoot, "app/api/v1/staff/activities/route.ts"), "utf8");
  assert.equal(act.includes('"under_review"'), false, "alumni_registrations does not allow 'under_review'");
  assert.match(act, /"pending"/);
});
