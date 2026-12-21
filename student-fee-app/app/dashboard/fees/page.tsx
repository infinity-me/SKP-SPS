'use client';
import { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { feeService, feeStructureService, studentService } from '@/lib/api';
import { formatCurrency, formatDate, MONTHS, FEE_TYPES, CLASSES } from '@/lib/utils';
import {
  Plus, Search, Trash2, X, CheckCircle2, Clock,
  CreditCard, BadgeIndianRupee, RotateCcw, Loader2, Save, RefreshCw
} from 'lucide-react';

/* ─── inline-cell style ─── */
const ci: React.CSSProperties = {
  width: '100%', border: 'none', background: 'transparent',
  fontSize: '13px', color: '#0f172a', outline: 'none',
  padding: '2px 0', fontFamily: 'inherit',
};

const newFeeRow = (students: any[]) => ({
  _key: `new_${Date.now()}`,
  isNew: true,
  studentId: '',
  type: FEE_TYPES[0],
  amount: '',
  status: 'pending',
  dueDate: new Date().toISOString().split('T')[0],
});

const newStructRow = () => ({
  _key: `new_${Date.now()}`,
  isNew: true,
  className: CLASSES[0],
  feeType: FEE_TYPES[0],
  amount: '',
  description: '',
});

export default function FeesPage() {
  return (
    <Suspense fallback={<div style={{ padding: '24px', color: '#64748b' }}>Loading fees…</div>}>
      <FeesPageInner />
    </Suspense>
  );
}

function FeesPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [tab, setTab] = useState<'collect' | 'records' | 'structure'>('collect');
  const [fees, setFees] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [structures, setStructures] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [isGenerate, setIsGenerate] = useState(false);
  const [genMonth, setGenMonth] = useState('April');
  const [genYear, setGenYear] = useState(new Date().getFullYear());
  const [generating, setGenerating] = useState(false);

  // Fee records rows (inline)
  const [feeRows, setFeeRows] = useState<any[]>([]);
  const [feeSaving, setFeeSaving] = useState<Record<string, boolean>>({});

  // Fee structure rows (inline)
  const [structRows, setStructRows] = useState<any[]>([]);
  const [structSaving, setStructSaving] = useState<Record<string, boolean>>({});

  useEffect(() => { loadAll(); }, []);

  // Sync tab from URL query param
  useEffect(() => {
    const t = searchParams.get('tab') as 'collect' | 'records' | 'structure' | null;
    if (t && ['collect', 'records', 'structure'].includes(t)) setTab(t);
  }, [searchParams]);

  async function loadAll() {
    setLoading(true);
    const [fRes, sRes, stRes] = await Promise.all([
      feeService.getAll().catch(() => ({ data: { data: [] } })),
      studentService.getAll().catch(() => ({ data: { data: [] } })),
      feeStructureService.getAll().catch(() => ({ data: { data: [] } })),
    ]);
    setFees(fRes.data.data || []);
    setStudents(sRes.data.data || []);
    setStructures(stRes.data.data || []);
    setLoading(false);
  }

  // Sync rows from source data
  useEffect(() => {
    const filtered = fees.filter(f => {
      const name = (f.student?.user?.name || '').toLowerCase();
      const adm = (f.student?.admissionNo || '').toLowerCase();
      const matchSearch = !search || name.includes(search.toLowerCase()) || adm.includes(search.toLowerCase()) || (f.type||'').toLowerCase().includes(search.toLowerCase());
      const matchStatus = filterStatus === 'all' || f.status === filterStatus;
      return matchSearch && matchStatus;
    });
    setFeeRows(filtered.map(f => ({ ...f, _key: f.id, isNew: false })));
  }, [fees, search, filterStatus]);

  useEffect(() => {
    setStructRows(structures.map(s => ({ ...s, _key: s.id, isNew: false })));
  }, [structures]);

  function showToast(msg: string, type: 'success' | 'error' = 'success') {
    setToast({ msg, type }); setTimeout(() => setToast(null), 3500);
  }

  /* ─── Fee Records inline save ─── */
  function updateFeeRow(idx: number, field: string, value: string) {
    setFeeRows(rs => rs.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  }

  async function saveFeeRow(idx: number) {
    const row = feeRows[idx];
    if (!row.studentId || !row.amount) { showToast('Student and amount are required', 'error'); return; }
    const key = row._key;
    setFeeSaving(s => ({ ...s, [key]: true }));
    try {
      const data = {
        studentId: parseInt(row.studentId),
        type: row.type,
        amount: parseFloat(row.amount),
        status: row.status,
        dueDate: new Date(row.dueDate),
      };
      row.isNew ? await feeService.create(data) : await feeService.update(row.id, data);
      showToast(row.isNew ? 'Fee created!' : 'Fee updated!');
      loadAll();
    } catch { showToast('Error saving fee', 'error'); }
    finally { setFeeSaving(s => ({ ...s, [key]: false })); }
  }

  async function deleteFeeRow(row: any, idx: number) {
    if (row.isNew) { setFeeRows(rs => rs.filter((_, i) => i !== idx)); return; }
    if (!confirm('Delete this fee record?')) return;
    try { await feeService.delete(row.id); loadAll(); showToast('Deleted'); }
    catch { showToast('Error deleting', 'error'); }
  }

  async function markPaidInline(row: any) {
    try {
      await feeService.update(row.id, { ...row, status: 'paid', studentId: row.studentId });
      loadAll(); showToast('Marked as paid ✓');
    } catch { showToast('Error', 'error'); }
  }

  /* ─── Fee Structure inline save ─── */
  function updateStructRow(idx: number, field: string, value: string) {
    setStructRows(rs => rs.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  }

  async function saveStructRow(idx: number) {
    const row = structRows[idx];
    if (!row.amount) { showToast('Amount is required', 'error'); return; }
    const key = row._key;
    setStructSaving(s => ({ ...s, [key]: true }));
    try {
      const data = { className: row.className, feeType: row.feeType, amount: parseFloat(row.amount), description: row.description || '' };
      row.isNew ? await feeStructureService.create(data) : await feeStructureService.update(row.id, data);
      showToast(row.isNew ? 'Rule added!' : 'Rule updated!');
      loadAll();
    } catch { showToast('Error saving', 'error'); }
    finally { setStructSaving(s => ({ ...s, [key]: false })); }
  }

  async function deleteStructRow(row: any, idx: number) {
    if (row.isNew) { setStructRows(rs => rs.filter((_, i) => i !== idx)); return; }
    if (!confirm('Remove this fee rule?')) return;
    try { await feeStructureService.delete(row.id); loadAll(); showToast('Rule removed'); }
    catch { showToast('Error', 'error'); }
  }

  /* ─── Auto generate ─── */
  async function handleGenerate() {
    if (!confirm(`Generate ${genMonth} ${genYear} fees for ALL students?`)) return;
    setGenerating(true);
    try { const res = await feeService.generate(genMonth, genYear); showToast(res.data.message || 'Fees generated!'); loadAll(); }
    catch { showToast('Error generating fees', 'error'); }
    finally { setGenerating(false); }
  }

  const totalCollected = fees.filter(f => f.status === 'paid').reduce((a, f) => a + f.amount, 0);
  const totalDue = fees.filter(f => f.status === 'pending').reduce((a, f) => a + f.amount, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      {/* Header */}
      <div className="section-header">
        <div>
          <h1 className="section-title">Fee Management</h1>
          <p className="section-subtitle">Edit records inline — click 💾 on each row to save</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button className="btn btn-outline" onClick={() => setIsGenerate(true)}><RotateCcw size={14} /> Auto-Generate</button>
          <button className="btn btn-outline" onClick={loadAll}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
        <div className="stat-card primary">
          <div className="stat-icon" style={{ background: 'rgba(255,255,255,0.15)' }}><BadgeIndianRupee size={20} color="#d4af37" /></div>
          <p className="stat-label">Total Collected</p>
          <p className="stat-value">{formatCurrency(totalCollected)}</p>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fef2f2' }}><CreditCard size={20} color="#ef4444" /></div>
          <p className="stat-label">Outstanding Dues</p>
          <p className="stat-value">{formatCurrency(totalDue)}</p>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#ecfdf5' }}><CheckCircle2 size={20} color="#10b981" /></div>
          <p className="stat-label">Paid Invoices</p>
          <p className="stat-value">{fees.filter(f => f.status === 'paid').length}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="card">
        <div style={{ padding: '0 24px', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: 0 }}>
          {([['collect', 'Collect by Student'], ['records', 'All Transactions'], ['structure', 'Fee Structure']] as const).map(([key, label]) => (
            <button key={key} onClick={() => { setTab(key); router.push(`/dashboard/fees?tab=${key}`, { scroll: false }); }} style={{
              padding: '14px 20px', border: 'none', background: 'none', fontSize: '13.5px', fontWeight: 600,
              color: tab === key ? '#0d1b2a' : '#94a3b8',
              borderBottom: `2px solid ${tab === key ? '#d4af37' : 'transparent'}`,
              cursor: 'pointer', whiteSpace: 'nowrap',
            }}>{label}</button>
          ))}
        </div>

        {/* ── COLLECT TAB ── */}
        {tab === 'collect' && (
          <div style={{ padding: '24px' }}>
            <CollectFeePanel students={students} onRefresh={loadAll} showToast={showToast} />
          </div>
        )}

        {/* ── RECORDS TAB — inline fill table ── */}
        {tab === 'records' && (
          <>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid #f8fafc', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="form-control" style={{ flex: 1, minWidth: '200px' }}
                placeholder="🔍  Search by name, ID or fee type..." value={search}
                onChange={e => setSearch(e.target.value)} />
              <div style={{ display: 'flex', gap: '4px' }}>
                {['all', 'paid', 'pending'].map(s => (
                  <button key={s} className={`chip ${filterStatus === s ? 'active' : ''}`} onClick={() => setFilterStatus(s)}>
                    {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => setFeeRows(rs => [{ ...newFeeRow(students), _key: `new_${Date.now()}` }, ...rs])}>
                <Plus size={13} /> Add Row
              </button>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>{feeRows.length} rows</span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ tableLayout: 'fixed', minWidth: '820px' }}>
                <colgroup>
                  <col style={{ width: '190px' }} />
                  <col style={{ width: '150px' }} />
                  <col style={{ width: '120px' }} />
                  <col style={{ width: '100px' }} />
                  <col style={{ width: '80px' }} />
                  <col style={{ width: '110px' }} />
                  <col style={{ width: '130px' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Fee Type</th>
                    <th style={{ textAlign: 'right' }}>Amount (₹)</th>
                    <th>Due Date</th>
                    <th style={{ textAlign: 'center' }}>Status</th>
                    <th style={{ textAlign: 'center' }}>Mark Paid</th>
                    <th style={{ textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? Array(6).fill(0).map((_, i) => (
                    <tr key={i}>{Array(7).fill(0).map((_, j) => <td key={j}><div className="skeleton" style={{ height: 14, width: '80%' }} /></td>)}</tr>
                  )) : feeRows.map((row, idx) => {
                    const key = row._key;
                    const isSaving = feeSaving[key];
                    return (
                      <tr key={key} style={{ background: row.isNew ? '#fefce8' : 'white', borderLeft: row.isNew ? '3px solid #d4af37' : '3px solid transparent' }}>
                        <td style={{ padding: '6px 12px' }}>
                          {row.isNew ? (
                            <select style={ci} value={row.studentId} onChange={e => updateFeeRow(idx, 'studentId', e.target.value)}>
                              <option value="">— Select student —</option>
                              {students.map(s => <option key={s.id} value={s.id}>{s.user?.name} ({s.class}{s.section}) #{s.admissionNo}</option>)}
                            </select>
                          ) : (
                            <>
                              <strong style={{ fontSize: '13px' }}>{row.student?.user?.name || 'N/A'}</strong>
                              <br /><span style={{ fontSize: '11px', color: '#94a3b8' }}>#{row.student?.admissionNo}</span>
                            </>
                          )}
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <select style={ci} value={row.type} onChange={e => updateFeeRow(idx, 'type', e.target.value)}>
                            {FEE_TYPES.map(t => <option key={t}>{t}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                          <input type="number" min={0} style={{ ...ci, textAlign: 'right', fontWeight: 700, fontSize: '14px', color: '#0d1b2a', width: '90px' }}
                            value={row.amount} onChange={e => updateFeeRow(idx, 'amount', e.target.value)} placeholder="0" />
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <input type="date" style={{ ...ci, fontSize: '12px' }}
                            value={row.dueDate ? new Date(row.dueDate).toISOString().split('T')[0] : ''}
                            onChange={e => updateFeeRow(idx, 'dueDate', e.target.value)} />
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                          <select style={{ ...ci, textAlign: 'center', color: row.status === 'paid' ? '#10b981' : '#f59e0b', fontWeight: 700 }}
                            value={row.status} onChange={e => updateFeeRow(idx, 'status', e.target.value)}>
                            <option value="pending">Pending</option>
                            <option value="paid">Paid</option>
                          </select>
                        </td>
                        <td style={{ textAlign: 'center', padding: '6px 8px' }}>
                          {!row.isNew && row.status !== 'paid' && (
                            <button onClick={() => markPaidInline(row)} style={{
                              background: '#ecfdf5', color: '#10b981', border: 'none', borderRadius: '8px',
                              padding: '4px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                              display: 'inline-flex', alignItems: 'center', gap: '4px',
                            }}>
                              <CheckCircle2 size={12} /> Mark Paid
                            </button>
                          )}
                          {row.status === 'paid' && !row.isNew && (
                            <span className="badge badge-green" style={{ fontSize: '10.5px' }}><CheckCircle2 size={11} /> Paid</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center', padding: '6px 8px' }}>
                          <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                            <button title="Save" disabled={isSaving} onClick={() => saveFeeRow(idx)} style={{ width: 28, height: 28, borderRadius: 8, border: 'none', background: '#0d1b2a', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                              {isSaving ? '…' : <Save size={13} />}
                            </button>
                            <button title="Delete" onClick={() => deleteFeeRow(row, idx)} style={{ width: 28, height: 28, borderRadius: 8, border: 'none', background: '#fef2f2', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {/* Add row footer */}
                  <tr>
                    <td colSpan={7} style={{ padding: '8px 16px', borderTop: '2px dashed #f1f5f9' }}>
                      <button onClick={() => setFeeRows(rs => [...rs, { ...newFeeRow(students), _key: `new_${Date.now()}` }])} style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#d4af37', fontWeight: 600, fontSize: '13px', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}>
                        <Plus size={15} /> Add another row
                      </button>
                    </td>
                  </tr>
                  {!loading && feeRows.length === 0 && (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: '#94a3b8', padding: '40px', fontStyle: 'italic' }}>No fee records. Click "Add Row" to create one.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ── STRUCTURE TAB — inline fill table ── */}
        {tab === 'structure' && (
          <>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid #f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <p style={{ fontSize: '13px', color: '#64748b' }}>
                Define class-wise fee heads. Edit any cell and click 💾 to save.
              </p>
              <button className="btn btn-primary btn-sm" onClick={() => setStructRows(rs => [newStructRow(), ...rs])}>
                <Plus size={13} /> Add Rule
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ tableLayout: 'fixed', minWidth: '680px' }}>
                <colgroup>
                  <col style={{ width: '160px' }} />
                  <col style={{ width: '180px' }} />
                  <col style={{ width: '130px' }} />
                  <col style={{ width: '220px' }} />
                  <col style={{ width: '90px' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Fee Type</th>
                    <th style={{ textAlign: 'right' }}>Amount (₹)</th>
                    <th>Description</th>
                    <th style={{ textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? Array(5).fill(0).map((_, i) => (
                    <tr key={i}>{Array(5).fill(0).map((_, j) => <td key={j}><div className="skeleton" style={{ height: 14, width: '80%' }} /></td>)}</tr>
                  )) : structRows.map((row, idx) => {
                    const key = row._key;
                    const isSaving = structSaving[key];
                    return (
                      <tr key={key} style={{ background: row.isNew ? '#fefce8' : 'white', borderLeft: row.isNew ? '3px solid #d4af37' : '3px solid transparent' }}>
                        <td style={{ padding: '6px 12px' }}>
                          <select style={ci} value={row.className} onChange={e => updateStructRow(idx, 'className', e.target.value)}>
                            {CLASSES.map(c => <option key={c}>{c}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <select style={ci} value={row.feeType} onChange={e => updateStructRow(idx, 'feeType', e.target.value)}>
                            {FEE_TYPES.map(t => <option key={t}>{t}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                          <input type="number" min={0} style={{ ...ci, textAlign: 'right', fontWeight: 700, fontSize: '14px', color: '#0d1b2a', width: '110px' }}
                            value={row.amount} onChange={e => updateStructRow(idx, 'amount', e.target.value)} placeholder="e.g. 2500" />
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <input style={ci} value={row.description || ''} onChange={e => updateStructRow(idx, 'description', e.target.value)} placeholder="Optional note..." />
                        </td>
                        <td style={{ textAlign: 'center', padding: '6px 8px' }}>
                          <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                            <button title="Save" disabled={isSaving} onClick={() => saveStructRow(idx)} style={{ width: 28, height: 28, borderRadius: 8, border: 'none', background: '#0d1b2a', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                              {isSaving ? '…' : <Save size={13} />}
                            </button>
                            <button title="Delete" onClick={() => deleteStructRow(row, idx)} style={{ width: 28, height: 28, borderRadius: 8, border: 'none', background: '#fef2f2', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td colSpan={5} style={{ padding: '8px 16px', borderTop: '2px dashed #f1f5f9' }}>
                      <button onClick={() => setStructRows(rs => [...rs, newStructRow()])} style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#d4af37', fontWeight: 600, fontSize: '13px', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}>
                        <Plus size={15} /> Add another rule
                      </button>
                    </td>
                  </tr>
                  {!loading && structRows.length === 0 && (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: '40px', fontStyle: 'italic' }}>No fee structure rules defined. Click "Add Rule" above.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Auto-Generate Modal */}
      {isGenerate && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setIsGenerate(false)}>
          <div className="modal modal-sm">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Auto-Generate Monthly Fees</h3>
                <p className="modal-subtitle">Creates fee records for all students from the fee structure</p>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setIsGenerate(false)}><X size={20} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-grid-2">
                <div className="form-group">
                  <label className="form-label">Month</label>
                  <select className="form-control" value={genMonth} onChange={e => setGenMonth(e.target.value)}>
                    {MONTHS.map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Year</label>
                  <input type="number" className="form-control" value={genYear} onChange={e => setGenYear(parseInt(e.target.value))} min={2020} max={2035} />
                </div>
              </div>
              <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '12px 14px', fontSize: '12.5px', color: '#92400e' }}>
                ⚠️ This will create fee records for <strong>all {students.length} students</strong> for <strong>{genMonth} {genYear}</strong> based on their class fee structure.
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setIsGenerate(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleGenerate} disabled={generating}>
                {generating ? <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Generating...</> : 'Generate Fees'}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } } .table td input:focus,.table td select:focus{background:rgba(212,175,55,0.06)!important;border-radius:4px;}`}</style>
    </div>
  );
}

/* ─── Collect Fee Panel (unchanged logic, kept clean) ─── */
function CollectFeePanel({ students, onRefresh, showToast }: any) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [studentFees, setStudentFees] = useState<any[]>([]);
  const [paying, setPaying] = useState<number | null>(null);

  const filtered = students.filter((s: any) =>
    (s.user?.name || '').toLowerCase().includes(query.toLowerCase()) ||
    (s.admissionNo || '').toLowerCase().includes(query.toLowerCase())
  ).slice(0, 6);

  async function selectStudent(s: any) {
    setSelected(s); setQuery(s.user?.name || '');
    const res = await feeService.getForStudent(s.id).catch(() => ({ data: { data: [] } }));
    setStudentFees(res.data.data || []);
  }

  async function payFee(fee: any) {
    setPaying(fee.id);
    try {
      await feeService.update(fee.id, { ...fee, status: 'paid', studentId: fee.studentId });
      showToast('Payment recorded!');
      onRefresh();
      const res = await feeService.getForStudent(selected.id);
      setStudentFees(res.data.data || []);
    } catch { showToast('Error processing payment', 'error'); }
    finally { setPaying(null); }
  }

  const totalPaid = studentFees.filter(f => f.status === 'paid').reduce((a: number, f: any) => a + f.amount, 0);
  const totalPending = studentFees.filter(f => f.status === 'pending').reduce((a: number, f: any) => a + f.amount, 0);

  return (
    <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
      {/* Student Search */}
      <div style={{ flex: '0 0 300px', minWidth: '260px' }}>
        <div className="form-group" style={{ marginBottom: '12px' }}>
          <label className="form-label">Search Student</label>
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input className="form-control" style={{ paddingLeft: '38px' }} placeholder="Name or admission no..." value={query}
              onChange={e => { setQuery(e.target.value); setSelected(null); setStudentFees([]); }} />
          </div>
        </div>
        {query && !selected && filtered.length > 0 && (
          <div style={{ border: '1.5px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}>
            {filtered.map((s: any) => (
              <button key={s.id} type="button" onClick={() => selectStudent(s)}
                style={{ width: '100%', padding: '11px 14px', display: 'flex', alignItems: 'center', gap: '10px', background: 'white', border: 'none', borderBottom: '1px solid #f8fafc', cursor: 'pointer', textAlign: 'left' }}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, color: '#d4af37', flexShrink: 0 }}>
                  {(s.user?.name || '?')[0]}
                </div>
                <div>
                  <p style={{ fontSize: '13.5px', fontWeight: 600, color: '#0f172a' }}>{s.user?.name}</p>
                  <p style={{ fontSize: '11.5px', color: '#94a3b8' }}>{s.class} – Sec {s.section} · #{s.admissionNo}</p>
                </div>
              </button>
            ))}
          </div>
        )}
        {selected && (
          <div style={{ background: '#f0fdf4', border: '1.5px solid #86efac', borderRadius: '12px', padding: '14px', marginTop: '4px' }}>
            <p style={{ fontSize: '12px', fontWeight: 600, color: '#15803d', marginBottom: '4px' }}>✓ Selected</p>
            <p style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>{selected.user?.name}</p>
            <p style={{ fontSize: '12px', color: '#64748b' }}>{selected.class} – {selected.section} · #{selected.admissionNo}</p>
            <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
              <div style={{ flex: 1, background: '#ecfdf5', borderRadius: '8px', padding: '10px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', color: '#15803d', fontWeight: 700 }}>PAID</p>
                <p style={{ fontSize: '16px', fontWeight: 800, color: '#15803d', fontFamily: 'Outfit,sans-serif' }}>{formatCurrency(totalPaid)}</p>
              </div>
              <div style={{ flex: 1, background: '#fef2f2', borderRadius: '8px', padding: '10px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', color: '#dc2626', fontWeight: 700 }}>PENDING</p>
                <p style={{ fontSize: '16px', fontWeight: 800, color: '#dc2626', fontFamily: 'Outfit,sans-serif' }}>{formatCurrency(totalPending)}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Fee Records for selected */}
      {selected && (
        <div style={{ flex: 1, minWidth: '300px' }}>
          <h4 style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginBottom: '12px' }}>Fee Records — {selected.user?.name}</h4>
          {studentFees.length === 0 ? (
            <div className="empty-state" style={{ padding: '32px', border: '2px dashed #e2e8f0', borderRadius: '12px' }}>
              <CreditCard size={32} />
              <p>No fee records</p>
              <p style={{ fontSize: '12px' }}>Auto-generate fees or add manually in Transactions tab</p>
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Fee Type</th>
                  <th>Due Date</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th style={{ textAlign: 'center' }}>Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {studentFees.map((f: any) => (
                  <tr key={f.id} style={{ background: f.status === 'paid' ? '#f0fdf4' : 'white' }}>
                    <td><strong>{f.type}</strong></td>
                    <td style={{ fontSize: '12px', color: '#64748b' }}>{new Date(f.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td style={{ textAlign: 'right' }}><strong style={{ fontFamily: 'Outfit,sans-serif', color: '#0d1b2a' }}>{formatCurrency(f.amount)}</strong></td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`badge ${f.status === 'paid' ? 'badge-green' : 'badge-yellow'}`}>
                        {f.status === 'paid' ? <CheckCircle2 size={11} /> : <Clock size={11} />} {f.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {f.status !== 'paid' && (
                        <button className="btn btn-sm" style={{ background: '#0d1b2a', color: '#d4af37', padding: '5px 12px', fontSize: '11.5px' }}
                          onClick={() => payFee(f)} disabled={paying === f.id}>
                          {paying === f.id ? '...' : 'Mark Paid'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!selected && (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '200px', border: '2px dashed #e2e8f0', borderRadius: '16px', color: '#94a3b8', flexDirection: 'column', gap: '8px' }}>
          <Search size={32} style={{ opacity: 0.3 }} />
          <p style={{ fontWeight: 600, fontSize: '14px' }}>Search for a student above</p>
        </div>
      )}
    </div>
  );
}


