'use client';
import { useState, useEffect, useRef } from 'react';
import { resultService, studentService } from '@/lib/api';
import { grade, CLASSES, TERMS, SUBJECTS } from '@/lib/utils';
import { Plus, Trash2, BookOpen, Save, RefreshCw, ChevronDown, CheckCircle2 } from 'lucide-react';

// A blank new row — aligned with backend Result model (marks, total, term)
const newRow = () => ({
  _id: `new_${Date.now()}_${Math.random()}`,
  isNew: true,
  studentId: '',
  subject: SUBJECTS[0],
  term: TERMS[0],
  marks: '',
  total: '100',
});

export default function ExamsPage() {
  const [results, setResults] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterClass, setFilterClass] = useState('All');
  const [filterTerm, setFilterTerm] = useState('All');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<any[]>([]);          // displayed + new rows
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const [rRes, sRes] = await Promise.all([
      resultService.getAll().catch(() => ({ data: { data: [] } })),
      studentService.getAll().catch(() => ({ data: { data: [] } })),
    ]);
    setResults(rRes.data.data || []);
    setStudents(sRes.data.data || []);
    setLoading(false);
  }

  // Sync display rows whenever results/filters change
  useEffect(() => {
    const filtered = results.filter(r => {
      const name = r.student?.user?.name || '';
      const cls = r.student?.class || '';
      const matchSearch = !search || name.toLowerCase().includes(search.toLowerCase()) || r.subject?.toLowerCase().includes(search.toLowerCase());
      const matchClass = filterClass === 'All' || cls === filterClass;
      const matchTerm = filterTerm === 'All' || r.term === filterTerm;
      return matchSearch && matchClass && matchTerm;
    });
    setRows(filtered.map(r => ({ ...r, isNew: false, _id: r.id })));
  }, [results, filterClass, filterTerm, search]);

  function showToast(msg: string, type: 'success' | 'error' = 'success') {
    setToast({ msg, type }); setTimeout(() => setToast(null), 3000);
  }

  function addRow() {
    setRows(rs => [...rs, newRow()]);
  }

  function updateRow(idx: number, field: string, value: string) {
    setRows(rs => rs.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  }

  async function saveRow(idx: number) {
    const row = rows[idx];
    if (!row.studentId || row.marks === '' || row.marks === undefined || row.marks === null) {
      showToast('Student and marks are required', 'error');
      return;
    }
    const key = row._id;
    setSaving(s => ({ ...s, [key]: true }));
    try {
      const data = {
        studentId: parseInt(row.studentId, 10),
        subject: row.subject,
        term: row.term,
        marks: parseInt(row.marks, 10),
        total: parseInt(row.total || '100', 10),
      };
      if (row.isNew) {
        await resultService.create(data);
        showToast('Result saved!');
      } else {
        await resultService.update(row.id, data);
        showToast('Result updated!');
      }
      setSaved(s => ({ ...s, [key]: true }));
      setTimeout(() => setSaved(s => { const n = { ...s }; delete n[key]; return n; }), 2000);
      load();
    } catch (err: any) { showToast(err?.response?.data?.message || err?.response?.data?.error || 'Error saving', 'error'); }
    finally { setSaving(s => ({ ...s, [key]: false })); }
  }

  async function deleteRow(row: any, idx: number) {
    if (row.isNew) { setRows(rs => rs.filter((_, i) => i !== idx)); return; }
    if (!confirm('Delete this result?')) return;
    try {
      await resultService.delete(row.id);
      showToast('Deleted');
      load();
    } catch { showToast('Error deleting', 'error'); }
  }

  const validResults = results.filter(r => typeof r.marks === 'number' && typeof r.total === 'number' && r.total > 0);
  const avgScore = validResults.length > 0
    ? Math.round(validResults.reduce((a, r) => a + (r.marks / r.total) * 100, 0) / validResults.length) : 0;
  const passCount = validResults.filter(r => (r.marks / r.total) * 100 >= 33).length;

  // Cell style for inline inputs
  const cellInput: React.CSSProperties = {
    width: '100%', border: 'none', background: 'transparent', fontSize: '13px',
    color: '#0f172a', outline: 'none', padding: '2px 0', fontFamily: 'inherit',
  };
  const cellSelect: React.CSSProperties = { ...cellInput, cursor: 'pointer' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      {/* Header */}
      <div className="section-header">
        <div>
          <h1 className="section-title">Exams & Results</h1>
          <p className="section-subtitle">Fill marks directly in the table — click Save on each row</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Refresh</button>
          <button className="btn btn-primary" onClick={addRow}><Plus size={14} /> Add Row</button>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '14px' }}>
        {[
          { label: 'Total Entries', value: results.length, bg: '#eff6ff', color: '#3b82f6' },
          { label: 'Average Score', value: `${avgScore}%`, bg: '#f0fdf4', color: '#10b981' },
          { label: 'Passed', value: passCount, bg: '#ecfdf5', color: '#22c55e' },
          { label: 'Failed', value: results.length - passCount, bg: '#fef2f2', color: '#ef4444' },
        ].map(s => (
          <div key={s.label} style={{ background: s.bg, borderRadius: '14px', padding: '16px 20px', border: `1.5px solid ${s.color}20` }}>
            <p style={{ fontSize: '11px', fontWeight: 700, color: s.color, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{s.label}</p>
            <p style={{ fontFamily: 'Outfit,sans-serif', fontSize: '26px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: '12px 20px' }}>
        <div className="filters-row">
          <input className="form-control" style={{ flex: 1, minWidth: '200px' }} placeholder="🔍  Search by student or subject..." value={search} onChange={e => setSearch(e.target.value)} />
          <select className="form-control" style={{ width: 'auto' }} value={filterClass} onChange={e => setFilterClass(e.target.value)}>
            <option value="All">All Classes</option>
            {CLASSES.map(c => <option key={c}>{c}</option>)}
          </select>
          <select className="form-control" style={{ width: 'auto' }} value={filterTerm} onChange={e => setFilterTerm(e.target.value)}>
            <option value="All">All Terms</option>
            {TERMS.map(t => <option key={t}>{t}</option>)}
          </select>
          <span style={{ fontSize: '12.5px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{rows.length} rows</span>
        </div>
      </div>

      {/* Inline Fill Table */}
      <div className="table-wrapper">
        <table className="table" style={{ tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: '180px' }} />
            <col style={{ width: '130px' }} />
            <col style={{ width: '160px' }} />
            <col style={{ width: '72px' }} />
            <col style={{ width: '72px' }} />
            <col style={{ width: '72px' }} />
            <col style={{ width: '120px' }} />
            <col style={{ width: '68px' }} />
            <col style={{ width: '52px' }} />
            <col style={{ width: '96px' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Student</th>
              <th>Subject</th>
              <th>Term / Exam</th>
              <th style={{ textAlign: 'center' }}>Marks</th>
              <th style={{ textAlign: 'center' }}>Total</th>
              <th style={{ textAlign: 'center' }}>Pass%</th>
              <th>Exam Date</th>
              <th style={{ textAlign: 'center' }}>Grade</th>
              <th style={{ textAlign: 'center' }}>Result</th>
              <th style={{ textAlign: 'center' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {/* New / existing editable rows */}
            {loading
              ? Array(6).fill(0).map((_, i) => (
                <tr key={i}>{Array(10).fill(0).map((_, j) => <td key={j}><div className="skeleton" style={{ height: 14, width: '80%' }} /></td>)}</tr>
              ))
              : rows.map((row, idx) => {
                const hasMarks = row.marks !== '' && row.marks !== null && row.marks !== undefined;
                const marks = hasMarks ? parseFloat(row.marks) : 0;
                const total = parseFloat(row.total || 100);
                const passing = total * 0.33;
                const g = grade(marks, total);
                const isPassed = hasMarks && marks >= passing;
                const key = row._id;
                const isSaving = saving[key];
                const isSaved = saved[key];

                return (
                  <tr key={key} style={{
                    background: row.isNew ? '#fefce8' : isSaved ? '#f0fdf4' : 'white',
                    transition: 'background 0.3s',
                    borderLeft: row.isNew ? '3px solid #d4af37' : isSaved ? '3px solid #10b981' : '3px solid transparent',
                  }}>
                    {/* Student */}
                    <td style={{ padding: '6px 12px' }}>
                      {row.isNew ? (
                        <select style={cellSelect} value={row.studentId}
                          onChange={e => updateRow(idx, 'studentId', e.target.value)}>
                          <option value="">— Select —</option>
                          {students.map(s => (
                            <option key={s.id} value={s.id}>{s.user?.name} ({s.class}{s.section})</option>
                          ))}
                        </select>
                      ) : (
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>
                          {row.student?.user?.name}
                          <br />
                          <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 400 }}>{row.student?.class} – {row.student?.section}</span>
                        </span>
                      )}
                    </td>

                    {/* Subject */}
                    <td style={{ padding: '6px 8px' }}>
                      <select style={cellSelect} value={row.subject}
                        onChange={e => updateRow(idx, 'subject', e.target.value)}>
                        {SUBJECTS.map(s => <option key={s}>{s}</option>)}
                      </select>
                    </td>

                    {/* Term */}
                    <td style={{ padding: '6px 8px' }}>
                      <select style={cellSelect} value={row.term}
                        onChange={e => updateRow(idx, 'term', e.target.value)}>
                        {TERMS.map(t => <option key={t}>{t}</option>)}
                      </select>
                    </td>

                    {/* Marks Obtained */}
                    <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                      <input
                        type="number" min={0} max={total}
                        style={{ ...cellInput, textAlign: 'center', fontWeight: 700, fontSize: '14px', color: hasMarks ? g.color : '#64748b', width: '54px' }}
                        value={row.marks ?? ''}
                        onChange={e => updateRow(idx, 'marks', e.target.value)}
                        placeholder="—"
                      />
                    </td>

                    {/* Total */}
                    <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                      <input
                        type="number" min={1}
                        style={{ ...cellInput, textAlign: 'center', width: '54px', color: '#64748b' }}
                        value={row.total ?? '100'}
                        onChange={e => updateRow(idx, 'total', e.target.value)}
                      />
                    </td>

                    {/* Passing (derived from 33% transition rule) */}
                    <td style={{ padding: '6px 8px', textAlign: 'center', fontSize: '12px', color: '#94a3b8' }}>
                      {Math.round(passing)}
                    </td>

                    {/* Exam Date (not stored on legacy Result table) */}
                    <td style={{ padding: '6px 8px', fontSize: '11.5px', color: '#94a3b8' }}>
                      —
                    </td>

                    {/* Grade */}
                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>
                      {hasMarks ? (
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          width: '34px', height: '24px', borderRadius: '20px',
                          fontSize: '11.5px', fontWeight: 800, background: g.bg, color: g.color,
                        }}>{g.g}</span>
                      ) : <span style={{ color: '#94a3b8' }}>—</span>}
                    </td>

                    {/* Pass/Fail */}
                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>
                      {hasMarks ? (
                        <span className={`badge ${isPassed ? 'badge-green' : 'badge-red'}`} style={{ fontSize: '10.5px' }}>
                          {isPassed ? 'Pass' : 'Fail'}
                        </span>
                      ) : <span style={{ color: '#94a3b8' }}>—</span>}
                    </td>

                    {/* Actions */}
                    <td style={{ textAlign: 'center', padding: '6px 8px' }}>
                      <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                        <button
                          title="Save row"
                          disabled={isSaving}
                          onClick={() => saveRow(idx)}
                          style={{
                            width: '28px', height: '28px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                            background: isSaved ? '#ecfdf5' : '#0d1b2a', color: isSaved ? '#10b981' : '#d4af37',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                            transition: 'all 0.2s',
                          }}>
                          {isSaving ? '…' : isSaved ? <CheckCircle2 size={13} /> : <Save size={13} />}
                        </button>
                        <button
                          title="Delete row"
                          onClick={() => deleteRow(row, idx)}
                          style={{
                            width: '28px', height: '28px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                            background: '#fef2f2', color: '#ef4444',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                          }}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

            {/* Add Row button as last row */}
            {!loading && (
              <tr>
                <td colSpan={10} style={{ padding: '8px 16px', borderTop: '2px dashed #f1f5f9' }}>
                  <button onClick={addRow} style={{
                    display: 'flex', alignItems: 'center', gap: '8px', color: '#d4af37', fontWeight: 600,
                    fontSize: '13px', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0',
                  }}>
                    <Plus size={15} /> Add another row
                  </button>
                </td>
              </tr>
            )}

            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={10}>
                  <div className="empty-state">
                    <BookOpen size={36} />
                    <h3>No results yet</h3>
                    <p>Click "Add Row" to start entering marks</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <style>{`
        .table td input:focus, .table td select:focus { background: rgba(212,175,55,0.06) !important; border-radius: 4px; }
        .table tr:hover td { background: rgba(248,250,252,0.8); }
        .table tbody tr { transition: background 0.15s; }
      `}</style>
    </div>
  );
}
