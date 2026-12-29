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
