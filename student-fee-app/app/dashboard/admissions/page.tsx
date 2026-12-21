'use client';
import { useState, useEffect } from 'react';
import { admissionService } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { ClipboardList, CheckCircle2, XCircle, Clock, Search, X, Eye, Trash2, Filter } from 'lucide-react';

const STATUS_OPTIONS = ['Pending', 'Under Review', 'Approved', 'Rejected', 'Waitlisted'];

export default function AdmissionsPage() {
  const [admissions, setAdmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [detail, setDetail] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{msg:string;type:'success'|'error'}|null>(null);
  const [noteModal, setNoteModal] = useState<any>(null);
  const [notes, setNotes] = useState('');

  useEffect(() => { load(); }, [filterStatus]);

  async function load() {
    setLoading(true);
    try {
      const res = await admissionService.getAll(filterStatus);
      setAdmissions(res.data.data || []);
    } catch { }
    finally { setLoading(false); }
  }

  function showToast(msg: string, type: 'success'|'error' = 'success') {
    setToast({msg,type}); setTimeout(() => setToast(null), 3500);
  }

  async function updateStatus(id: number, status: string, adminNotes?: string) {
    setSaving(true);
    try {
      await admissionService.updateStatus(id, { status, adminNotes });
      load(); showToast(`Status updated to ${status}`);
      if (detail?.id === id) setDetail((d: any) => ({ ...d, status }));
      setNoteModal(null);
    } catch { showToast('Error updating status', 'error'); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: number) {
    if (!confirm('Remove this admission record?')) return;
    try { await admissionService.remove(id); load(); showToast('Removed'); setDetail(null); }
    catch { showToast('Error removing record', 'error'); }
  }

  const filtered = admissions.filter(a => {
    const name = `${a.firstName} ${a.lastName}`.toLowerCase();
    const match = name.includes(search.toLowerCase()) || (a.email||'').toLowerCase().includes(search.toLowerCase());
    return match;
  });

  const statusCounts = {
    total: admissions.length,
    pending: admissions.filter(a => !a.status || a.status === 'Pending' || a.status === 'pending').length,
    approved: admissions.filter(a => a.status === 'Approved').length,
    rejected: admissions.filter(a => a.status === 'Rejected').length,
  };

  const statusColor = (s: string) => {
    if (!s || s === 'Pending') return { badge: 'badge-yellow', icon: <Clock size={11}/> };
    if (s === 'Approved') return { badge: 'badge-green', icon: <CheckCircle2 size={11}/> };
    if (s === 'Rejected') return { badge: 'badge-red', icon: <XCircle size={11}/> };
    if (s === 'Under Review') return { badge: 'badge-blue', icon: <Eye size={11}/> };
    return { badge: 'badge-gray', icon: null };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      <div className="section-header">
        <div>
          <h1 className="section-title">Admissions</h1>
          <p className="section-subtitle">Review and manage student admission applications</p>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
        {[
          { label: 'Total Applications', value: statusCounts.total, color: '#3b82f6', bg: '#eff6ff' },
          { label: 'Pending Review', value: statusCounts.pending, color: '#f59e0b', bg: '#fffbeb' },
          { label: 'Approved', value: statusCounts.approved, color: '#10b981', bg: '#ecfdf5' },
          { label: 'Rejected', value: statusCounts.rejected, color: '#ef4444', bg: '#fef2f2' },
        ].map(s => (
          <div key={s.label} style={{ background: s.bg, borderRadius: '14px', padding: '18px 20px', border: `1.5px solid ${s.color}20`, cursor: 'pointer', transition: 'all 0.15s' }}
            onMouseOver={e => (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'}
            onMouseOut={e => (e.currentTarget as HTMLElement).style.transform = 'none'}>
            <p style={{ fontSize: '11.5px', fontWeight: 700, color: s.color, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{s.label}</p>
            <p style={{ fontFamily: 'Outfit,sans-serif', fontSize: '28px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: '14px 20px' }}>
        <div className="filters-row">
          <div className="search-bar" style={{ flex: 1, minWidth: '200px' }}>
            <Search size={15} className="search-icon" />
            <input placeholder="Search by name or email..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {['all', 'Pending', 'Under Review', 'Approved', 'Rejected'].map(s => (
              <button key={s} className={`chip ${filterStatus === s ? 'active' : ''}`} onClick={() => setFilterStatus(s)}>
                {s === 'all' ? 'All' : s}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>Applicant</th>
              <th>Class Applied</th>
              <th>Contact</th>
              <th>Applied On</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? Array(8).fill(0).map((_,i) => (
              <tr key={i}>{Array(6).fill(0).map((_,j) => <td key={j}><div className="skeleton" style={{height:12,width:'80px'}} /></td>)}</tr>
            )) : filtered.map(a => {
              const sc = statusColor(a.status);
              return (
                <tr key={a.id}>
                  <td>
                    <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                      <div style={{ width:36, height:36, borderRadius:'50%', background:'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'13px', fontWeight:700, color:'#d4af37', flexShrink:0 }}>
                        {(a.firstName||'?')[0]}
                      </div>
                      <div>
                        <strong>{a.firstName} {a.lastName}</strong><br/>
                        <span style={{ fontSize:'11.5px', color:'#94a3b8' }}>{a.email || '—'}</span>
                      </div>
                    </div>
                  </td>
                  <td>{a.classApplied ? `Class ${a.classApplied}` : '—'}</td>
                  <td>{a.phone || a.parentPhone || '—'}</td>
                  <td>{a.createdAt ? formatDate(a.createdAt) : '—'}</td>
                  <td>
                    <span className={`badge ${sc.badge}`}>{sc.icon} {a.status || 'Pending'}</span>
                  </td>
                  <td>
                    <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setDetail(a)} title="View Details"><Eye size={13}/></button>
                      {a.status !== 'Approved' && <button className="btn btn-sm" style={{ background:'#ecfdf5', color:'#10b981', padding:'5px 10px' }} onClick={() => updateStatus(a.id, 'Approved')} disabled={saving}>✓ Approve</button>}
                      {a.status !== 'Rejected' && <button className="btn btn-sm" style={{ background:'#fef2f2', color:'#ef4444', padding:'5px 10px' }} onClick={() => { setNoteModal(a); setNotes(a.adminNotes||''); }} disabled={saving}>✗ Reject</button>}
                      <button className="btn btn-danger btn-icon btn-sm" onClick={() => handleDelete(a.id)}><Trash2 size={13}/></button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && filtered.length === 0 && (
              <tr><td colSpan={6}><div className="empty-state"><ClipboardList size={36}/><h3>No admissions found</h3></div></td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Detail Modal */}
      {detail && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setDetail(null)}>
          <div className="modal">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Admission Details</h3>
                <p className="modal-subtitle">Application from {detail.firstName} {detail.lastName}</p>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setDetail(null)}><X size={20}/></button>
            </div>
            <div className="modal-body">
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
                {[
                  ['Full Name', `${detail.firstName} ${detail.lastName}`],
                  ['Email', detail.email || '—'],
                  ['Phone', detail.phone || detail.parentPhone || '—'],
                  ['Class Applied', detail.classApplied ? `Class ${detail.classApplied}` : '—'],
                  ['Date of Birth', detail.dob ? formatDate(detail.dob) : '—'],
                  ['Gender', detail.gender || '—'],
                  ['Address', detail.address || '—'],
                  ['Message', detail.message || detail.notes || '—'],
                ].map(([label, val]) => (
                  <div key={label as string} style={label === 'Message' || label === 'Address' ? { gridColumn:'1/-1' } : {}}>
                    <p style={{ fontSize:'11px', fontWeight:700, color:'#94a3b8', textTransform:'uppercase', letterSpacing:'0.5px', marginBottom:'4px' }}>{label}</p>
                    <p style={{ fontSize:'13.5px', color:'#0f172a', fontWeight:500 }}>{val}</p>
                  </div>
                ))}
              </div>
              <div className="divider" />
              <div>
                <p style={{ fontSize:'12px', fontWeight:700, color:'#94a3b8', textTransform:'uppercase', marginBottom:'8px' }}>Update Status</p>
                <div style={{ display:'flex', gap:'8px', flexWrap:'wrap' }}>
                  {STATUS_OPTIONS.map(s => (
                    <button key={s} className="btn btn-outline btn-sm" style={{ ...(detail.status === s ? { background:'#0d1b2a', color:'white', borderColor:'#0d1b2a' } : {}) }} onClick={() => updateStatus(detail.id, s)} disabled={saving}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              {detail.adminNotes && (
                <div style={{ marginTop:'16px', background:'#fffbeb', borderRadius:'10px', padding:'12px 14px', fontSize:'13px', color:'#92400e' }}>
                  <strong>Admin Notes:</strong> {detail.adminNotes}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reject Note Modal */}
      {noteModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setNoteModal(null)}>
          <div className="modal modal-sm">
            <div className="modal-header">
              <h3 className="modal-title">Reject Application</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setNoteModal(null)}><X size={20}/></button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Reason / Notes (optional)</label>
                <textarea className="form-control" rows={4} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Class quota full, documents incomplete..." />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setNoteModal(null)}>Cancel</button>
              <button className="btn btn-danger" disabled={saving} onClick={() => updateStatus(noteModal.id, 'Rejected', notes)}>
                {saving ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
