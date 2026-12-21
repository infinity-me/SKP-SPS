'use client';
import { useState, useEffect, useRef } from 'react';
import { studentService } from '@/lib/api';
import { CLASSES, SECTIONS, CATEGORIES, RELIGIONS, getInitials, formatDate } from '@/lib/utils';
import { Plus, Search, Edit2, Trash2, X, Camera, LayoutGrid, List, Filter, ChevronDown, Phone, User, Star, Upload } from 'lucide-react';

const BLANK: any = { firstName: '', lastName: '', admissionNo: '', class: '', section: 'A', parentName: '', phone: '', photo: '', gender: 'Male', dob: '', religion: 'Hindu', category: 'General', address: '', isTopper: false, topperYear: '', topperPercent: '', topperRank: '', topperMarks: '', topperClass: '' };

function Avatar({ src, name, size = 40 }: { src?: string; name: string; size?: number }) {
  const style: any = { width: size, height: size, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.35, fontWeight: 700, color: '#64748b' };
  return src ? <img src={src} alt={name} style={{ ...style, objectFit: 'cover' }} /> : <div style={style}>{getInitials(name)}</div>;
}

export default function StudentsPage() {
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('All');
  const [filterSection, setFilterSection] = useState('All');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>(BLANK);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [tab, setTab] = useState('basic');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    try {
      const res = await studentService.getAll();
      setStudents(res.data.data || []);
    } catch { showToast('Failed to load students', 'error'); }
    finally { setLoading(false); }
  }

  function showToast(msg: string, type: 'success' | 'error' = 'success') {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try {
      editing ? await studentService.update(editing.id, form) : await studentService.create(form);
      setModal(false); setEditing(null); setForm(BLANK); load();
      showToast(editing ? 'Student updated!' : 'Student added!');
    } catch (err: any) { showToast(err?.response?.data?.error || 'Error saving student', 'error'); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: number) {
    if (!confirm('Delete this student and all related records?')) return;
    try { await studentService.delete(id); load(); showToast('Student deleted'); }
    catch { showToast('Error deleting student', 'error'); }
  }

  function openModal(s?: any) {
    setEditing(s || null); setTab('basic');
    if (s) {
      const [firstName, ...rest] = (s.user?.name || '').split(' ');
      setForm({ ...BLANK, ...s, firstName, lastName: rest.join(' '), phone: s.phone || s.user?.phone || '' });
    } else setForm(BLANK);
    setModal(true);
  }

  function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm((f: any) => ({ ...f, photo: reader.result as string }));
    reader.readAsDataURL(file);
  }

  const filtered = students.filter(s => {
    const name = s.user?.name || '';
    const match = name.toLowerCase().includes(search.toLowerCase()) || (s.admissionNo || '').toLowerCase().includes(search.toLowerCase());
    const cls = filterClass === 'All' || s.class === filterClass;
    const sec = filterSection === 'All' || s.section === filterSection;
    return match && cls && sec;
  });

  const classStats = CLASSES.map(c => ({ name: c, count: students.filter(s => s.class === c).length })).filter(g => g.count > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Toast */}
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      {/* Header */}
      <div className="section-header">
        <div>
          <h1 className="section-title">Students Directory</h1>
          <p className="section-subtitle">{students.length} students enrolled across {classStats.length} classes</p>
        </div>
        <button className="btn btn-primary" onClick={() => openModal()}>
          <Plus size={16} /> Add Student
        </button>
      </div>

      {/* Class Filter Pills */}
      {classStats.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px', flexWrap: 'nowrap' }}>
          <button className={`chip ${filterClass === 'All' ? 'active' : ''}`} onClick={() => setFilterClass('All')}>All ({students.length})</button>
          {classStats.map(g => (
            <button key={g.name} className={`chip ${filterClass === g.name ? 'active' : ''}`} onClick={() => setFilterClass(filterClass === g.name ? 'All' : g.name)}>
              {g.name} <span style={{ opacity: 0.7 }}>({g.count})</span>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="card" style={{ padding: '14px 20px' }}>
        <div className="filters-row">
          <div className="search-bar" style={{ flex: 1, minWidth: '200px' }}>
            <Search size={15} className="search-icon" />
            <input placeholder="Search by name or admission no..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select className="form-control" style={{ width: 'auto' }} value={filterClass} onChange={e => setFilterClass(e.target.value)}>
            <option value="All">All Classes</option>
            {CLASSES.map(c => <option key={c}>{c}</option>)}
          </select>
          <select className="form-control" style={{ width: 'auto' }} value={filterSection} onChange={e => setFilterSection(e.target.value)}>
            <option value="All">All Sections</option>
            {SECTIONS.map(s => <option key={s}>Section {s}</option>)}
          </select>
          <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '4px', borderRadius: '9px' }}>
            <button onClick={() => setViewMode('list')} className={`btn btn-icon btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`} style={{ padding: '6px 10px' }}><List size={15} /></button>
            <button onClick={() => setViewMode('grid')} className={`btn btn-icon btn-sm ${viewMode === 'grid' ? 'btn-primary' : 'btn-ghost'}`} style={{ padding: '6px 10px' }}><LayoutGrid size={15} /></button>
          </div>
          <span style={{ fontSize: '12.5px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{filtered.length} shown</span>
        </div>
      </div>

      {/* Grid View */}
      {viewMode === 'grid' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '14px' }}>
          {loading ? Array(12).fill(0).map((_, i) => <div key={i} className="skeleton" style={{ height: '220px', borderRadius: '16px' }} />) :
          filtered.map(s => (
            <div key={s.id} style={{ background: '#fff', borderRadius: '16px', border: '1.5px solid #f1f5f9', overflow: 'hidden', cursor: 'pointer', transition: 'all 0.18s', position: 'relative' }}
              onMouseOver={e => { (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 24px rgba(0,0,0,0.1)'; (e.currentTarget as HTMLElement).style.borderColor = '#e2e8f0'; }}
              onMouseOut={e => { (e.currentTarget as HTMLElement).style.boxShadow = 'none'; (e.currentTarget as HTMLElement).style.borderColor = '#f1f5f9'; }}>
              <div style={{ height: '130px', background: s.photo ? `url(${s.photo}) center/cover` : 'linear-gradient(135deg,#f8fafc,#e2e8f0)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                {!s.photo && <span style={{ fontSize: '40px', fontWeight: 700, color: '#cbd5e1' }}>{(s.user?.name || '?')[0]}</span>}
                {s.isTopper && <span className="badge badge-gold" style={{ position: 'absolute', top: '8px', right: '8px', fontSize: '10px' }}>⭐ Topper</span>}
                <div style={{ position: 'absolute', inset: 0, background: 'rgba(13,27,42,0.6)', opacity: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', transition: 'opacity 0.18s' }}
                  onMouseOver={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                  onMouseOut={e => (e.currentTarget as HTMLElement).style.opacity = '0'}>
                  <button onClick={() => openModal(s)} className="btn btn-gold btn-sm btn-icon"><Edit2 size={13} /></button>
                  <button onClick={() => handleDelete(s.id)} className="btn btn-danger btn-sm btn-icon"><Trash2 size={13} /></button>
                </div>
              </div>
              <div style={{ padding: '12px' }}>
                <p style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.user?.name}</p>
                <p style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{s.class} – Sec {s.section}</p>
                <p style={{ fontSize: '10.5px', color: '#cbd5e1', fontFamily: 'monospace', marginTop: '2px' }}>{s.admissionNo}</p>
              </div>
            </div>
          ))}
          {!loading && filtered.length === 0 && <div className="empty-state" style={{ gridColumn: '1/-1' }}><User size={40} /><h3>No students found</h3><p>Try adjusting your filters</p></div>}
        </div>
      )}

      {/* List View */}
      {viewMode === 'list' && (
        <div className="table-wrapper">
          <table className="table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Admission No.</th>
                <th>Class / Section</th>
                <th>Parent / Guardian</th>
                <th>Phone</th>
                <th>DOB</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? Array(8).fill(0).map((_, i) => (
                <tr key={i}>{Array(7).fill(0).map((_, j) => <td key={j}><div className="skeleton" style={{ height: 13, width: `${50 + j * 15}px` }} /></td>)}</tr>
              )) : filtered.map(s => (
                <tr key={s.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Avatar src={s.photo} name={s.user?.name || ''} size={36} />
                      <div>
                        <strong>{s.user?.name}</strong>
                        {s.isTopper && <span className="badge badge-gold" style={{ fontSize: '10px', marginLeft: '6px' }}>⭐ Topper</span>}
                      </div>
                    </div>
                  </td>
                  <td><code style={{ fontSize: '12px', background: '#f8fafc', padding: '2px 7px', borderRadius: '5px' }}>{s.admissionNo}</code></td>
                  <td>{s.class} – {s.section}</td>
                  <td>{s.parentName || '—'}</td>
                  <td>{s.phone || s.user?.phone || '—'}</td>
                  <td>{s.dob ? formatDate(s.dob) : '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button onClick={() => openModal(s)} className="btn btn-ghost btn-icon btn-sm"><Edit2 size={14} /></button>
                      <button onClick={() => handleDelete(s.id)} className="btn btn-danger btn-icon btn-sm"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && <tr><td colSpan={7}><div className="empty-state"><User size={36} /><p>No students found</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setModal(false)}>
          <div className="modal modal-lg">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{editing ? 'Edit Student' : 'Add New Student'}</h3>
                <p className="modal-subtitle">Fill in the student details below</p>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setModal(false)}><X size={20} /></button>
            </div>

            {/* Tabs */}
            <div style={{ padding: '0 28px', borderBottom: '1px solid #f1f5f9' }}>
              <div style={{ display: 'flex', gap: '0' }}>
                {[['basic', 'Basic Info'], ['personal', 'Personal Details'], ['topper', 'Academic / Topper']].map(([key, label]) => (
                  <button key={key} onClick={() => setTab(key)} style={{ padding: '12px 20px', border: 'none', background: 'none', fontSize: '13.5px', fontWeight: 600, color: tab === key ? '#0d1b2a' : '#94a3b8', borderBottom: `2px solid ${tab === key ? '#d4af37' : 'transparent'}`, cursor: 'pointer', transition: 'all 0.15s' }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                {tab === 'basic' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* Photo */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      <div style={{ width: '72px', height: '72px', borderRadius: '50%', border: '3px dashed #e2e8f0', overflow: 'hidden', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }} onClick={() => fileRef.current?.click()}>
                        {form.photo ? <img src={form.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Camera size={24} color="#cbd5e1" />}
                      </div>
                      <div>
                        <p style={{ fontSize: '13.5px', fontWeight: 600, color: '#374151' }}>Student Photo</p>
                        <p style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '8px' }}>JPG or PNG, max 2MB</p>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}><Upload size={13} /> Upload</button>
                        <input ref={fileRef} type="file" accept="image/*" onChange={handlePhotoFile} style={{ display: 'none' }} />
                      </div>
                    </div>
                    <div className="form-grid-2">
                      {[['firstName', 'First Name', true], ['lastName', 'Last Name', true], ['admissionNo', 'Admission / SR No.', true], ['parentName', 'Parent / Guardian Name', true], ['phone', 'Phone Number', false]].map(([k, l, req]) => (
                        <div key={k as string} className="form-group">
                          <label className="form-label">{l as string}</label>
                          <input className="form-control" required={req as boolean} value={form[k as string] || ''} onChange={e => setForm((f: any) => ({ ...f, [k as string]: e.target.value }))} />
                        </div>
                      ))}
                      <div className="form-group">
                        <label className="form-label">Class</label>
                        <select className="form-control" required value={form.class} onChange={e => setForm((f: any) => ({ ...f, class: e.target.value }))}>
                          <option value="">Select class...</option>
                          {CLASSES.map(c => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Section</label>
                        <select className="form-control" value={form.section} onChange={e => setForm((f: any) => ({ ...f, section: e.target.value }))}>
                          {SECTIONS.map(s => <option key={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'personal' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div className="form-grid-2">
                      <div className="form-group">
                        <label className="form-label">Gender</label>
                        <select className="form-control" value={form.gender} onChange={e => setForm((f: any) => ({ ...f, gender: e.target.value }))}>
                          {['Male', 'Female', 'Other'].map(g => <option key={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Date of Birth</label>
                        <input type="date" className="form-control" value={form.dob || ''} onChange={e => setForm((f: any) => ({ ...f, dob: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Religion</label>
                        <select className="form-control" value={form.religion} onChange={e => setForm((f: any) => ({ ...f, religion: e.target.value }))}>
                          {RELIGIONS.map(r => <option key={r}>{r}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Category</label>
                        <select className="form-control" value={form.category} onChange={e => setForm((f: any) => ({ ...f, category: e.target.value }))}>
                          {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Address</label>
                      <textarea className="form-control" value={form.address || ''} onChange={e => setForm((f: any) => ({ ...f, address: e.target.value }))} rows={3} />
                    </div>
                  </div>
                )}

                {tab === 'topper' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', padding: '14px 16px', background: form.isTopper ? 'rgba(212,175,55,0.08)' : '#f8fafc', borderRadius: '12px', border: `1.5px solid ${form.isTopper ? '#d4af37' : '#e2e8f0'}`, transition: 'all 0.15s' }}>
                      <input type="checkbox" checked={form.isTopper} onChange={e => setForm((f: any) => ({ ...f, isTopper: e.target.checked }))} style={{ width: '18px', height: '18px', accentColor: '#d4af37' }} />
                      <div>
                        <p style={{ fontWeight: 600, color: '#0f172a', fontSize: '14px' }}>⭐ Mark as Hall of Fame Topper</p>
                        <p style={{ fontSize: '12px', color: '#94a3b8' }}>Student will appear on the public website toppers section</p>
                      </div>
                    </label>
                    {form.isTopper && (
                      <div className="form-grid-2">
                        {[['topperYear', 'Board Year', 'e.g. 2026'], ['topperPercent', 'Percentage', 'e.g. 95.5'], ['topperRank', 'Rank', '1st Rank / Joint 1st'], ['topperMarks', 'Marks', 'e.g. 570/600'], ['topperClass', 'Board Class', 'Class X / Class XII']].map(([k, l, ph]) => (
                          <div key={k} className="form-group" style={k === 'topperClass' ? { gridColumn: '1/-1' } : {}}>
                            <label className="form-label">{l}</label>
                            <input className="form-control" placeholder={ph} value={(form as any)[k] || ''} onChange={e => setForm((f: any) => ({ ...f, [k]: e.target.value }))} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" disabled={saving} className="btn btn-primary">
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
