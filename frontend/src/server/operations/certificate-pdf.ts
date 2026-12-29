import "regenerator-runtime/runtime.js";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";

export interface CertificatePdfInput {
  serialNo: string;
  certificateType: string;
  issuedOn: string;
  studentName: string;
  admissionNo?: string;
  purpose: string;
  verifyUrl: string;
  revokedAt?: string | null;
  revokeReason?: string | null;
  school: {
    school_name?: string;
    village?: string;
    road?: string;
    block_city?: string;
    district?: string;
    state?: string;
    pin_code?: string;
  };
  titleEn?: string;
  titleHi?: string;
  bodyText?: string;
  devanagariFontBytes?: Uint8Array | null;
}

const HAS_DEVANAGARI = /[\u0900-\u097F]/;
const NON_WINANSI = /[^\x00-\x7F\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u20B9]/;

function safeText(text: string, hasUnicode: boolean): string {
  const s = String(text ?? "").replace(/[\r\n\t]+/g, " ");
  return hasUnicode ? s : s.replace(NON_WINANSI, "?");
}

const TYPE_TITLES: Record<string, { en: string; hi: string }> = {
  bonafide: { en: "BONAFIDE CERTIFICATE", hi: "अध्ययनरत प्रमाणपत्र" },
  character: { en: "CHARACTER CERTIFICATE", hi: "चरित्र प्रमाणपत्र" },
  transfer: { en: "TRANSFER CERTIFICATE", hi: "स्थानांतरण प्रमाणपत्र" },
  participation: { en: "PARTICIPATION CERTIFICATE", hi: "सहभागिता प्रमाणपत्र" },
  study: { en: "STUDY CERTIFICATE", hi: "अध्ययन प्रमाणपत्र" },
};

/**
 * R5 / D19: Pure-JS A4 Certificate PDF generator w/ embedded opaque QR code.
 * Runs identically in Node.js and Cloudflare Workers. Zero external PDF or QR services.
 * Never embeds database IDs or private verification hashes inside visible text — QR points strictly
 * to the opaque public verification URL returning minimal validity status only.
 */
export async function generateCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${input.serialNo} - ${input.certificateType}`);
  pdf.setProducer("SKP School OS 2.0");
  pdf.setCreator("SKP Sainik Public School");

  const page = pdf.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  const latinRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const latinBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let devFont: PDFFont | null = null;
  if (input.devanagariFontBytes && input.devanagariFontBytes.byteLength > 1000) {
    try {
      devFont = await pdf.embedFont(input.devanagariFontBytes, { subset: true });
    } catch {
      devFont = null;
    }
  }

  const draw = (text: string, x: number, y: number, size: number, bold = false, color = rgb(0.09, 0.17, 0.25)) => {
    const raw = String(text ?? "");
    const f = devFont && (HAS_DEVANAGARI.test(raw) || NON_WINANSI.test(raw)) ? devFont : bold ? latinBold : latinRegular;
    page.drawText(safeText(raw, f === devFont), { x, y, size, font: f, color });
  };

  const navy = rgb(0.094, 0.204, 0.318);
  const gold = rgb(0.831, 0.686, 0.216);
  const muted = rgb(0.39, 0.45, 0.54);

  // Decorative double border (A4 monochrome-print friendly)
  page.drawRectangle({ x: 28, y: 28, width: width - 56, height: height - 56, borderColor: navy, borderWidth: 2 });
  page.drawRectangle({ x: 34, y: 34, width: width - 68, height: height - 68, borderColor: gold, borderWidth: 1 });

  // Header
  page.drawRectangle({ x: 36, y: height - 134, width: width - 72, height: 96, color: navy });
  const schoolName = input.school.school_name || "SKP Sainik Public School";
  const addrParts = [
    input.school.village ? `Vill: ${input.school.village}` : null,
    input.school.road || null,
    input.school.block_city || null,
    input.school.district ? `Dist: ${input.school.district}` : null,
    input.school.state || null,
    input.school.pin_code || null,
  ].filter(Boolean);
  const schoolAddr = addrParts.join(", ") || "Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509";
  draw(schoolName, 56, height - 74, 20, true, rgb(1, 1, 1));
  draw(schoolAddr, 56, height - 98, 9.5, false, rgb(0.89, 0.92, 0.96));
  draw(`Serial No: ${input.serialNo}    |    Issued On: ${input.issuedOn}`, 56, height - 118, 9.5, true, gold);

  // Title
  const tDef = TYPE_TITLES[input.certificateType] || { en: "OFFICIAL CERTIFICATE", hi: "आधिकारिक प्रमाणपत्र" };
  draw(input.titleEn || tDef.en, 56, height - 190, 22, true, navy);
  if (devFont) {
    draw(input.titleHi || tDef.hi, 56, height - 216, 13, false, muted);
  }

  // Watermark if revoked
  if (input.revokedAt) {
    page.drawRectangle({ x: 56, y: height - 266, width: width - 112, height: 34, color: rgb(0.99, 0.92, 0.92), borderColor: rgb(0.75, 0.15, 0.15), borderWidth: 1 });
    draw(`REVOKED ON ${String(input.revokedAt).slice(0, 10)}${input.revokeReason ? ` — ${input.revokeReason}` : ""}`, 68, height - 253, 10.5, true, rgb(0.65, 0.1, 0.1));
  }

  // Body paragraphs
  const bodyY = input.revokedAt ? height - 310 : height - 280;
  const statement =
    input.bodyText ||
    `This is to certify that ${input.studentName}${input.admissionNo ? ` (Admission No: ${input.admissionNo})` : ""} is / was a bonafide student of ${schoolName}.`;
  // Simple line wrapper at ~76 chars
  const words = statement.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > 74) {
      lines.push(cur.trim());
      cur = w;
    } else {
      cur = `${cur} ${w}`.trim();
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  lines.forEach((ln, idx) => draw(ln, 56, bodyY - idx * 22, 12.5));

  draw(`Purpose: ${input.purpose}`, 56, bodyY - lines.length * 22 - 28, 11.5, true, navy);
  draw("This document is issued by school authority and can be verified using the QR code below.", 56, bodyY - lines.length * 22 - 58, 10, false, muted);

  // Embedded vector QR code drawn directly as pdf-lib rectangles from QRCode.create() matrix.
  // 100% pure JS (zero canvas/zlib/external APIs) — works identically on Cloudflare Workers and Node.js!
  const qr = QRCode.create(input.verifyUrl, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const qrBox = 108;
  const quiet = 1;
  const cell = qrBox / (size + quiet * 2);
  const qx = 56;
  const qy = 92;
  page.drawRectangle({ x: qx, y: qy, width: qrBox, height: qrBox, color: rgb(1, 1, 1), borderColor: rgb(0.82, 0.86, 0.90), borderWidth: 0.75 });
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (qr.modules.get(r, c)) {
        page.drawRectangle({
          x: qx + (c + quiet) * cell,
          y: qy + qrBox - (r + quiet + 1) * cell,
          width: cell + 0.05,
          height: cell + 0.05,
          color: rgb(0.05, 0.09, 0.16),
        });
      }
    }
  }
  draw("Scan to verify validity", 56, 74, 9, true, navy);
  draw("Public check shows status only (no personal data).", 56, 60, 8, false, muted);

  // Signatory block
  page.drawLine({ start: { x: width - 220, y: 120 }, end: { x: width - 56, y: 120 }, thickness: 1, color: navy });
  draw("Authorised Signatory", width - 200, 102, 10, true, navy);
  draw(schoolName, width - 200, 88, 9, false, muted);

  return pdf.save();
}
