/**
 * Pure TypeScript (Cloudflare Workers compatible — zero native binaries)
 * image dimension parser for PNG, JPEG, and WebP headers.
 */
export function inspectImageDimensions(
  bytes: Uint8Array,
  mime: "image/png" | "image/jpeg" | "image/webp" | "application/pdf"
): { width: number | null; height: number | null } {
  if (mime === "application/pdf") return { width: null, height: null };

  // PNG: IHDR chunk at offset 16 (width uint32 BE, height uint32 BE)
  if (mime === "image/png" && bytes.length >= 24) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint32(16, false);
    const height = dv.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
  }

  // JPEG: scan SOF0..SOF3 / SOF5..SOF7 / SOF9..SOF11 / SOF13..SOF15 markers
  if (mime === "image/jpeg" && bytes.length >= 4) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = dv.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > bytes.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 7 <= bytes.length) {
        const height = dv.getUint16(offset + 3, false);
        const width = dv.getUint16(offset + 5, false);
        if (width > 0 && height > 0) return { width, height };
      }
      offset += segLen;
    }
  }

  // WebP: VP8X, VP8, or VP8L chunks
  if (mime === "image/webp" && bytes.length >= 30) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (fourcc === "VP8X" && bytes.length >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width: w, height: h };
    }
    if (fourcc === "VP8L" && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { width: w, height: h };
    }
    if (fourcc === "VP8 " && bytes.length >= 30) {
      const w = dv.getUint16(26, true) & 0x3fff;
      const h = dv.getUint16(28, true) & 0x3fff;
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  }

  return { width: null, height: null };
}

/** Checks for common untouched starter/placeholder copy before publishing a CMS page. */
const STARTER_PATTERNS = [
  /^heading$/i,
  /^short introduction$/i,
  /^section heading$/i,
  /^write school-approved copy here\.?$/i,
  /^short description$/i,
  /^highlight$/i,
  /^question\?$/i,
  /^approved answer\.?$/i,
  /^document title$/i,
  /^lorem ipsum/i,
  /\btodo\b/i,
];

export function findStarterPlaceholders(blocks: unknown[]): string[] {
  const hits: string[] = [];
  const walk = (val: unknown, path: string) => {
    if (typeof val === "string") {
      const t = val.trim();
      if (t && STARTER_PATTERNS.some((re) => re.test(t))) {
        hits.push(`${path}: "${t}"`);
      }
    } else if (Array.isArray(val)) {
      val.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (val && typeof val === "object") {
      for (const [k, v] of Object.entries(val)) {
        if (k === "id" || k === "type" || k === "imagePosition") continue;
        walk(v, `${path}.${k}`);
      }
    }
  };
  blocks.forEach((b, i) => walk(b, `Section ${i + 1}`));
  return hits;
}
