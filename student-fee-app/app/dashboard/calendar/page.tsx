'use client';
import { useState, useEffect } from 'react';
import { calendarService } from '@/lib/api';
import { Plus, X, Trash2, ChevronLeft, ChevronRight, Calendar } from 'lucide-react';

const EVENT_TYPES = ['Holiday', 'Exam', 'Fee Due', 'Event', 'Meeting', 'Sports', 'Cultural', 'Other'];
const TYPE_COLORS: any = { Holiday:'#ef4444', Exam:'#3b82f6', 'Fee Due':'#d4af37', Event:'#10b981', Meeting:'#8b5cf6', Sports:'#f59e0b', Cultural:'#ec4899', Other:'#94a3b8' };

export default function CalendarPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ title:'', date:'', endDate:'', type:'Holiday', description:'' });
  const [month, setMonth] = useState(new Date().getMonth());
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    try { const res = await calendarService.getAll(); setEvents(res.data.data || []); }
    catch { }
    finally { setLoading(false); }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try { await calendarService.create(form); setModal(false); setForm({ title:'', date:'', endDate:'', type:'Holiday', description:'' }); load(); }
    catch { }
  }

  const daysInMonth = new Date(year, month+1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const monthName = new Date(year, month).toLocaleString('en-IN', { month:'long', year:'numeric' });

  function getEventsOnDay(day: number) {
    const dateStr = `${year}-${(month+1).toString().padStart(2,'0')}-${day.toString().padStart(2,'0')}`;
    return events.filter(e => e.date?.startsWith(dateStr));
  }

  function prevMonth() { if(month===0){setMonth(11);setYear(y=>y-1);}else setMonth(m=>m-1); }
  function nextMonth() { if(month===11){setMonth(0);setYear(y=>y+1);}else setMonth(m=>m+1); }

  const upcomingEvents = events.filter(e => new Date(e.date) >= new Date()).slice(0,8);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Academic Calendar</h1>
          <p className="section-subtitle">Holidays, exam dates, events & important dates</p>
        </div>
        <button className="btn btn-primary" onClick={() => setModal(true)}><Plus size={15}/> Add Event</button>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr', gap:'20px', alignItems:'start' }}>
        {/* Calendar */}
        <div className="card">
          <div className="card-header">
            <button className="btn btn-ghost btn-icon" onClick={prevMonth}><ChevronLeft size={18}/></button>
            <h3 className="card-title" style={{ flex:1, textAlign:'center' }}>{monthName}</h3>
            <button className="btn btn-ghost btn-icon" onClick={nextMonth}><ChevronRight size={18}/></button>
          </div>
          <div style={{ padding:'16px 20px 20px' }}>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'4px', marginBottom:'8px' }}>
              {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
                <div key={d} style={{ textAlign:'center', fontSize:'11px', fontWeight:700, color:'#94a3b8', padding:'4px 0', textTransform:'uppercase', letterSpacing:'0.5px' }}>{d}</div>
              ))}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'4px' }}>
              {Array(firstDay).fill(null).map((_,i) => <div key={`e${i}`} />)}
              {Array(daysInMonth).fill(null).map((_,i) => {
                const day = i+1;
                const dayEvents = getEventsOnDay(day);
                const isToday = day === new Date().getDate() && month === new Date().getMonth() && year === new Date().getFullYear();
                const isWeekend = [0,6].includes(new Date(year,month,day).getDay());
                return (
                  <div key={day} style={{ minHeight:'56px', padding:'4px 6px', borderRadius:'10px', background: isToday ? 'linear-gradient(135deg,#0d1b2a,#1e3a5f)' : isWeekend ? '#fafcff' : 'white', border:`1.5px solid ${isToday?'transparent':isWeekend?'#f1f5f9':'#f8fafc'}`, cursor:'pointer', transition:'all 0.15s' }}
                    onMouseOver={e => !isToday && ((e.currentTarget as HTMLElement).style.background = '#f8fafc')}
                    onMouseOut={e => !isToday && ((e.currentTarget as HTMLElement).style.background = isWeekend?'#fafcff':'white')}>
                    <p style={{ fontSize:'12px', fontWeight:isToday?800:600, color:isToday?'#d4af37':'#374151', marginBottom:'3px' }}>{day}</p>
                    {dayEvents.map((ev: any) => (
                      <div key={ev.id} style={{ background:TYPE_COLORS[ev.type]||'#94a3b8', color:'white', borderRadius:'4px', padding:'1px 5px', fontSize:'9px', fontWeight:700, marginBottom:'2px', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                        {ev.title}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            <div style={{ display:'flex', gap:'16px', flexWrap:'wrap', marginTop:'16px', paddingTop:'14px', borderTop:'1px solid #f1f5f9' }}>
              {Object.entries(TYPE_COLORS).map(([type, color]) => (
                <div key={type} style={{ display:'flex', alignItems:'center', gap:'5px', fontSize:'11px', color:'#64748b' }}>
                  <div style={{ width:8, height:8, borderRadius:'50%', background:color as string }} />
                  {type}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Upcoming Events */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Upcoming Events</h3>
          </div>
          <div style={{ padding:'8px 0' }}>
            {loading ? Array(5).fill(0).map((_,i) => (
              <div key={i} style={{ padding:'12px 20px', display:'flex', gap:'12px' }}>
                <div className="skeleton" style={{ width:4, height:44, borderRadius:'4px' }} />
                <div style={{ flex:1 }}>
                  <div className="skeleton" style={{ height:12, width:'70%', marginBottom:5 }} />
                  <div className="skeleton" style={{ height:10, width:'40%' }} />
                </div>
              </div>
            )) : upcomingEvents.length > 0 ? upcomingEvents.map((ev: any) => (
              <div key={ev.id} style={{ padding:'12px 20px', display:'flex', gap:'12px', alignItems:'center', borderBottom:'1px solid #f8fafc' }}>
                <div style={{ width:4, height:'100%', minHeight:40, borderRadius:'4px', background:TYPE_COLORS[ev.type]||'#94a3b8', flexShrink:0 }} />
                <div style={{ flex:1, minWidth:0 }}>
                  <p style={{ fontSize:'13px', fontWeight:600, color:'#0f172a', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{ev.title}</p>
                  <p style={{ fontSize:'11px', color:'#94a3b8' }}>{new Date(ev.date).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</p>
                </div>
                <span className="badge" style={{ background:TYPE_COLORS[ev.type]||'#f1f5f9', color:'white', fontSize:'10px' }}>{ev.type}</span>
              </div>
            )) : (
              <div className="empty-state" style={{ padding:'32px' }}>
                <Calendar size={32}/>
                <p style={{ fontSize:'13px', color:'#94a3b8' }}>No upcoming events</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {modal && (
        <div className="modal-overlay" onClick={e => e.target===e.currentTarget && setModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Add Calendar Event</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setModal(false)}><X size={20}/></button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ display:'flex', flexDirection:'column', gap:'14px' }}>
                <div className="form-group">
                  <label className="form-label">Event Title</label>
                  <input required className="form-control" value={form.title} onChange={e => setForm(f=>({...f,title:e.target.value}))} placeholder="e.g. Republic Day Holiday" />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Start Date</label>
                    <input required type="date" className="form-control" value={form.date} onChange={e => setForm(f=>({...f,date:e.target.value}))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">End Date (optional)</label>
                    <input type="date" className="form-control" value={form.endDate} onChange={e => setForm(f=>({...f,endDate:e.target.value}))} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Type</label>
                  <select className="form-control" value={form.type} onChange={e => setForm(f=>({...f,type:e.target.value}))}>
                    {EVENT_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Description</label>
                  <textarea className="form-control" rows={3} value={form.description} onChange={e => setForm(f=>({...f,description:e.target.value}))} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Add Event</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
