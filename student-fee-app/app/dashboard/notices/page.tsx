'use client';
import { useState, useEffect } from 'react';
import { noticeService, circularService } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Plus, Megaphone, X, Trash2, Edit2, Search, Bell, FileText } from 'lucide-react';

const BLANK = { title: '', content: '', type: 'Notice', targetAudience: 'All', priority: 'Normal' };
const TYPES = ['Notice', 'Circular', 'Holiday', 'Exam Schedule', 'Fee Reminder', 'Event', 'Other'];
const AUDIENCES = ['All', 'Students', 'Parents', 'Staff', 'Class X', 'Class XII'];
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];

export default function NoticesPage() {
  const [notices, setNotices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>(BLANK);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{msg:string;type:'success'|'error'}|null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    try { const res = await noticeService.getAll(); setNotices(res.data.data || []); }
    catch { }
    finally { setLoading(false); }
  }

  function showToast(msg:string, type:'success'|'error'='success') { setToast({msg,type}); setTimeout(() => setToast(null), 3500); }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try {
      editing ? await noticeService.update(editing.id, form) : await noticeService.create(form);
      setModal(false); setEditing(null); setForm(BLANK); load();
      showToast(editing ? 'Notice updated!' : 'Notice published!');
    } catch { showToast('Error saving notice', 'error'); }
    finally { setSaving(false); }
  }

  async function handleDelete(id:number) {
    if (!confirm('Delete this notice?')) return;
    try { await noticeService.remove(id); load(); showToast('Notice deleted'); }
    catch { showToast('Error deleting', 'error'); }
  }

  const filtered = notices.filter(n =>
    (n.title||'').toLowerCase().includes(search.toLowerCase()) || (n.content||'').toLowerCase().includes(search.toLowerCase())
  );

  const priorityColor: any = { Low:'badge-gray', Normal:'badge-blue', High:'badge-yellow', Urgent:'badge-red' };

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      <div className="section-header">
        <div>
          <h1 className="section-title">Notices & Circulars</h1>
          <p className="section-subtitle">Publish announcements for students, staff & parents</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setForm(BLANK); setModal(true); }}>
          <Plus size={15}/> Publish Notice
        </button>
      </div>

      {/* Stats */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:'14px' }}>
        {[
          { label:'Total', value: notices.length, bg:'#eff6ff', color:'#3b82f6' },
          { label:'Urgent', value: notices.filter(n=>n.priority==='Urgent').length, bg:'#fef2f2', color:'#ef4444' },
          { label:'This Week', value: notices.filter(n => new Date(n.createdAt) > new Date(Date.now()-7*86400000)).length, bg:'#ecfdf5', color:'#10b981' },
          { label:'Circulars', value: notices.filter(n=>n.type==='Circular').length, bg:'#fffbeb', color:'#f59e0b' },
        ].map(s => (
          <div key={s.label} style={{ background:s.bg, border:`1.5px solid ${s.color}25`, borderRadius:'13px', padding:'16px 18px' }}>
            <p style={{ fontSize:'11.5px', fontWeight:700, color:s.color, textTransform:'uppercase', letterSpacing:'0.5px' }}>{s.label}</p>
            <p style={{ fontFamily:'Outfit,sans-serif', fontSize:'26px', fontWeight:800, color:'#0f172a', marginTop:'4px' }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="card" style={{ padding:'14px 20px' }}>
        <div className="search-bar">
          <Search size={15} className="search-icon" />
          <input placeholder="Search notices..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Notices List */}
      <div style={{ display:'flex', flexDirection:'column', gap:'12px' }}>
        {loading ? Array(5).fill(0).map((_,i) => <div key={i} className="skeleton" style={{ height:'100px', borderRadius:'14px' }} />) :
        filtered.map(n => (
          <div key={n.id} style={{ background:'white', borderRadius:'16px', border:`1.5px solid ${n.priority==='Urgent'?'#fecaca':'#f1f5f9'}`, padding:'18px 22px', boxShadow:'0 2px 8px rgba(0,0,0,0.04)', transition:'all 0.15s' }}
            onMouseOver={e => (e.currentTarget as HTMLElement).style.boxShadow = '0 6px 20px rgba(0,0,0,0.08)'}
            onMouseOut={e => (e.currentTarget as HTMLElement).style.boxShadow = '0 2px 8px rgba(0,0,0,0.04)'}>
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:'16px' }}>
              <div style={{ display:'flex', gap:'14px', alignItems:'flex-start', flex:1 }}>
                <div style={{ width:40, height:40, borderRadius:'10px', background:'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                  {n.type==='Circular' ? <FileText size={18} color="#d4af37"/> : <Bell size={18} color="#d4af37"/>}
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap', marginBottom:'5px' }}>
                    <h4 style={{ fontSize:'14.5px', fontWeight:700, color:'#0f172a' }}>{n.title}</h4>
                    <span className={`badge ${priorityColor[n.priority]||'badge-gray'}`} style={{ fontSize:'10.5px' }}>{n.priority}</span>
                    <span className="badge badge-navy" style={{ fontSize:'10px' }}>{n.type}</span>
                    {n.targetAudience && n.targetAudience !== 'All' && <span className="badge badge-gray" style={{ fontSize:'10px' }}>{n.targetAudience}</span>}
                  </div>
                  <p style={{ fontSize:'13px', color:'#64748b', lineHeight:'1.6' }}>{n.content}</p>
                  <p style={{ fontSize:'11px', color:'#94a3b8', marginTop:'8px' }}>{n.createdAt ? formatDate(n.createdAt) : 'Just now'}</p>
                </div>
              </div>
              <div style={{ display:'flex', gap:'6px', flexShrink:0 }}>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setEditing(n); setForm({ title:n.title, content:n.content, type:n.type, targetAudience:n.targetAudience, priority:n.priority }); setModal(true); }}><Edit2 size={13}/></button>
                <button className="btn btn-danger btn-icon btn-sm" onClick={() => handleDelete(n.id)}><Trash2 size={13}/></button>
              </div>
            </div>
          </div>
        ))}
        {!loading && filtered.length === 0 && (
          <div className="empty-state"><Megaphone size={40}/><h3>No notices yet</h3><p>Publish your first notice or circular</p></div>
        )}
      </div>

      {/* Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => e.target===e.currentTarget && setModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{editing ? 'Edit Notice' : 'Publish New Notice'}</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setModal(false)}><X size={20}/></button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ display:'flex', flexDirection:'column', gap:'14px' }}>
                <div className="form-group">
                  <label className="form-label">Title</label>
                  <input required className="form-control" value={form.title} onChange={e => setForm((f:any) => ({...f, title:e.target.value}))} placeholder="e.g. Holiday Notice — 26 Jan" />
                </div>
                <div className="form-grid-3">
                  <div className="form-group">
                    <label className="form-label">Type</label>
                    <select className="form-control" value={form.type} onChange={e => setForm((f:any) => ({...f, type:e.target.value}))}>
                      {TYPES.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Target Audience</label>
                    <select className="form-control" value={form.targetAudience} onChange={e => setForm((f:any) => ({...f, targetAudience:e.target.value}))}>
                      {AUDIENCES.map(a => <option key={a}>{a}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <select className="form-control" value={form.priority} onChange={e => setForm((f:any) => ({...f, priority:e.target.value}))}>
                      {PRIORITIES.map(p => <option key={p}>{p}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Content</label>
                  <textarea required className="form-control" rows={5} value={form.content} onChange={e => setForm((f:any) => ({...f, content:e.target.value}))} placeholder="Write the full notice content here..." />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" disabled={saving} className="btn btn-primary">{saving ? 'Publishing...' : editing ? 'Update' : 'Publish Notice'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
