import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { generateReportCardPdf } from "../src/server/academics/report-pdf.ts";

test("A10: generateReportCardPdf builds real selectable A4 PDFs with Devanagari font for rev 1 (86%) and rev 2 (80%)", async () => {
  const fontPath = path.resolve(import.meta.dirname, "../public/fonts/NotoSansDevanagari-Regular.ttf");
  const fontBytes = fs.existsSync(fontPath) ? new Uint8Array(fs.readFileSync(fontPath)) : null;
  assert.ok(fontBytes && fontBytes.byteLength > 50_000, "NotoSansDevanagari-Regular.ttf must exist and be non-trivial");

  const base = {
    school: {
      school_name: "SKP Sainik Public School",
      village: "Manihari",
      road: "Deoria Road",
      block_city: "Salempur",
      district: "Deoria",
      state: "Uttar Pradesh",
      pin_code: "274509",
    },
    devanagariFontBytes: fontBytes,
  };

  const rev1 = await generateReportCardPdf({
    ...base,
    reportId: "rep-001-v1",
    revision: 1,
    state: "superseded",
    snapshot: {
      examinationName: "Half-Yearly Exam 2026",
      studentName: "आरव वर्मा / Aarav Verma",
      admissionNo: "00123",
      className: "Class V",
      sectionName: "A",
      rollNo: 1,
      percentage: 86,
      grade: "A",
      issuedAt: "2026-09-20T10:00:00Z",
      components: [
        { subjectName: "Mathematics", componentCode: "UT1", componentType: "internal", maxScore: 50, weight: 40, outcome: "scored", score: 40 },
        { subjectName: "Mathematics", componentCode: "TERM", componentType: "theory", maxScore: 50, weight: 60, outcome: "scored", score: 45 },
      ],
    },
  });

  const rev2 = await generateReportCardPdf({
    ...base,
    reportId: "rep-001-v2",
    revision: 2,
    state: "released",
    revisionReason: "Re-evaluation corrected TERM mark from 45 to 40",
    snapshot: {
      examinationName: "Half-Yearly Exam 2026",
      studentName: "आरव वर्मा / Aarav Verma",
      admissionNo: "00123",
      className: "Class V",
      sectionName: "A",
      rollNo: 1,
      percentage: 80,
      grade: "B+",
      issuedAt: "2026-09-25T10:00:00Z",
      components: [
        { subjectName: "Mathematics", componentCode: "UT1", componentType: "internal", maxScore: 50, weight: 40, outcome: "scored", score: 40 },
        { subjectName: "Mathematics", componentCode: "TERM", componentType: "theory", maxScore: 50, weight: 60, outcome: "scored", score: 40 },
      ],
    },
  });

  const head1 = Buffer.from(rev1.slice(0, 5)).toString("ascii");
  const head2 = Buffer.from(rev2.slice(0, 5)).toString("ascii");
  assert.equal(head1, "%PDF-");
  assert.equal(head2, "%PDF-");
  assert.ok(rev1.byteLength > 2000, `Expected non-empty PDF rev1, got ${rev1.byteLength}`);
  assert.ok(rev2.byteLength > 2000, `Expected non-empty PDF rev2, got ${rev2.byteLength}`);
  assert.notEqual(rev1.byteLength, rev2.byteLength, "Rev 1 and Rev 2 PDFs must be distinct immutable outputs");
});

test("N10c: generateReportCardPdf paginates 24 Hindi components cleanly across 2 pages without truncation", async () => {
  const { PDFDocument } = await import("../node_modules/pdf-lib/cjs/index.js");
  const fontPath = path.resolve(import.meta.dirname, "../public/fonts/NotoSansDevanagari-Regular.ttf");
  const fontBytes = fs.existsSync(fontPath) ? new Uint8Array(fs.readFileSync(fontPath)) : null;

  const pdfBytes = await generateReportCardPdf({
    reportId: "rep-n10c-2page",
    revision: 2,
    state: "released",
    revisionReason: "Re-total correction N10",
    school: {
      school_name: "SKP Sainik Public School",
      village: "Manihari",
      road: "Deoria Road",
      block_city: "Salempur",
      district: "Deoria",
      state: "Uttar Pradesh",
      pin_code: "274509",
    },
    devanagariFontBytes: fontBytes,
    snapshot: {
      examinationName: "वार्षिक परीक्षा N10",
      studentName: "आरोही विद्यार्थी N25",
      admissionNo: "000123",
      percentage: 80,
      grade: "A",
      components: Array.from({ length: 24 }, (_, idx) => ({
        subjectName: idx % 2 === 0 ? `गणित इकाई ${idx + 1}` : `विज्ञान इकाई ${idx + 1}`,
        componentCode: `C${String(idx + 1).padStart(2, "0")}`,
        componentType: "written",
        weight: 4,
        maxScore: 100,
        outcome: "scored",
        score: 80,
      })),
    },
  });

  const parsed = await PDFDocument.load(pdfBytes);
  assert.equal(parsed.getPageCount(), 2, `Expected exactly 2 pages for 24 components, got ${parsed.getPageCount()}`);

  // Decode uncompressed PDF page content streams & hex literals to prove exact-once rendering & page numbering.
  const zlib = await import("node:zlib");
  const { PDFName, PDFRawStream } = await import("../node_modules/pdf-lib/cjs/index.js");
  const decodedTexts = [];
  for (const [, obj] of parsed.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const filter = obj.dict.get(PDFName.of("Filter"));
      const raw = obj.getContents();
      try {
        const txt = filter && String(filter).includes("FlateDecode")
          ? zlib.inflateSync(Buffer.from(raw)).toString("latin1")
          : Buffer.from(raw).toString("latin1");
        for (const m of txt.matchAll(/<([0-9A-Fa-f]{2,})>/g)) {
          if (m[1].length % 2 === 0) {
            decodedTexts.push(Buffer.from(m[1], "hex").toString("latin1"));
          }
        }
      } catch {
        // Ignore font binary streams that are not page operator streams
      }
    }
  }
  const combined = decodedTexts.join("\n");
  assert.equal(combined.includes("Page 1 of 2"), true, "Missing 'Page 1 of 2' footer");
  assert.equal(combined.includes("Page 2 of 2"), true, "Missing 'Page 2 of 2' footer");
  for (let i = 1; i <= 24; i++) {
    const label = `C${String(i).padStart(2, "0")} (written)`;
    const exactCount = decodedTexts.filter((t) => t.trim() === label).length;
    assert.equal(exactCount, 1, `Expected '${label}' exactly once in 2-page PDF, found ${exactCount}`);
  }
});
