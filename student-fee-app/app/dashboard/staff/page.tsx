'use client';
import { useState, useEffect } from 'react';
import { teacherService } from '@/lib/api';
import { getInitials } from '@/lib/utils';
import { Plus, Search, Edit2, Trash2, X, Users, Mail, Phone, BookOpen } from 'lucide-react';

const BLANK = { name: '', email: '', phone: '', subject: '', qualification: '', experience: '', designation: '', photo: '' };
const DESIGNATIONS = ['Principal', 'Vice Principal', 'Head of Department', 'Senior Teacher', 'Teacher', 'Assistant Teacher', 'Lab Assistant', 'Sports Teacher', 'Art Teacher', 'Music Teacher', 'Physical Education Teacher'];
const SUBJECTS = ['Mathematics', 'Science', 'English', 'Hindi', 'Social Science', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'Sanskrit', 'Physical Education', 'Art', 'Music', 'Economics', 'Accountancy', 'Business Studies', 'Geography', 'History'];

export default function StaffPage() {
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>(BLANK);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{msg:string;type:'success'|'error'}|null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    try { const res = await teacherService.getAll(); setTeachers(res.data.data || []); }
    catch { }
    finally { setLoading(false); }
  }

  function showToast(msg: string, type: 'success'|'error' = 'success') {
    setToast({msg,type}); setTimeout(() => setToast(null), 3500);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try {
      editing ? await teacherService.update(editing.id, form) : await teacherService.create(form);
      setModal(false); setEditing(null); setForm(BLANK); load();
      showToast(editing ? 'Staff updated!' : 'Staff added!');
    } catch (err: any) { showToast(err?.response?.data?.error || 'Error', 'error'); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: number) {
    if (!confirm('Remove this staff member?')) return;
    try { await teacherService.delete(id); load(); showToast('Removed'); }
    catch { showToast('Error removing', 'error'); }
  }

  const filtered = teachers.filter(t => {
    const name = (t.user?.name || t.name || '').toLowerCase();
    return name.includes(search.toLowerCase()) || (t.subject||'').toLowerCase().includes(search.toLowerCase()) || (t.designation||'').toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      <div className="section-header">
        <div>
          <h1 className="section-title">Staff Management</h1>
          <p className="section-subtitle">{teachers.length} staff members registered</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setForm(BLANK); setModal(true); }}>
          <Plus size={15}/> Add Staff
        </button>
      </div>

      {/* Search */}
      <div className="card" style={{ padding:'14px 20px' }}>
        <div className="search-bar">
          <Search size={15} className="search-icon" />
          <input placeholder="Search by name, subject or designation..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Grid */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(240px, 1fr))', gap:'16px' }}>
        {loading ? Array(8).fill(0).map((_,i) => <div key={i} className="skeleton" style={{ height:'220px', borderRadius:'16px' }} />) :
        filtered.map(t => {
          const name = t.user?.name || t.name || '?';
          const initials = getInitials(name);
          return (
            <div key={t.id} style={{ background:'#fff', borderRadius:'18px', border:'1.5px solid #f1f5f9', overflow:'hidden', boxShadow:'0 2px 8px rgba(0,0,0,0.04)', transition:'all 0.18s', cursor:'pointer' }}
              onMouseOver={e => { (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 24px rgba(0,0,0,0.1)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'; }}
              onMouseOut={e => { (e.currentTarget as HTMLElement).style.boxShadow = '0 2px 8px rgba(0,0,0,0.04)'; (e.currentTarget as HTMLElement).style.transform = 'none'; }}>
              <div style={{ height:'80px', background:'linear-gradient(135deg,#0d1b2a,#1e3a5f)', position:'relative', display:'flex', alignItems:'flex-end', padding:'12px 16px', gap:'12px' }}>
                <div style={{ width:'56px', height:'56px', borderRadius:'50%', border:'3px solid rgba(255,255,255,0.2)', overflow:'hidden', background:'linear-gradient(135deg,#d4af37,#b8960a)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'20px', fontWeight:800, color:'#0d1b2a', flexShrink:0, position:'absolute', bottom:'-24px', left:'16px', boxShadow:'0 4px 12px rgba(0,0,0,0.2)' }}>
                  {t.photo ? <img src={t.photo} alt={name} style={{ width:'100%', height:'100%', objectFit:'cover' }} /> : initials}
                </div>
              </div>
              <div style={{ padding:'32px 16px 16px' }}>
                <p style={{ fontSize:'14px', fontWeight:700, color:'#0f172a' }}>{name}</p>
                <p style={{ fontSize:'12px', color:'#d4af37', fontWeight:600 }}>{t.designation || 'Teacher'}</p>
                <div style={{ marginTop:'12px', display:'flex', flexDirection:'column', gap:'5px' }}>
                  {t.subject && <div style={{ display:'flex', alignItems:'center', gap:'6px', fontSize:'12px', color:'#64748b' }}><BookOpen size={12}/> {t.subject}</div>}
                  {(t.user?.email || t.email) && <div style={{ display:'flex', alignItems:'center', gap:'6px', fontSize:'12px', color:'#64748b', overflow:'hidden' }}><Mail size={12}/> <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{t.user?.email || t.email}</span></div>}
                  {(t.phone || t.user?.phone) && <div style={{ display:'flex', alignItems:'center', gap:'6px', fontSize:'12px', color:'#64748b' }}><Phone size={12}/> {t.phone || t.user?.phone}</div>}
                </div>
                <div style={{ marginTop:'12px', display:'flex', gap:'6px' }}>
                  <button className="btn btn-ghost btn-sm" style={{ flex:1 }} onClick={() => { setEditing(t); setForm({ name: t.user?.name || t.name || '', email: t.user?.email || t.email || '', phone: t.phone || t.user?.phone || '', subject: t.subject || '', qualification: t.qualification || '', experience: t.experience || '', designation: t.designation || '', photo: t.photo || '' }); setModal(true); }}>
                    <Edit2 size={13}/> Edit
                  </button>
                  <button className="btn btn-danger btn-icon btn-sm" onClick={() => handleDelete(t.id)}><Trash2 size={14}/></button>
                </div>
              </div>
            </div>
          );
        })}
        {!loading && filtered.length === 0 && (
          <div className="empty-state" style={{ gridColumn:'1/-1' }}>
            <Users size={36}/>
            <h3>No staff found</h3>
            <p>Add your first staff member to get started</p>
          </div>
        )}
      </div>

      {/* Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setModal(false)}>
          <div className="modal modal-lg">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{editing ? 'Edit Staff Member' : 'Add Staff Member'}</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setModal(false)}><X size={20}/></button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ display:'flex', flexDirection:'column', gap:'16px' }}>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Full Name</label>
                    <input required className="form-control" value={form.name} onChange={e => setForm((f:any) => ({...f, name: e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Designation</label>
                    <select className="form-control" value={form.designation} onChange={e => setForm((f:any) => ({...f, designation: e.target.value}))}>
                      <option value="">Select...</option>
                      {DESIGNATIONS.map(d => <option key={d}>{d}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Email</label>
                    <input type="email" className="form-control" value={form.email} onChange={e => setForm((f:any) => ({...f, email: e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Phone</label>
                    <input className="form-control" value={form.phone} onChange={e => setForm((f:any) => ({...f, phone: e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Primary Subject</label>
                    <select className="form-control" value={form.subject} onChange={e => setForm((f:any) => ({...f, subject: e.target.value}))}>
                      <option value="">Select...</option>
                      {SUBJECTS.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Qualification</label>
                    <input className="form-control" placeholder="e.g. M.Sc. Mathematics" value={form.qualification} onChange={e => setForm((f:any) => ({...f, qualification: e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Experience</label>
                    <input className="form-control" placeholder="e.g. 8 years" value={form.experience} onChange={e => setForm((f:any) => ({...f, experience: e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Photo URL</label>
                    <input className="form-control" placeholder="https://..." value={form.photo} onChange={e => setForm((f:any) => ({...f, photo: e.target.value}))} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" disabled={saving} className="btn btn-primary">{saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Staff'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
