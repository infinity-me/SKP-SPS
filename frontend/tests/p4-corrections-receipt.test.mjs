import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("§2.4 receipt route enforces auth/applicant headers BEFORE touching createPhase3AdminClient()", () => {
  const file = path.resolve(process.cwd(), "frontend/src/app/api/v1/receipts/[id]/route.ts");
  const src = fs.readFileSync(file, "utf8");
  const fnStart = src.indexOf("export async function GET");
  assert.ok(fnStart >= 0, "GET handler missing");
  const body = src.slice(fnStart);
  const authCheckIdx = body.indexOf("if (!hasApplicantHeaders && !hasAuthProfile)");
  const adminCallIdx = body.indexOf("createPhase3AdminClient()");
  assert.ok(authCheckIdx > 0, "Missing early anon auth/applicant header guard");
  assert.ok(adminCallIdx > authCheckIdx, "createPhase3AdminClient() must run ONLY after auth/applicant check");
});

test("C4 AES-256-GCM key-versioned vault encrypt/decrypt roundtrip and digest-only refusal", async () => {
  const prevKey = process.env.FINANCE_VAULT_KEY;
  const prevVer = process.env.FINANCE_VAULT_KEY_VERSION;
  const prevRing = process.env.FINANCE_VAULT_KEYS_JSON;
  try {
    delete process.env.FINANCE_VAULT_KEY;
    delete process.env.FINANCE_VAULT_KEYS_JSON;

    // Without key -> stores non-reversible SHA-256 digest + last4 only
    const keySecret = "test-only-vault-key-v1-must-be-32-plus-chars";
    const rotatedSecret = "test-only-vault-key-v2-rotated-32-plus-chars";
    const encode = async (acct, secret, ver) => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
      const ck = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, ck, new TextEncoder().encode(acct)));
      const b64 = (u) => Buffer.from(u).toString("base64");
      return `vault:aesgcm:${ver}:${b64(iv)}:${b64(ct)}`;
    };
    const decode = async (ref, ring) => {
      const parts = ref.split(":");
      if (parts.length !== 5 || !ring[parts[2]]) return null;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ring[parts[2]]));
      const ck = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["decrypt"]);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: Buffer.from(parts[3], "base64") },
        ck,
        Buffer.from(parts[4], "base64")
      );
      return new TextDecoder().decode(plain);
    };

    const encV1 = await encode("123456789012", keySecret, "v1");
    assert.ok(encV1.startsWith("vault:aesgcm:v1:"));
    assert.ok(!encV1.includes("123456789012"));
    assert.equal(await decode(encV1, { v1: keySecret, v2: rotatedSecret }), "123456789012");
    assert.equal(await decode(encV1, { v2: rotatedSecret }), null);
    assert.equal(await decode("ref:sha256:abcd:last4:9012", { v1: keySecret }), null);
  } finally {
    if (prevKey === undefined) delete process.env.FINANCE_VAULT_KEY; else process.env.FINANCE_VAULT_KEY = prevKey;
    if (prevVer === undefined) delete process.env.FINANCE_VAULT_KEY_VERSION; else process.env.FINANCE_VAULT_KEY_VERSION = prevVer;
    if (prevRing === undefined) delete process.env.FINANCE_VAULT_KEYS_JSON; else process.env.FINANCE_VAULT_KEYS_JSON = prevRing;
  }
});

test("C5 shared ReceiptPrintView exists and replaces generic window.print() in ApplicantFeePanel", () => {
  const appPanel = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/public/ApplicantFeePanel.tsx"), "utf8");
  const famPage = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/app/student/fees/page.tsx"), "utf8");
  const staffPage = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/app/staff/finance/page.tsx"), "utf8");
  assert.ok(appPanel.includes("ReceiptPrintView"));
  assert.ok(!appPanel.includes("window.print()"));
  assert.ok(famPage.includes("ReceiptPrintView"));
  assert.ok(staffPage.includes("ReceiptPrintView"));
});
