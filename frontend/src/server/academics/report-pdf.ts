import "regenerator-runtime/runtime.js";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

export interface ReportPdfInput {
  reportId: string;
  revision: number;
  state: string;
  revisionReason?: string | null;
  school: {
    school_name?: string;
    village?: string;
    road?: string;
    block_city?: string;
    district?: string;
    state?: string;
    pin_code?: string;
  };
  snapshot: {
    examinationName?: string;
    studentName?: string;
    admissionNo?: string;
    className?: string;
    sectionName?: string;
    rollNo?: number | null;
    percentage?: number | null;
    grade?: string | null;
    issuedAt?: string;
    components?: Array<{
      subjectName?: string;
      componentCode?: string;
      componentType?: string;
      maxScore?: number;
      weight?: number;
      outcome?: string;
      score?: number | null;
    }>;
  };
  /** Optional raw TTF bytes for Noto Sans Devanagari (enables full Hindi/Unicode shaping & selectable text!). */
  devanagariFontBytes?: Uint8Array | null;
}

const HAS_DEVANAGARI = /[\u0900-\u097F]/;
const NON_WINANSI = /[^\x00-\x7F\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u20B9]/;

function safeTextForFont(text: string, hasUnicodeFont: boolean): string {
  const s = String(text ?? "").replace(/[\r\n\t]+/g, " ");
  if (hasUnicodeFont) return s;
  // Standard PDF Helvetica cannot encode Devanagari; substitute clearly only when font bytes are missing.
  return s.replace(NON_WINANSI, "?");
}

/**
 * Generates a real, selectable-text A4 PDF report card strictly server-side using pdf-lib + fontkit.
 * Zero external PDF/rendering services. Zero student data ever leaves our runtime.
 */
