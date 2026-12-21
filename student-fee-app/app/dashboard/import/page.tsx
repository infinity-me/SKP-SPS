'use client';
import { useState, useRef, useCallback } from 'react';
import { importService } from '@/lib/api';
import {
  Upload, Download, CheckCircle2, XCircle, AlertTriangle,
  FileText, Users, RefreshCw, Database, ShieldCheck
} from 'lucide-react';

const STEPS = [
  { n: 1, title: 'Prepare CSV', desc: 'Export from VIDYAOne or download template' },
  { n: 2, title: 'Dry-Run Check', desc: 'Server validates rows with zero writes' },
  { n: 3, title: 'Import Result', desc: 'Summary of created, skipped & rejected' },
];

export default function ImportPage() {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<any>(null);
  const [finalResult, setFinalResult] = useState<any>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFileSelect(f);
  }

  async function handleFileSelect(f: File) {
    if (!f.name.toLowerCase().endsWith('.csv')) {
      setError('Please upload a .csv file.');
      return;
    }
    setFile(f);
    setError('');
    setFinalResult(null);
    setConfirmed(false);
    setDryRunResult(null);
    setBusy(true);
    try {
      // Use the EXACT SAME backend parser for dry-run preview (zero DB writes!)
      const res = await importService.dryRun(f);
      setDryRunResult(res.data);
      setStep(2);
    } catch (err: any) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || 'Dry-run failed.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    setError('');
    try {
      const res = await importService.downloadTemplate();
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'student_import_template.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to download template.');
    }
  }

  async function handleCommit() {
    if (!file || !confirmed) return;
    setBusy(true);
    setError('');
    try {
      const res = await importService.commit(file);
      setFinalResult(res.data);
      setStep(3);
    } catch (err: any) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStep(1);
    setFile(null);
    setDryRunResult(null);
    setFinalResult(null);
    setConfirmed(false);
    setError('');
  }

  const onDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); setDragging(true); }, []);
  const onDragLeave = useCallback(() => setDragging(false), []);

  const previewRows: any[] = dryRunResult?.preview || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Data Import</h1>
          <p className="section-subtitle">Validated dry-run & CSV import from VIDYAOne or template</p>
        </div>
      </div>

      {/* Steps */}
      <div style={{ display: 'flex', alignItems: 'center', background: 'white', borderRadius: '16px', padding: '20px 28px', border: '1.5px solid #f1f5f9' }}>
        {STEPS.map((s, i) => (
          <div key={s.n} style={{ display: 'contents' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: 36, height: 36, borderRadius: '50%', flexShrink: 0,
                background: step > s.n ? '#10b981' : step === s.n ? '#183451' : '#f1f5f9',
                color: step >= s.n ? 'white' : '#94a3b8',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '14px', fontWeight: 800,
              }}>
                {step > s.n ? <CheckCircle2 size={18} /> : s.n}
              </div>
              <div>
                <p style={{ fontSize: '13px', fontWeight: 700, color: step === s.n ? '#183451' : step > s.n ? '#10b981' : '#94a3b8', margin: 0 }}>{s.title}</p>
                <p style={{ fontSize: '11px', color: '#94a3b8', margin: 0 }}>{s.desc}</p>
              </div>
            </div>
            {i < STEPS.length - 1 && (
              <div style={{ flex: 1, height: '2px', background: step > s.n ? '#10b981' : '#f1f5f9', margin: '0 16px' }} />
            )}
          </div>
        ))}
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: '12px', padding: '14px 16px', color: '#991b1b', fontSize: '13px', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <XCircle size={16} /> {error}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '20px', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="card">
            <div className="card-header">
              <Database size={16} color="#183451" />
              <h3 className="card-title">VIDYAOne Export Instructions</h3>
            </div>
            <div className="card-body" style={{ fontSize: '13px', lineHeight: 1.8, color: '#374151' }}>
              <ol style={{ margin: 0, paddingLeft: '18px' }}>
                <li>Run <code>export-vidyaone-students.ps1</code> on the VIDYAOne PC (or export from VIDYAOne &gt; Reports &gt; Student List).</li>
                <li>Save as UTF-8 <code>.csv</code>.</li>
                <li>Upload here to run a <strong>zero-write dry run</strong> first.</li>
                <li>Review created, matched, and rejected rows before committing.</li>
              </ol>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <FileText size={16} color="#10b981" />
              <h3 className="card-title">CSV Template</h3>
            </div>
            <div className="card-body" style={{ fontSize: '13px', lineHeight: 1.7, color: '#374151' }}>
              <p style={{ margin: '0 0 10px' }}>Required columns: <strong>AdmissionNo</strong>, <strong>StudentName</strong>, <strong>ClassName</strong>, <strong>Section</strong> (A–E).</p>
              <button className="btn btn-outline w-full justify-center" onClick={downloadTemplate} style={{ gap: '8px' }}>
                <Download size={14} /> Download CSV Template
              </button>
            </div>
          </div>

          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px 14px', fontSize: '12.5px', color: '#334155' }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><ShieldCheck size={14} /> Safety Guarantees</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '16px', lineHeight: 1.8 }}>
              <li>Unknown classes, sections, or invalid dates are <strong>rejected</strong> (never defaulted silently).</li>
              <li>Duplicate admission numbers are counted as matched/skipped.</li>
              <li>Accounts receive random non-derivable passwords until verified activation.</li>
              <li>Optional Aadhaar, caste category, and religion columns are excluded by default.</li>
            </ul>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {step !== 3 && (
            <div
              onDrop={handleDrop} onDragOver={onDragOver} onDragLeave={onDragLeave}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2.5px dashed ${dragging ? '#d4af37' : file ? '#10b981' : '#cbd5e1'}`,
                borderRadius: '20px', padding: '40px 28px', textAlign: 'center',
                cursor: 'pointer', background: dragging ? '#fffbeb' : file ? '#f0fdf4' : '#fafcff',
              }}
            >
              <input ref={fileInputRef} type="file" accept=".csv" style={{ display: 'none' }}
                onChange={e => e.target.files?.[0] && handleFileSelect(e.target.files[0])} />
              <div style={{ width: 56, height: 56, borderRadius: '14px', background: file ? '#dcfce7' : '#f1f5f9', margin: '0 auto 14px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {busy ? <RefreshCw size={24} color="#183451" style={{ animation: 'spin 1s linear infinite' }} /> : <Upload size={24} color={file ? '#10b981' : '#64748b'} />}
              </div>
              {file ? (
                <>
                  <p style={{ fontSize: '15px', fontWeight: 700, color: '#10b981', margin: '0 0 4px' }}>{file.name}</p>
                  <p style={{ fontSize: '12.5px', color: '#64748b', margin: 0 }}>{(file.size / 1024).toFixed(1)} KB — Click to choose another CSV</p>
                </>
              ) : (
                <>
                  <p style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', margin: '0 0 4px' }}>Drop CSV file here to run dry-run check</p>
                  <p style={{ fontSize: '12.5px', color: '#64748b', margin: 0 }}>or click to browse · Max 10 MB · Zero writes during check</p>
                </>
              )}
            </div>
          )}

          {dryRunResult && step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                {[
                  { label: 'Total Rows', value: dryRunResult.total, bg: '#f8fafc', color: '#183451' },
                  { label: 'Ready to Create', value: dryRunResult.wouldCreate, bg: '#ecfdf5', color: '#15803d' },
                  { label: 'Matched / Skip', value: dryRunResult.skipped, bg: '#fffbeb', color: '#b45309' },
                  { label: 'Rejected', value: dryRunResult.rejected, bg: '#fef2f2', color: '#b91c1c' },
                ].map(m => (
                  <div key={m.label} style={{ background: m.bg, borderRadius: '12px', padding: '14px', textAlign: 'center', border: `1px solid ${m.color}30` }}>
                    <p style={{ fontSize: '22px', fontWeight: 800, color: m.color, margin: 0 }}>{m.value}</p>
                    <p style={{ fontSize: '11px', color: m.color, margin: '2px 0 0', fontWeight: 600 }}>{m.label}</p>
                  </div>
                ))}
              </div>

              {previewRows.length > 0 && (
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Parsed Preview (first {previewRows.length} valid rows)</h3>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ fontSize: '12px' }}>
                      <thead>
                        <tr><th>Admission No</th><th>Name</th><th>Class</th><th>Section</th><th>DOB</th><th>Phone</th></tr>
                      </thead>
                      <tbody>
                        {previewRows.map((r, i) => (
                          <tr key={i}>
                            <td>{r.admissionNo}</td>
                            <td>{r.name}</td>
                            <td>{r.className}</td>
                            <td>{r.section}</td>
                            <td>{r.dob || '—'}</td>
                            <td>{r.phone || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {dryRunResult.errors?.length > 0 && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', padding: '14px 16px' }}>
                  <p style={{ fontSize: '13px', fontWeight: 700, color: '#b91c1c', margin: '0 0 6px' }}>
                    <AlertTriangle size={14} style={{ display: 'inline', marginRight: '5px' }} />
                    {dryRunResult.rejected} row(s) rejected:
                  </p>
                  <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: '#991b1b', lineHeight: 1.7 }}>
                    {dryRunResult.errors.map((e: string, i: number) => <li key={i}>{e}</li>)}
                  </ul>
                </div>
              )}

              {dryRunResult.wouldCreate > 0 && (
                <>
                  <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', color: '#334155', background: '#fffbeb', border: '1px solid #fde68a', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} style={{ marginTop: '3px' }} />
                    <span>I have reviewed the dry-run summary above and confirm importing <strong>{dryRunResult.wouldCreate}</strong> new student record(s). Rejected rows will not be written.</span>
                  </label>
                  <button className="btn btn-primary" onClick={handleCommit} disabled={busy || !confirmed} style={{ padding: '13px', justifyContent: 'center', gap: '8px' }}>
                    {busy ? <><RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> Importing...</> : <><Users size={16} /> Commit Valid Records</>}
                  </button>
                </>
              )}
            </div>
          )}

          {finalResult && step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ background: '#183451', borderRadius: '16px', padding: '24px', textAlign: 'center', color: 'white' }}>
                <CheckCircle2 size={44} color="#d4af37" style={{ marginBottom: '8px' }} />
                <h3 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 6px' }}>Import Finished</h3>
                <p style={{ color: 'rgba(255,255,255,0.8)', margin: 0 }}>{finalResult.message}</p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                <div style={{ background: '#ecfdf5', borderRadius: '12px', padding: '16px', textAlign: 'center' }}>
                  <p style={{ fontSize: '28px', fontWeight: 800, color: '#15803d', margin: 0 }}>{finalResult.imported}</p>
                  <p style={{ fontSize: '12px', color: '#166534', margin: '4px 0 0' }}>Created</p>
                </div>
                <div style={{ background: '#fffbeb', borderRadius: '12px', padding: '16px', textAlign: 'center' }}>
                  <p style={{ fontSize: '28px', fontWeight: 800, color: '#b45309', margin: 0 }}>{finalResult.skipped}</p>
                  <p style={{ fontSize: '12px', color: '#92400e', margin: '4px 0 0' }}>Matched / Skipped</p>
                </div>
                <div style={{ background: '#fef2f2', borderRadius: '12px', padding: '16px', textAlign: 'center' }}>
                  <p style={{ fontSize: '28px', fontWeight: 800, color: '#b91c1c', margin: 0 }}>{finalResult.rejected}</p>
                  <p style={{ fontSize: '12px', color: '#991b1b', margin: '4px 0 0' }}>Rejected</p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <a href="/dashboard/students" className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }}><Users size={15} /> View Students</a>
                <button className="btn btn-outline" style={{ flex: 1, justifyContent: 'center' }} onClick={reset}>Import Another CSV</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
