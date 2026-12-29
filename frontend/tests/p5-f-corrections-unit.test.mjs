import test from "node:test";
import assert from "node:assert/strict";
import { parseInrInputToPaise } from "../src/lib/finance/format.ts";

test("F-A: parseInrInputToPaise rejects blank/invalid/>2-decimal values and accepts explicit zero", () => {
  assert.equal(parseInrInputToPaise(""), null);
  assert.equal(parseInrInputToPaise("   "), null);
  assert.equal(parseInrInputToPaise("abc"), null);
  assert.equal(parseInrInputToPaise("-10"), null);
  assert.equal(parseInrInputToPaise("12.345"), null);
  assert.equal(parseInrInputToPaise("NaN"), null);

  assert.equal(parseInrInputToPaise("0"), 0);
  assert.equal(parseInrInputToPaise("0.00"), 0);
  assert.equal(parseInrInputToPaise("500"), 50000);
  assert.equal(parseInrInputToPaise("500.5"), 50050);
  assert.equal(parseInrInputToPaise("1,234.56"), 123456);
});