export async function generateReportCardPdf(input: ReportPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${input.snapshot.examinationName || "Report Card"} - ${input.snapshot.studentName || "Student"} (Rev ${input.revision})`);
  pdf.setProducer("SKP School OS 2.0");
  pdf.setCreator("SKP Sainik Public School");

  const pages: ReturnType<typeof pdf.addPage>[] = [pdf.addPage([595.28, 841.89])]; // A4 portrait (pt)
  let page = pages[0];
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

  const pickFont = (text: string, bold = false): PDFFont => {
    if (devFont && (HAS_DEVANAGARI.test(text) || NON_WINANSI.test(text))) {
      return devFont;
    }
    return bold ? latinBold : latinRegular;
  };

  const drawTextOn = (targetPage: ReturnType<typeof pdf.addPage>, text: string, x: number, y: number, size: number, opts?: { bold?: boolean; color?: ReturnType<typeof rgb> }) => {
    const raw = String(text ?? "");
    const f = pickFont(raw, opts?.bold);
    const cleaned = safeTextForFont(raw, f === devFont);
    targetPage.drawText(cleaned, {
      x,
      y,
      size,
      font: f,
      color: opts?.color ?? rgb(0.09, 0.17, 0.25),
    });
  };
  const drawText = (text: string, x: number, y: number, size: number, opts?: { bold?: boolean; color?: ReturnType<typeof rgb> }) =>
    drawTextOn(page, text, x, y, size, opts);

  const navy = rgb(0.094, 0.204, 0.318);
  const gold = rgb(0.831, 0.686, 0.216);
  const muted = rgb(0.392, 0.455, 0.545);
  const border = rgb(0.82, 0.86, 0.90);
  const softBg = rgb(0.953, 0.969, 0.988);

  // Header band
  page.drawRectangle({ x: 36, y: height - 118, width: width - 72, height: 82, color: navy });
  page.drawRectangle({ x: 36, y: height - 122, width: width - 72, height: 4, color: gold });

  const schoolName = input.school.school_name || "SKP Sainik Public School";
  const addrParts = [
    input.school.village ? `Vill: ${input.school.village}` : null,
    input.school.road || null,
    input.school.block_city || null,
    input.school.district ? `Dist: ${input.school.district}` : null,
    input.school.state || null,
    input.school.pin_code || null,
  ].filter(Boolean);
  const schoolAddr = addrParts.join(", ") || "Manihari, Salempur, Deoria, Uttar Pradesh, 274509";

  drawText(schoolName, 52, height - 66, 17, { bold: true, color: rgb(1, 1, 1) });
  drawText(schoolAddr, 52, height - 86, 9, { color: rgb(0.86, 0.91, 0.96) });
  drawText(
    `OFFICIAL PROGRESS REPORT CARD  |  REVISION ${input.revision}${input.state === "superseded" ? " (SUPERSEDED)" : ""}`,
    52,
    height - 104,
    8.5,
    { bold: true, color: gold }
  );

  // Student metadata card
  let y = height - 144;
  page.drawRectangle({ x: 36, y: y - 78, width: width - 72, height: 82, color: softBg, borderColor: border, borderWidth: 1 });
  drawText("Examination:", 50, y - 16, 9, { color: muted });
  drawText(input.snapshot.examinationName || "Term Examination", 125, y - 16, 10, { bold: true });
  drawText("Report Revision:", 370, y - 16, 9, { color: muted });
  drawText(`Rev ${input.revision} (${input.state.toUpperCase()})`, 452, y - 16, 9.5, { bold: true });

  drawText("Student Name:", 50, y - 36, 9, { color: muted });
  drawText(input.snapshot.studentName || "—", 125, y - 36, 10.5, { bold: true });
  drawText("Admission No.:", 370, y - 36, 9, { color: muted });
  drawText(input.snapshot.admissionNo || "—", 452, y - 36, 9.5, { bold: true });

  drawText("Class / Section:", 50, y - 56, 9, { color: muted });
  drawText(`${input.snapshot.className || "—"} - ${input.snapshot.sectionName || "—"}`, 125, y - 56, 9.5, { bold: true });
  drawText("Roll No.:", 370, y - 56, 9, { color: muted });
  drawText(input.snapshot.rollNo != null ? String(input.snapshot.rollNo) : "—", 452, y - 56, 9.5, { bold: true });

  if (input.revisionReason) {
    drawText(`Revision Note: ${input.revisionReason}`, 50, y - 72, 8.5, { color: rgb(0.55, 0.25, 0.08) });
  }

  const drawTableHeader = () => {
    page.drawRectangle({ x: 36, y: y - 22, width: width - 72, height: 24, color: navy });
    drawText("Subject", 48, y - 14, 9, { bold: true, color: rgb(1, 1, 1) });
    drawText("Component", 220, y - 14, 9, { bold: true, color: rgb(1, 1, 1) });
    drawText("Weight", 318, y - 14, 9, { bold: true, color: rgb(1, 1, 1) });
    drawText("Max Marks", 378, y - 14, 9, { bold: true, color: rgb(1, 1, 1) });
    drawText("Status / Score", 458, y - 14, 9, { bold: true, color: rgb(1, 1, 1) });
    y -= 24;
  };

  const addContinuationPage = () => {
    page = pdf.addPage([595.28, 841.89]);
    pages.push(page);
    page.drawRectangle({ x: 36, y: height - 74, width: width - 72, height: 42, color: navy });
    page.drawRectangle({ x: 36, y: height - 78, width: width - 72, height: 4, color: gold });
    drawText(`${schoolName}  |  ${input.snapshot.examinationName || "Report Card"} (Continued)`, 50, height - 56, 11, { bold: true, color: rgb(1, 1, 1) });
    y = height - 96;
  };

  // Marks table (paginates cleanly instead of truncating multi-subject reports!)
  y -= 110;
  drawTableHeader();

  const components = input.snapshot.components ?? [];
  for (let i = 0; i < components.length; i++) {
    const c = components[i];
    if (y < 140) {
      addContinuationPage();
      drawTableHeader();
    }
    const rowBg = i % 2 === 1 ? rgb(0.975, 0.982, 0.992) : rgb(1, 1, 1);
    page.drawRectangle({ x: 36, y: y - 22, width: width - 72, height: 22, color: rowBg, borderColor: border, borderWidth: 0.5 });
    drawText(c.subjectName || "—", 48, y - 14, 9);
    drawText(`${c.componentCode || "MAIN"} (${c.componentType || "overall"})`, 220, y - 14, 8.5, { color: muted });
    drawText(c.weight != null ? `${c.weight}%` : "—", 318, y - 14, 9);
    drawText(c.maxScore != null ? String(c.maxScore) : "—", 386, y - 14, 9);
    const valText =
      c.outcome === "scored"
        ? String(c.score ?? "—")
        : c.outcome === "absent"
        ? "ABSENT"
        : c.outcome === "exempt"
        ? "EXEMPT"
        : "MISSING";
    drawText(valText, 462, y - 14, 9, { bold: true });
    y -= 22;
  }

  // Ensure summary + signatures fit without colliding with footer
  if (y < 210) {
    addContinuationPage();
  }

  // Summary total band
  y -= 16;
  page.drawRectangle({ x: 36, y: y - 48, width: width - 72, height: 48, color: softBg, borderColor: navy, borderWidth: 1.2 });
  drawText("Weighted Percentage:", 52, y - 29, 10.5, { bold: true });
  const pctStr = input.snapshot.percentage != null ? `${Number(input.snapshot.percentage).toFixed(2)}%` : "Unavailable";
  drawText(pctStr, 178, y - 29, 13, { bold: true, color: navy });

  drawText("Grade:", 340, y - 29, 10.5, { bold: true });
  drawText(input.snapshot.grade || "Not configured", 388, y - 29, 13, { bold: true, color: navy });

  // Superseded watermark note if older revision downloaded
  if (input.state === "superseded") {
    drawText(
      "NOTICE: This earlier report revision has been superseded by a newer corrected revision.",
      52,
      y - 72,
      9,
      { bold: true, color: rgb(0.7, 0.15, 0.15) }
    );
  }

  // Signature & immutability footer on last page; page numbers on every page!
  drawText("Class Teacher Signature", 52, 86, 8.5, { color: muted });
  page.drawLine({ start: { x: 48, y: 98 }, end: { x: 190, y: 98 }, thickness: 0.7, color: border });
  drawText("Principal / Controller Signature", 390, 86, 8.5, { color: muted });
  page.drawLine({ start: { x: 386, y: 98 }, end: { x: 540, y: 98 }, thickness: 0.7, color: border });

  const issuedLabel = input.snapshot.issuedAt ? input.snapshot.issuedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    drawTextOn(
      pages[pIdx],
      `Issued: ${issuedLabel}  |  Ref: ${input.reportId}  |  Page ${pIdx + 1} of ${pages.length}  |  SKP School OS 2.0`,
      36,
      46,
      7.5,
      { color: muted }
    );
  }

  return pdf.save();
}

/**
 * Loads optional Noto Sans Devanagari TTF bytes from same-origin `/fonts/NotoSansDevanagari-Regular.ttf`
 * (works on Cloudflare Workers static assets AND local Next.js!). Returns null gracefully if absent.
 */
export async function loadDevanagariFontBytes(originUrl: string): Promise<Uint8Array | null> {
  try {
    const fontUrl = new URL("/fonts/NotoSansDevanagari-Regular.ttf", originUrl).toString();
    const res = await fetch(fontUrl, { cache: "force-cache" });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > 1000 ? buf : null;
  } catch {
    return null;
  }
}
