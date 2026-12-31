import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const plugin = require("../withSkpPdfRenderer.js");

test("withSkpPdfRenderer escapes Kotlin reserved segment `in` cleanly", () => {
  assert.equal(plugin.formatKotlinPackage("in.skpsps.family.isolated"), "`in`.skpsps.family.isolated");
  assert.equal(plugin.formatKotlinPackage("in.skpsps.family.staging"), "`in`.skpsps.family.staging");
  assert.equal(plugin.formatKotlinPackage("org.skp.family"), "org.skp.family");
});

test("withSkpPdfRenderer patches MainApplication.kt once idempotently", () => {
  const sample = `
    override fun getPackages(): List<ReactPackage> =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        }
  `;
  const once = plugin.patchMainApplicationKotlin(sample);
  assert.match(once, /add\(SkpPdfRendererPackage\(\)\)/);
  const twice = plugin.patchMainApplicationKotlin(once);
  assert.equal(twice, once, "Plugin patch must be strictly idempotent!");
  assert.equal((twice.match(/add\(SkpPdfRendererPackage\(\)\)/g) ?? []).length, 1);
});

test("withSkpPdfRenderer fails closed if MainApplication.kt template is unrecognized", () => {
  assert.throws(() => plugin.patchMainApplicationKotlin("class MainApplication {}"), /could not locate/);
});
