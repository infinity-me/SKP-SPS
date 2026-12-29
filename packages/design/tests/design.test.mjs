import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(here, "../src/index.ts"), "utf8");

test("Design tokens preserve approved SKP navy/gold palette, 44dp touch targets & IST/INR helpers", () => {
  assert.match(src, /navy:\s*"#183451"/);
  assert.match(src, /gold:\s*"#C59B27"/);
  assert.match(src, /touchMin:\s*44/);
  assert.match(src, /Asia\/Kolkata/);
  assert.match(src, /NotoSansDevanagari-Regular/);
  assert.match(src, /formatInrFromPaise/);
  assert.match(src, /Unavailable/);
});
