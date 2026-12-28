import test from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import jsQR from "jsqr";
import financeDomain from "../../packages/domain/src/finance.js";

const { buildUpiPaymentUri, validateUpiQrPayload } = financeDomain;

test("Generated UPI QR matrix decodes independently via jsQR to exact canonical URI", () => {
  const uri = buildUpiPaymentUri({
    upiId: "skptest@upi",
    beneficiaryName: "SKP Test School",
    amountPaise: 100000,
    reference: "INS-ABC-123",
    note: "SKP Fee INS-ABC-123",
  });

  const qr = QRCode.create(uri, { errorCorrectionLevel: "M" });
  const scale = 4;
  const margin = 4;
  const dim = (qr.modules.size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4);
  rgba.fill(255);

  for (let r = 0; r < qr.modules.size; r++) {
    for (let c = 0; c < qr.modules.size; c++) {
      if (!qr.modules.get(r, c)) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = (c + margin) * scale + dx;
          const py = (r + margin) * scale + dy;
          const idx = (py * dim + px) * 4;
          rgba[idx] = 0;
          rgba[idx + 1] = 0;
          rgba[idx + 2] = 0;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  const decoded = jsQR(rgba, dim, dim);
  assert.ok(decoded, "jsQR failed to decode generated QR matrix");
  assert.equal(decoded.data, uri);
  const check = validateUpiQrPayload(decoded.data, { upiId: "skptest@upi", amountPaise: 100000 });
  assert.equal(check.ok, true);
  assert.equal(check.decoded.amountPaise, 100000);
});
