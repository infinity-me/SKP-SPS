'use client';
import { useState, useEffect, useRef } from 'react';
import { studentService, feeService, resultService } from '@/lib/api';
import { CLASSES, SECTIONS, TERMS, SUBJECTS, formatCurrency, grade } from '@/lib/utils';
import { Printer, FileText, Receipt, BarChart3, ChevronDown, Search } from 'lucide-react';

/* ─────────────────────────────────────────
   PRINT STYLES — injected into document head
───────────────────────────────────────── */
const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  #print-area, #print-area * { visibility: visible !important; }
  #print-area {
    position: fixed !important;
    top: 0 !important; left: 0 !important;
    width: 100% !important; height: auto !important;
    padding: 0 !important; margin: 0 !important;
    background: white !important;
    z-index: 99999 !important;
  }
  @page { margin: 12mm 15mm; size: A4 portrait; }
}
`;

// Neutral fallback school header — confirm official address, phone & affiliation in /admin/settings (never guess Indore/Kannauj/Deoria!)
const SCHOOL = {
  name: 'SKP Sainik Public School',
  address: 'Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509',
  phone: '[Confirm official phone in Settings]',
  email: '[Confirm official email in Settings]',
  affiliation: 'Affiliated to CBSE (Confirm Affiliation No. in Settings)',
};

/* ─────── Helpers ─────── */
function fmtDate(d?: string | Date) {
  if (!d) return new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
}

function division(pct: number) {
  if (pct >= 60) return 'First Division';
  if (pct >= 45) return 'Second Division';
  if (pct >= 33) return 'Third Division';
  return 'Fail';
}

/* ══════════════════════════════════════════
   MARKSHEET COMPONENT (printable)
══════════════════════════════════════════ */
function Marksheet({ student, results, term }: { student: any; results: any[]; term: string }) {
  const studentResults = results.filter(r => r.term === term);
  const totalObtained = studentResults.reduce((a, r) => a + (r.marks ?? 0), 0);
  const totalMax = studentResults.reduce((a, r) => a + (r.total ?? 0), 0);
  const pct = totalMax > 0 ? Math.round((totalObtained / totalMax) * 100) : 0;
  const div = division(pct);
  const allPass = studentResults.length > 0 && studentResults.every(r => r.total > 0 && (r.marks / r.total) * 100 >= 33);

  return (
    <div style={{ fontFamily: 'Times New Roman, serif', background: 'white', color: '#000', padding: '12px', minHeight: '100%' }}>
      {/* School Header */}
      <div style={{ textAlign: 'center', borderBottom: '3px double #000', paddingBottom: '10px', marginBottom: '10px' }}>
        <p style={{ fontSize: '11px', margin: 0 }}>{SCHOOL.affiliation}</p>
        <h1 style={{ fontSize: '22px', fontWeight: 'bold', margin: '4px 0', textTransform: 'uppercase', letterSpacing: '1px' }}>{SCHOOL.name}</h1>
        <p style={{ fontSize: '11px', margin: 0 }}>{SCHOOL.address}</p>
        <p style={{ fontSize: '11px', margin: '2px 0' }}>Phone: {SCHOOL.phone} | Email: {SCHOOL.email}</p>
      </div>

      {/* Title */}
      <div style={{ textAlign: 'center', margin: '8px 0 12px', borderBottom: '1px solid #000', paddingBottom: '6px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0, textDecoration: 'underline', textTransform: 'uppercase' }}>
          MARK SHEET
        </h2>
        <p style={{ fontSize: '12px', margin: '2px 0' }}>{term}</p>
      </div>

      {/* Student Details */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '14px', fontSize: '12px' }}>
        <tbody>
          <tr>
            <td style={{ padding: '3px 0', width: '25%' }}><strong>Student Name:</strong></td>
            <td style={{ padding: '3px 0', width: '35%', borderBottom: '1px solid #888' }}>{student?.user?.name || '_______________'}</td>
            <td style={{ padding: '3px 0 3px 20px', width: '20%' }}><strong>Admission No.:</strong></td>
            <td style={{ padding: '3px 0', width: '20%', borderBottom: '1px solid #888' }}>{student?.admissionNo || '___'}</td>
          </tr>
          <tr>
            <td style={{ padding: '3px 0' }}><strong>Class & Section:</strong></td>
            <td style={{ padding: '3px 0', borderBottom: '1px solid #888' }}>{student?.class} – Section {student?.section}</td>
            <td style={{ padding: '3px 0 3px 20px' }}><strong>Date of Birth:</strong></td>
            <td style={{ padding: '3px 0', borderBottom: '1px solid #888' }}>{student?.dob ? fmtDate(student.dob) : '_______________'}</td>
          </tr>
          <tr>
            <td style={{ padding: '3px 0' }}><strong>Father's Name:</strong></td>
            <td style={{ padding: '3px 0', borderBottom: '1px solid #888' }}>{student?.parentName || '_______________'}</td>
            <td style={{ padding: '3px 0 3px 20px' }}><strong>Academic Year:</strong></td>
            <td style={{ padding: '3px 0', borderBottom: '1px solid #888' }}>2025–2026</td>
          </tr>
        </tbody>
      </table>

      {/* Marks Table */}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '14px' }}>
        <thead>
          <tr style={{ background: '#f0f0f0' }}>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'left', width: '32px' }}>S.No.</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'left' }}>Subject</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center', width: '70px' }}>Max. Marks</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center', width: '70px' }}>Pass Marks</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center', width: '80px' }}>Marks Obtained</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center', width: '55px' }}>Grade</th>
            <th style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center', width: '55px' }}>Result</th>
          </tr>
        </thead>
        <tbody>
          {studentResults.length > 0 ? studentResults.map((r, i) => {
            const passMark = Math.round((r.total ?? 100) * 0.33);
            const g = grade(r.marks ?? 0, r.total ?? 100);
            const passed = (r.total ?? 0) > 0 && ((r.marks ?? 0) / r.total) * 100 >= 33;
            return (
              <tr key={r.id} style={{ background: i % 2 === 0 ? '#fafafa' : 'white' }}>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>{i + 1}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px' }}>{r.subject}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>{r.total}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>{passMark}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center', fontWeight: 'bold' }}>{r.marks}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center', fontWeight: 'bold' }}>{g.g}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center', fontWeight: 'bold', color: '#000' }}>{passed ? 'Pass' : 'Fail'}</td>
              </tr>
            );
          }) : (
            // Empty rows for manual fill
            SUBJECTS.slice(0, 8).map((sub, i) => (
              <tr key={i} style={{ background: i % 2 === 0 ? '#fafafa' : 'white' }}>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>{i + 1}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px' }}>{sub}</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>100</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}>33</td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}></td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}></td>
                <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'center' }}></td>
              </tr>
            ))
          )}
          {/* Total Row */}
          <tr style={{ background: '#e8e8e8', fontWeight: 'bold' }}>
            <td colSpan={2} style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'right' }}>TOTAL</td>
            <td style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center' }}>{totalMax || '___'}</td>
            <td style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center' }}>—</td>
            <td style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center' }}>{totalObtained || '___'}</td>
            <td style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center' }}>—</td>
            <td style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'center' }}>—</td>
          </tr>
        </tbody>
      </table>

      {/* Result Summary */}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '18px' }}>
        <tbody>
          <tr>
            <td style={{ padding: '4px 0', width: '25%' }}><strong>Percentage:</strong></td>
            <td style={{ padding: '4px 0', width: '25%', borderBottom: '1px solid #888', fontWeight: 'bold', fontSize: '14px' }}>{pct || '___'}%</td>
            <td style={{ padding: '4px 0 4px 20px', width: '20%' }}><strong>Division:</strong></td>
            <td style={{ padding: '4px 0', width: '30%', borderBottom: '1px solid #888', fontWeight: 'bold' }}>{studentResults.length > 0 ? div : '___________'}</td>
          </tr>
          <tr>
            <td style={{ padding: '4px 0' }}><strong>Overall Result:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888', fontWeight: 'bold', fontSize: '14px' }}>
              {studentResults.length > 0 ? (allPass ? 'PASS' : 'FAIL') : '___________'}
            </td>
            <td style={{ padding: '4px 0 4px 20px' }}><strong>Grade:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888', fontWeight: 'bold' }}>
              {studentResults.length > 0 ? grade(totalObtained, totalMax).g : '___'}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Signatures */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '32px', fontSize: '12px' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ borderTop: '1px solid #000', width: '140px', paddingTop: '4px', marginTop: '28px' }}>Class Teacher</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ borderTop: '1px solid #000', width: '140px', paddingTop: '4px', marginTop: '28px' }}>Exam Controller</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ borderTop: '1px solid #000', width: '140px', paddingTop: '4px', marginTop: '28px' }}>Principal</div>
        </div>
      </div>
      <div style={{ textAlign: 'center', marginTop: '14px', fontSize: '10px', color: '#555', borderTop: '1px dashed #ccc', paddingTop: '6px' }}>
        This mark sheet is computer generated. If any discrepancy, please contact the school office within 7 days of issue.
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   FEE RECEIPT COMPONENT (printable)
══════════════════════════════════════════ */
function FeeReceipt({ student, fees, receiptNo }: { student: any; fees: any[]; receiptNo: string }) {
  const paidFees = fees.filter(f => f.status === 'paid');
  const total = paidFees.reduce((a, f) => a + f.amount, 0);
  const totalWords = amountInWords(total);

  return (
    <div style={{ fontFamily: 'Arial, sans-serif', background: 'white', color: '#000', padding: '16px', maxWidth: '680px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ textAlign: 'center', borderBottom: '3px double #000', paddingBottom: '10px', marginBottom: '12px' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 'bold', margin: '0 0 4px', textTransform: 'uppercase' }}>{SCHOOL.name}</h1>
        <p style={{ fontSize: '11px', margin: '0' }}>{SCHOOL.address}</p>
        <p style={{ fontSize: '11px', margin: '2px 0' }}>Phone: {SCHOOL.phone}</p>
      </div>

      {/* Receipt Title */}
      <div style={{ textAlign: 'center', marginBottom: '14px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 'bold', textDecoration: 'underline', margin: 0 }}>FEE RECEIPT</h2>
      </div>

      {/* Receipt Header Details */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontSize: '12px' }}>
        <div>
          <strong>Receipt No.:</strong> {receiptNo}
        </div>
        <div>
          <strong>Date:</strong> {fmtDate()}
        </div>
      </div>

      {/* Student Info */}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '14px' }}>
        <tbody>
          <tr>
            <td style={{ padding: '4px 0', width: '30%' }}><strong>Student Name:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888', fontWeight: 'bold' }}>{student?.user?.name}</td>
            <td style={{ padding: '4px 0 4px 20px', width: '25%' }}><strong>Adm. No.:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888' }}>{student?.admissionNo}</td>
          </tr>
          <tr>
            <td style={{ padding: '4px 0' }}><strong>Class & Section:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888' }}>{student?.class} – {student?.section}</td>
            <td style={{ padding: '4px 0 4px 20px' }}><strong>Father's Name:</strong></td>
            <td style={{ padding: '4px 0', borderBottom: '1px solid #888' }}>{student?.parentName || '—'}</td>
          </tr>
        </tbody>
      </table>

      {/* Fee Details Table */}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '14px' }}>
        <thead>
          <tr style={{ background: '#222', color: 'white' }}>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'left', width: '40px' }}>S.No.</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'left' }}>Fee Head</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'center', width: '100px' }}>Due Date</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', width: '110px' }}>Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {paidFees.map((f, i) => (
            <tr key={f.id} style={{ background: i % 2 === 0 ? '#f9f9f9' : 'white' }}>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'center' }}>{i + 1}</td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px' }}>{f.type}</td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'center' }}>
                {new Date(f.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'right', fontWeight: 'bold' }}>
                {f.amount.toLocaleString('en-IN')}
              </td>
            </tr>
          ))}
          <tr style={{ background: '#e8e8e8', fontWeight: 'bold' }}>
            <td colSpan={3} style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', fontSize: '13px' }}>TOTAL</td>
            <td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', fontSize: '14px' }}>₹ {total.toLocaleString('en-IN')}</td>
          </tr>
        </tbody>
      </table>

      {/* Amount in Words */}
      <div style={{ border: '1px solid #000', padding: '8px 12px', marginBottom: '16px', fontSize: '12px', background: '#f9f9f9' }}>
        <strong>Amount in Words:</strong> Rupees {totalWords} Only
      </div>

      {/* Payment Mode */}
      <div style={{ display: 'flex', gap: '24px', fontSize: '12px', marginBottom: '20px' }}>
        <span><strong>Payment Mode:</strong> Cash / Online</span>
        <span><strong>Status:</strong> <strong style={{ color: '#000' }}>PAID</strong></span>
      </div>

      {/* Signatures */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '28px', fontSize: '12px' }}>
        <div>
          <div style={{ borderTop: '1px solid #000', width: '160px', paddingTop: '4px', marginTop: '28px' }}>Parent Signature</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: '11px', color: '#555', margin: '0 0 2px' }}>Received with Thanks</p>
          <div style={{ borderTop: '1px solid #000', width: '160px', paddingTop: '4px', marginTop: '20px' }}>Cashier / Accountant</div>
        </div>
      </div>

      <div style={{ textAlign: 'center', marginTop: '14px', fontSize: '10px', color: '#777', borderTop: '1px dashed #ccc', paddingTop: '6px' }}>
        This is a computer-generated receipt. No signature required if amount is paid online.
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   DUE NOTICE COMPONENT (printable)
══════════════════════════════════════════ */
function DueNotice({ student, fees }: { student: any; fees: any[] }) {
  const pendingFees = fees.filter(f => f.status === 'pending');
  const total = pendingFees.reduce((a, f) => a + f.amount, 0);

  return (
    <div style={{ fontFamily: 'Arial, sans-serif', background: 'white', color: '#000', padding: '16px', maxWidth: '680px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ textAlign: 'center', borderBottom: '3px double #000', paddingBottom: '10px', marginBottom: '16px' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 'bold', margin: '0 0 4px', textTransform: 'uppercase' }}>{SCHOOL.name}</h1>
        <p style={{ fontSize: '11px', margin: 0 }}>{SCHOOL.address} | Phone: {SCHOOL.phone}</p>
      </div>

      <div style={{ textAlign: 'center', marginBottom: '16px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 'bold', textDecoration: 'underline', margin: 0, textTransform: 'uppercase' }}>Fee Due Notice</h2>
        <p style={{ fontSize: '11px', margin: '4px 0 0' }}>Date: {fmtDate()}</p>
      </div>

      {/* Addressed to */}
      <div style={{ fontSize: '12.5px', marginBottom: '14px', lineHeight: 1.7 }}>
        <p style={{ margin: 0 }}><strong>To,</strong></p>
        <p style={{ margin: 0 }}>{student?.parentName || 'Parent / Guardian'},</p>
        <p style={{ margin: 0 }}>Parent/Guardian of <strong>{student?.user?.name}</strong></p>
        <p style={{ margin: 0 }}>Class: <strong>{student?.class} – Section {student?.section}</strong> | Admission No.: <strong>{student?.admissionNo}</strong></p>
      </div>

      {/* Body */}
      <div style={{ fontSize: '12.5px', marginBottom: '14px', lineHeight: 1.8 }}>
        <p style={{ margin: '0 0 8px' }}>Dear Parent/Guardian,</p>
        <p style={{ margin: '0 0 8px' }}>
          This is to inform you that the following fee amount is <strong>due and pending</strong> for your ward{' '}
          <strong>{student?.user?.name}</strong>. Kindly make the payment at the earliest to avoid any inconvenience.
        </p>
      </div>

      {/* Due Table */}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '14px' }}>
        <thead>
          <tr style={{ background: '#333', color: 'white' }}>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'left', width: '40px' }}>S.No.</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'left' }}>Fee Head</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'center', width: '110px' }}>Due Date</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', width: '110px' }}>Amount (₹)</th>
            <th style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'center', width: '80px' }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {pendingFees.map((f, i) => (
            <tr key={f.id} style={{ background: i % 2 === 0 ? '#fff8f8' : 'white' }}>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'center' }}>{i + 1}</td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px' }}>{f.type}</td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'center' }}>
                {new Date(f.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'right', fontWeight: 'bold' }}>
                ₹ {f.amount.toLocaleString('en-IN')}
              </td>
              <td style={{ border: '1px solid #ccc', padding: '5px 10px', textAlign: 'center', color: '#cc0000', fontWeight: 'bold' }}>
                PENDING
              </td>
            </tr>
          ))}
          <tr style={{ background: '#fde8e8', fontWeight: 'bold' }}>
            <td colSpan={3} style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>TOTAL DUE</td>
            <td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', fontSize: '14px', color: '#cc0000' }}>₹ {total.toLocaleString('en-IN')}</td>
            <td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'center' }}>—</td>
          </tr>
        </tbody>
      </table>

      {/* Note */}
      <div style={{ border: '1px solid #cc0000', padding: '8px 12px', marginBottom: '16px', fontSize: '12px', background: '#fff8f8', borderRadius: '4px' }}>
        <strong>Note:</strong> Kindly deposit the above due amount in the school office during school hours (9:00 AM – 2:00 PM) or pay online at {SCHOOL.email}. Non-payment may result in <strong>withholding of examination/TC</strong>.
      </div>

      <p style={{ fontSize: '12px', marginBottom: '24px' }}>Thanking you,<br /><strong>Principal</strong><br />{SCHOOL.name}</p>

      {/* Ack Strip */}
      <div style={{ borderTop: '2px dashed #000', paddingTop: '10px', marginTop: '8px', fontSize: '11.5px' }}>
        <p style={{ margin: '0 0 12px', textAlign: 'center', fontWeight: 'bold' }}>── CUT HERE — ACKNOWLEDGEMENT SLIP ──</p>
        <div style={{ display: 'flex', gap: '40px' }}>
          <span><strong>Student:</strong> {student?.user?.name}</span>
          <span><strong>Class:</strong> {student?.class}-{student?.section}</span>
          <span><strong>Total Due:</strong> ₹ {total.toLocaleString('en-IN')}</span>
          <span><strong>Date:</strong> _____________</span>
        </div>
        <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'space-between' }}>
          <span>Parent Signature: _______________________</span>
          <span>Office Stamp & Signature: _______________________</span>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   CLASS RESULT SHEET (all students, one page)
══════════════════════════════════════════ */
function ClassResultSheet({ students, results, cls, section, term }: any) {
  return (
    <div style={{ fontFamily: 'Arial, sans-serif', background: 'white', color: '#000', padding: '12px' }}>
      <div style={{ textAlign: 'center', borderBottom: '3px double #000', paddingBottom: '8px', marginBottom: '10px' }}>
        <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: '0 0 3px', textTransform: 'uppercase' }}>{SCHOOL.name}</h1>
        <p style={{ fontSize: '11px', margin: 0 }}>{SCHOOL.address}</p>
      </div>
      <div style={{ textAlign: 'center', marginBottom: '10px' }}>
        <h2 style={{ fontSize: '15px', fontWeight: 'bold', margin: 0, textDecoration: 'underline' }}>CLASS RESULT SHEET</h2>
        <p style={{ fontSize: '12px', margin: '3px 0' }}>Class: <strong>{cls}</strong> | Section: <strong>{section}</strong> | Exam: <strong>{term}</strong> | Academic Year: 2025–26</p>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
        <thead>
          <tr style={{ background: '#222', color: 'white' }}>
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '32px' }}>S.No.</th>
            <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left' }}>Student Name</th>
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '70px' }}>Adm. No.</th>
            {SUBJECTS.slice(0, 6).map(s => (
              <th key={s} style={{ border: '1px solid #000', padding: '5px 4px', width: '60px', fontSize: '10px' }}>
                {s.split(' ')[0].slice(0, 7)}
              </th>
            ))}
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '55px' }}>Total</th>
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '50px' }}>%</th>
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '45px' }}>Grade</th>
            <th style={{ border: '1px solid #000', padding: '5px 6px', width: '45px' }}>Result</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s: any, idx: number) => {
            const sr = results.filter((r: any) => r.studentId === s.id && r.term === term);
            const totalObt = sr.reduce((a: number, r: any) => a + (r.marks ?? 0), 0);
            const totalMax = sr.reduce((a: number, r: any) => a + (r.total ?? 0), 0);
            const pct = totalMax > 0 ? Math.round((totalObt / totalMax) * 100) : 0;
            const g = grade(totalObt, totalMax || 1);
            const allPass = sr.length > 0 && sr.every((r: any) => (r.total ?? 0) > 0 && ((r.marks ?? 0) / r.total) * 100 >= 33);
            return (
              <tr key={s.id} style={{ background: idx % 2 === 0 ? '#fafafa' : 'white' }}>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{idx + 1}</td>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', fontWeight: 600 }}>{s.user?.name}</td>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontSize: '10px' }}>{s.admissionNo}</td>
                {SUBJECTS.slice(0, 6).map(sub => {
                  const r = sr.find((x: any) => x.subject === sub);
                  const isFail = r && (r.total ?? 0) > 0 && ((r.marks ?? 0) / r.total) * 100 < 33;
                  return <td key={sub} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: r ? 600 : 400, color: isFail ? '#cc0000' : '#000' }}>{r ? r.marks : '—'}</td>;
                })}
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: 700 }}>{totalObt || '—'}</td>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{pct ? `${pct}%` : '—'}</td>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: 700 }}>{sr.length > 0 ? g.g : '—'}</td>
                <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: 700, color: allPass ? '#000' : sr.length > 0 ? '#cc0000' : '#000' }}>
                  {sr.length > 0 ? (allPass ? 'P' : 'F') : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '28px', fontSize: '12px' }}>
        <div style={{ borderTop: '1px solid #000', paddingTop: '4px', marginTop: '20px', width: '140px', textAlign: 'center' }}>Class Teacher</div>
        <div style={{ borderTop: '1px solid #000', paddingTop: '4px', marginTop: '20px', width: '140px', textAlign: 'center' }}>Exam Controller</div>
        <div style={{ borderTop: '1px solid #000', paddingTop: '4px', marginTop: '20px', width: '140px', textAlign: 'center' }}>Principal</div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   AMOUNT IN WORDS (simple)
══════════════════════════════════════════ */
function amountInWords(n: number): string {
  if (n === 0) return 'Zero';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function toWords(num: number): string {
    if (num < 20) return ones[num];
    if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 ? ' ' + ones[num % 10] : '');
    if (num < 1000) return ones[Math.floor(num / 100)] + ' Hundred' + (num % 100 ? ' ' + toWords(num % 100) : '');
    if (num < 100000) return toWords(Math.floor(num / 1000)) + ' Thousand' + (num % 1000 ? ' ' + toWords(num % 1000) : '');
    if (num < 10000000) return toWords(Math.floor(num / 100000)) + ' Lakh' + (num % 100000 ? ' ' + toWords(num % 100000) : '');
    return toWords(Math.floor(num / 10000000)) + ' Crore' + (num % 10000000 ? ' ' + toWords(num % 10000000) : '');
  }
  return toWords(Math.round(n));
}

/* ══════════════════════════════════════════
   MAIN PAGE
══════════════════════════════════════════ */
const DOC_TYPES = [
  { id: 'marksheet', label: 'Student Marksheet', icon: FileText, color: '#3b82f6', desc: 'Individual subject-wise result with grades & division' },
  { id: 'fee-receipt', label: 'Fee Receipt', icon: Receipt, color: '#10b981', desc: 'Paid fee receipt with school letterhead' },
  { id: 'due-notice', label: 'Fee Due Notice', icon: FileText, color: '#ef4444', desc: 'Outstanding dues letter with acknowledgement slip' },
  { id: 'class-sheet', label: 'Class Result Sheet', icon: BarChart3, color: '#8b5cf6', desc: 'All students in a class on one consolidated sheet' },
];

export default function PrintablesPage() {
  const [docType, setDocType] = useState('marksheet');
  const [students, setStudents] = useState<any[]>([]);
  const [allResults, setAllResults] = useState<any[]>([]);
  const [allFees, setAllFees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterClass, setFilterClass] = useState(CLASSES[4]); // Class V default
  const [filterSection, setFilterSection] = useState('A');
  const [filterTerm, setFilterTerm] = useState(TERMS[4]);
  const [filterStudent, setFilterStudent] = useState('');
  const [receiptNo, setReceiptNo] = useState(`RCP-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`);

  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all([
      studentService.getAll().catch(() => ({ data: { data: [] } })),
      resultService.getAll().catch(() => ({ data: { data: [] } })),
      feeService.getAll().catch(() => ({ data: { data: [] } })),
    ]).then(([s, r, f]) => {
      setStudents(s.data.data || []);
      setAllResults(r.data.data || []);
      setAllFees(f.data.data || []);
    }).finally(() => setLoading(false));
  }, []);

  const classStudents = students.filter(s => s.class === filterClass && s.section === filterSection);
  const selectedStudent = students.find(s => s.id === parseInt(filterStudent)) || classStudents[0];
  const studentResults = allResults.filter(r => r.studentId === selectedStudent?.id);
  const studentFees = allFees.filter(f => f.studentId === selectedStudent?.id);

  function handlePrint() {
    // Inject print CSS once
    if (!document.getElementById('print-style')) {
      const style = document.createElement('style');
      style.id = 'print-style';
      style.innerHTML = PRINT_CSS;
      document.head.appendChild(style);
    }
    window.print();
  }

  const docCfg = DOC_TYPES.find(d => d.id === docType)!;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Printables & Reports</h1>
          <p className="section-subtitle">Marksheets, fee receipts, due notices & class result sheets</p>
        </div>
        <button className="btn btn-primary" onClick={handlePrint} style={{ gap: '8px', fontSize: '14px', padding: '10px 22px' }}>
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '20px', alignItems: 'start' }}>
        {/* ── LEFT: Controls ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Document Type */}
          <div className="card" style={{ padding: '16px' }}>
            <p style={{ fontSize: '11.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '10px' }}>Document Type</p>
            {DOC_TYPES.map(d => {
              const Icon = d.icon;
              const active = docType === d.id;
              return (
                <button key={d.id} onClick={() => setDocType(d.id)} style={{
                  width: '100%', padding: '10px 12px', border: `1.5px solid ${active ? d.color : '#f1f5f9'}`,
                  borderRadius: '12px', background: active ? `${d.color}0d` : 'white',
                  display: 'flex', gap: '10px', alignItems: 'center', cursor: 'pointer',
                  marginBottom: '6px', transition: 'all 0.15s', textAlign: 'left',
                }}>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: `${d.color}18`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon size={15} color={d.color} />
                  </div>
                  <div>
                    <p style={{ fontSize: '13px', fontWeight: 700, color: active ? d.color : '#374151', margin: 0 }}>{d.label}</p>
                    <p style={{ fontSize: '11px', color: '#94a3b8', margin: 0 }}>{d.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Filters */}
          <div className="card" style={{ padding: '16px' }}>
            <p style={{ fontSize: '11.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '12px' }}>Filter Options</p>

            <div className="form-group">
              <label className="form-label">Class</label>
              <select className="form-control" value={filterClass} onChange={e => { setFilterClass(e.target.value); setFilterStudent(''); }}>
                {CLASSES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Section</label>
              <select className="form-control" value={filterSection} onChange={e => { setFilterSection(e.target.value); setFilterStudent(''); }}>
                {SECTIONS.map(s => <option key={s}>Section {s}</option>)}
              </select>
            </div>

            {docType !== 'class-sheet' && (
              <div className="form-group">
                <label className="form-label">Student</label>
                <select className="form-control" value={filterStudent} onChange={e => setFilterStudent(e.target.value)}>
                  {classStudents.length === 0 && <option value="">No students in this class</option>}
                  {classStudents.map(s => <option key={s.id} value={s.id}>{s.user?.name} (#{s.admissionNo})</option>)}
                </select>
              </div>
            )}

            {(docType === 'marksheet' || docType === 'class-sheet') && (
              <div className="form-group">
                <label className="form-label">Exam / Term</label>
                <select className="form-control" value={filterTerm} onChange={e => setFilterTerm(e.target.value)}>
                  {TERMS.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
            )}

            {docType === 'fee-receipt' && (
              <div className="form-group">
                <label className="form-label">Receipt No.</label>
                <input className="form-control" value={receiptNo} onChange={e => setReceiptNo(e.target.value)} />
              </div>
            )}

            <div style={{ marginTop: '4px', padding: '10px 12px', background: '#f0fdf4', borderRadius: '10px', fontSize: '12px', color: '#15803d' }}>
              ✅ {docType === 'class-sheet' ? `${classStudents.length} students` : `Selected: ${selectedStudent?.user?.name || 'None'}`}
            </div>
          </div>

          {/* Print Tips */}
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '12px', padding: '12px 14px', fontSize: '12px', color: '#92400e' }}>
            <strong>💡 Print Tips:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '16px', lineHeight: 1.8 }}>
              <li>Use <strong>Ctrl+P</strong> or the Print button</li>
              <li>Set margins to <strong>Minimum</strong></li>
              <li>Enable <strong>Background Graphics</strong> for shading</li>
              <li>Save as <strong>PDF</strong> to share digitally</li>
            </ul>
          </div>
        </div>

        {/* ── RIGHT: Print Preview ── */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <p style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>
              Print Preview — <span style={{ color: docCfg.color }}>{docCfg.label}</span>
            </p>
            <button className="btn btn-primary" onClick={handlePrint} style={{ padding: '7px 16px', fontSize: '12.5px' }}>
              <Printer size={14} /> Print
            </button>
          </div>

          {/* Preview Container */}
          <div style={{ background: '#e2e8f0', padding: '20px', borderRadius: '16px', minHeight: '400px' }}>
            <div id="print-area" ref={printRef} style={{
              background: 'white', borderRadius: '8px', boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
              minHeight: '600px', overflow: 'hidden',
            }}>
              {loading ? (
                <div className="empty-state" style={{ minHeight: '400px' }}>
                  <div className="skeleton" style={{ width: '80%', height: '16px', marginBottom: '10px' }} />
                  <div className="skeleton" style={{ width: '60%', height: '12px' }} />
                </div>
              ) : !selectedStudent && docType !== 'class-sheet' ? (
                <div className="empty-state" style={{ minHeight: '400px' }}>
                  <FileText size={40} style={{ opacity: 0.2 }} />
                  <h3>No student selected</h3>
                  <p>Choose a class and student from the left panel</p>
                </div>
              ) : docType === 'marksheet' ? (
                <Marksheet student={selectedStudent} results={studentResults} term={filterTerm} />
              ) : docType === 'fee-receipt' ? (
                <FeeReceipt student={selectedStudent} fees={studentFees} receiptNo={receiptNo} />
              ) : docType === 'due-notice' ? (
                <DueNotice student={selectedStudent} fees={studentFees} />
              ) : docType === 'class-sheet' ? (
                <ClassResultSheet students={classStudents} results={allResults} cls={filterClass} section={filterSection.replace('Section ', '')} term={filterTerm} />
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
