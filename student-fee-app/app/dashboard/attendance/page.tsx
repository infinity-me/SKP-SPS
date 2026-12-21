'use client';
import { useState, useEffect } from 'react';
import { studentService, attendanceService } from '@/lib/api';
import { CLASSES, SECTIONS, formatDate } from '@/lib/utils';
import { UserCheck, Search, CheckCircle2, XCircle, Minus, ChevronLeft, ChevronRight } from 'lucide-react';

type AttStatus = 'present' | 'absent' | 'leave' | null;

export default function AttendancePage() {
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterClass, setFilterClass] = useState('');
  const [filterSection, setFilterSection] = useState('A');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [attendance, setAttendance] = useState<Record<number, AttStatus>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{msg:string;type:'success'|'error'}|null>(null);
  const [view, setView] = useState<'daily' | 'monthly'>('daily');

  useEffect(() => { loadStudents(); }, [filterClass, filterSection]);
  useEffect(() => { initAttendance(); }, [students]);

  async function loadStudents() {
    setLoading(true);
    try {
      const res = await studentService.getAll();
      const all = res.data.data || [];
      const filtered = all.filter((s: any) => (!filterClass || s.class === filterClass) && (!filterSection || s.section === filterSection));
      setStudents(filtered);
    } catch { }
    finally { setLoading(false); }
  }

  function initAttendance() {
    const init: Record<number, AttStatus> = {};
    students.forEach(s => { init[s.id] = null; });
    setAttendance(init);
  }

  function markAll(status: AttStatus) {
    const update: Record<number, AttStatus> = {};
    students.forEach(s => { update[s.id] = status; });
    setAttendance(update);
  }

  function showToast(msg: string, type: 'success'|'error' = 'success') {
    setToast({msg,type}); setTimeout(() => setToast(null), 3500);
  }

  async function handleSave() {
    const records = Object.entries(attendance)
      .filter(([, status]) => Boolean(status))
      .map(([studentId, status]) => ({
        studentId: parseInt(studentId, 10),
        date,
        status: status as string,
      }));
    if (records.length === 0) return;
    setSaving(true);
    try {
      const res = await attendanceService.markBulk(records);
      showToast(res.data?.message || `Attendance saved for ${date}.`);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Error saving attendance', 'error');
    } finally {
      setSaving(false);
    }
  }

  const present = Object.values(attendance).filter(v => v === 'present').length;
  const absent = Object.values(attendance).filter(v => v === 'absent').length;
  const onLeave = Object.values(attendance).filter(v => v === 'leave').length;
  const marked = Object.values(attendance).filter(v => v !== null).length;

  const daysInMonth = new Date(parseInt(date.split('-')[0]), parseInt(date.split('-')[1]), 0).getDate();
  const monthDays = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}

      <div className="section-header">
        <div>
          <h1 className="section-title">Attendance</h1>
          <p className="section-subtitle">Daily & monthly attendance tracking</p>
        </div>
        <div style={{ display:'flex', gap:'8px' }}>
          <div style={{ display:'flex', gap:'2px', background:'#f1f5f9', padding:'4px', borderRadius:'10px' }}>
            {(['daily','monthly'] as const).map(v => (
              <button key={v} onClick={() => setView(v)} className={`btn btn-sm ${view===v ? 'btn-primary' : 'btn-ghost'}`} style={{ textTransform:'capitalize' }}>{v}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ padding:'16px 20px' }}>
        <div className="filters-row">
          <div className="form-group" style={{ flex:'0 0 auto' }}>
            <label className="form-label">Date</label>
            <input type="date" className="form-control" value={date} onChange={e => setDate(e.target.value)} style={{ width:'160px' }} />
          </div>
          <div className="form-group" style={{ flex:'0 0 auto' }}>
            <label className="form-label">Class</label>
            <select className="form-control" value={filterClass} onChange={e => setFilterClass(e.target.value)} style={{ width:'140px' }}>
              <option value="">All Classes</option>
              {CLASSES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ flex:'0 0 auto' }}>
            <label className="form-label">Section</label>
            <select className="form-control" value={filterSection} onChange={e => setFilterSection(e.target.value)} style={{ width:'120px' }}>
              <option value="">All</option>
              {SECTIONS.map(s => <option key={s} value={s}>Section {s}</option>)}
            </select>
          </div>
          <div style={{ marginTop:'20px', display:'flex', gap:'8px' }}>
            <button className="btn btn-sm" style={{ background:'#ecfdf5', color:'#10b981' }} onClick={() => markAll('present')}>✓ All Present</button>
            <button className="btn btn-sm" style={{ background:'#fef2f2', color:'#ef4444' }} onClick={() => markAll('absent')}>✗ All Absent</button>
            <button className="btn btn-sm btn-outline" onClick={() => initAttendance()}>Reset</button>
          </div>
        </div>
      </div>

      {/* Stats bar */}
      <div style={{ display:'flex', gap:'12px', flexWrap:'wrap' }}>
        {[
          { label:'Total Students', value: students.length, color:'#3b82f6' },
          { label:'Present', value: present, color:'#10b981' },
          { label:'Absent', value: absent, color:'#ef4444' },
          { label:'On Leave', value: onLeave, color:'#f59e0b' },
          { label:'Not Marked', value: students.length - marked, color:'#94a3b8' },
        ].map(s => (
          <div key={s.label} style={{ flex:'1', minWidth:'100px', background:'white', border:`1.5px solid ${s.color}25`, borderRadius:'12px', padding:'14px 16px', textAlign:'center' }}>
            <p style={{ fontFamily:'Outfit,sans-serif', fontSize:'22px', fontWeight:800, color: s.color }}>{s.value}</p>
            <p style={{ fontSize:'11.5px', color:'#94a3b8', fontWeight:600, marginTop:'2px' }}>{s.label}</p>
          </div>
        ))}
        <div style={{ flex:'1', minWidth:'100px', background:'white', border:'1.5px solid #f1f5f9', borderRadius:'12px', padding:'14px 16px', textAlign:'center' }}>
          <p style={{ fontFamily:'Outfit,sans-serif', fontSize:'22px', fontWeight:800, color:'#0d1b2a' }}>{students.length > 0 ? Math.round((present/students.length)*100) : 0}%</p>
          <p style={{ fontSize:'11.5px', color:'#94a3b8', fontWeight:600, marginTop:'2px' }}>Attendance Rate</p>
        </div>
      </div>

      {/* Daily View */}
      {view === 'daily' && (
        <>
          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Student</th>
                  <th>Class / Section</th>
                  <th style={{ textAlign:'center' }}>Present</th>
                  <th style={{ textAlign:'center' }}>Absent</th>
                  <th style={{ textAlign:'center' }}>Leave</th>
                </tr>
              </thead>
              <tbody>
                {loading ? Array(10).fill(0).map((_,i) => (
                  <tr key={i}>{Array(6).fill(0).map((_,j) => <td key={j}><div className="skeleton" style={{height:13,width:'70px'}} /></td>)}</tr>
                )) : students.map((s, idx) => {
                  const status = attendance[s.id];
                  return (
                    <tr key={s.id} style={{ background: status === 'present' ? '#f0fdf4' : status === 'absent' ? '#fef2f2' : status === 'leave' ? '#fffbeb' : 'white' }}>
                      <td style={{ color:'#94a3b8', fontSize:'12px' }}>{idx+1}</td>
                      <td>
                        <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                          <div style={{ width:32, height:32, borderRadius:'50%', background:'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'12px', fontWeight:700, color:'#d4af37', flexShrink:0 }}>
                            {(s.user?.name||'?')[0]}
                          </div>
                          <strong>{s.user?.name}</strong>
                        </div>
                      </td>
                      <td>{s.class} – {s.section}</td>
                      {(['present','absent','leave'] as AttStatus[]).map(v => (
                        <td key={v} style={{ textAlign:'center' }}>
                          <button
                            onClick={() => setAttendance(a => ({ ...a, [s.id]: a[s.id] === v ? null : v }))}
                            style={{ width:32, height:32, borderRadius:'50%', border:`2px solid ${status===v ? (v==='present'?'#10b981':v==='absent'?'#ef4444':'#f59e0b') : '#e2e8f0'}`, background: status===v ? (v==='present'?'#10b981':v==='absent'?'#ef4444':'#f59e0b') : 'transparent', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto', cursor:'pointer', transition:'all 0.15s' }}>
                            {v==='present' ? <CheckCircle2 size={14} color={status===v?'white':'#cbd5e1'}/> : v==='absent' ? <XCircle size={14} color={status===v?'white':'#cbd5e1'}/> : <Minus size={14} color={status===v?'white':'#cbd5e1'}/>}
                          </button>
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {!loading && students.length === 0 && (
                  <tr><td colSpan={6}><div className="empty-state"><UserCheck size={36}/><h3>No students found for selected class/section</h3></div></td></tr>
                )}
              </tbody>
            </table>
          </div>
          {students.length > 0 && (
            <div style={{ display:'flex', justifyContent:'flex-end', gap:'10px', paddingTop:'4px' }}>
              <button className="btn btn-outline" onClick={initAttendance}>Clear</button>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving || marked === 0}>
                {saving ? 'Saving...' : `Save Attendance (${marked} marked)`}
              </button>
            </div>
          )}
        </>
      )}

      {/* Monthly View */}
      {view === 'monthly' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Monthly Register — {new Date(date+'T00:00:00').toLocaleString('en-IN', {month:'long', year:'numeric'})}</h3>
            <p style={{ fontSize:'12px', color:'#94a3b8' }}>P = Present, A = Absent, L = Leave</p>
          </div>
          <div style={{ overflowX:'auto', padding:'0 8px 16px' }}>
            <table className="table" style={{ minWidth:'900px' }}>
              <thead>
                <tr>
                  <th style={{ minWidth:'180px' }}>Student</th>
                  {monthDays.map(d => <th key={d} style={{ textAlign:'center', minWidth:'32px', padding:'10px 4px', fontSize:'10px' }}>{d}</th>)}
                  <th style={{ textAlign:'center' }}>%</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, i) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.user?.name}</strong>
                      <div style={{ fontSize:'11px', color:'#94a3b8' }}>{s.class} – {s.section}</div>
                    </td>
                    {monthDays.map(d => {
                      const dayDate = `${date.split('-')[0]}-${date.split('-')[1]}-${d.toString().padStart(2,'0')}`;
                      const isWeekend = [0,6].includes(new Date(dayDate+'T00:00:00').getDay());
                      return (
                        <td key={d} style={{ textAlign:'center', padding:'6px 4px', background: isWeekend ? '#f8fafc' : 'white' }}>
                          <span style={{ fontSize:'11px', fontWeight:600, color: isWeekend ? '#e2e8f0' : '#94a3b8' }}>
                            {isWeekend ? '—' : '·'}
                          </span>
                        </td>
                      );
                    })}
                    <td style={{ textAlign:'center' }}>
                      <span style={{ fontSize:'12px', fontWeight:700, color:'#0d1b2a' }}>—</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
