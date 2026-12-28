import QRCode from "qrcode";

/**
 * Pure local, Cloudflare-Workers-safe SVG QR code generator.
 * Uses `qrcode.create(...)` module matrix ONLY — zero canvas, zero fs, zero external QR APIs!
 */
export function renderQrSvgFromPayload(payload: string, opts: { size?: number; margin?: number } = {}): string {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const margin = opts.margin ?? 4;
  const totalModules = count + margin * 2;
  const size = opts.size ?? 240;

  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.modules.get(row, col)) {
        const x = col + margin;
        const y = row + margin;
        path += `M${x},${y}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="${size}" height="${size}" role="img" aria-label="UPI payment QR code" shape-rendering="crispEdges"><rect width="${totalModules}" height="${totalModules}" fill="#ffffff"/><path d="${path}" fill="#172b40"/></svg>`;
}
