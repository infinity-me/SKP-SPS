'use client';
import { useState, useEffect } from 'react';
import { studentService, feeService, resultService, teacherService } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area, Legend } from 'recharts';
import { TrendingUp, Users, CreditCard, BookOpen } from 'lucide-react';

const COLORS = ['#0d1b2a', '#d4af37', '#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'];

export default function AnalyticsPage() {
  const [students, setStudents] = useState<any[]>([]);
  const [fees, setFees] = useState<any[]>([]);
  const [results, setResults] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    Promise.all([
      studentService.getAll().catch(() => ({ data:{ data:[] } })),
      feeService.getAll().catch(() => ({ data:{ data:[] } })),
      resultService.getAll().catch(() => ({ data:{ data:[] } })),
      teacherService.getAll().catch(() => ({ data:{ data:[] } })),
    ]).then(([s, f, r, t]) => {
      setStudents(s.data.data || []); setFees(f.data.data || []);
      setResults(r.data.data || []); setTeachers(t.data.data || []);
    }).finally(() => setLoading(false));
  }, []);

  // Class distribution
  const classDist = students.reduce((acc: any, s: any) => {
    const k = s.class || 'Unknown';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  const classData = Object.entries(classDist).map(([name, count]) => ({ name, count }));

  // Fee collection
  const feeByMonth: any = {};
  fees.forEach(f => {
    const month = new Date(f.dueDate).toLocaleString('en-IN', { month:'short' });
    if (!feeByMonth[month]) feeByMonth[month] = { month, collected:0, due:0 };
    if (f.status === 'paid') feeByMonth[month].collected += f.amount;
    else feeByMonth[month].due += f.amount;
  });
  const feeChartData = Object.values(feeByMonth);

  // Subject performance
  const subjectPerf: any = {};
  results.forEach(r => {
    if (!subjectPerf[r.subject]) subjectPerf[r.subject] = { subject: r.subject, total: 0, count: 0 };
    subjectPerf[r.subject].total += (r.marksObtained / r.totalMarks) * 100;
    subjectPerf[r.subject].count += 1;
  });
  const subjectData = Object.values(subjectPerf).map((s: any) => ({ name: s.subject?.slice(0,8), avg: Math.round(s.total / s.count) })).slice(0, 8);

  // Fee status pie
  const feePie = [
    { name: 'Collected', value: fees.filter(f => f.status === 'paid').reduce((a, f) => a + f.amount, 0) },
    { name: 'Pending', value: fees.filter(f => f.status !== 'paid').reduce((a, f) => a + f.amount, 0) },
  ];

  const totalCollected = feePie[0].value;
  const totalPending = feePie[1].value;
  const collectionRate = (totalCollected + totalPending) > 0 ? Math.round((totalCollected / (totalCollected + totalPending)) * 100) : 0;

  const topStats = [
    { label:'Total Students', value: students.length, icon: Users, color:'#3b82f6' },
    { label:'Total Staff', value: teachers.length, icon: Users, color:'#8b5cf6' },
    { label:'Fee Collected', value: formatCurrency(totalCollected), icon: CreditCard, color:'#10b981' },
    { label:'Collection Rate', value: `${collectionRate}%`, icon: TrendingUp, color:'#d4af37' },
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'24px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Analytics Dashboard</h1>
          <p className="section-subtitle">School performance & financial overview</p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid-4">
        {topStats.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={s.label} style={{ background:'white', borderRadius:'16px', padding:'20px 22px', border:'1.5px solid #f1f5f9', boxShadow:'0 2px 8px rgba(0,0,0,0.04)' }}>
              <div style={{ width:40, height:40, borderRadius:'10px', background:`${s.color}15`, display:'flex', alignItems:'center', justifyContent:'center', marginBottom:'14px' }}>
                <Icon size={18} color={s.color} />
              </div>
              <p style={{ fontSize:'11.5px', fontWeight:700, color:'#94a3b8', textTransform:'uppercase', letterSpacing:'0.5px' }}>{s.label}</p>
              <p style={{ fontFamily:'Outfit,sans-serif', fontSize:'26px', fontWeight:800, color:'#0f172a', marginTop:'4px' }}>{loading ? '—' : s.value}</p>
            </div>
          );
        })}
      </div>

      {/* Charts Row 1 */}
      <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr', gap:'20px' }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Fee Collection vs Dues (Monthly)</h3>
          </div>
          <div style={{ padding:'16px 20px 20px' }}>
            {mounted && feeChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={feeChartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize:11, fill:'#94a3b8' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize:11, fill:'#94a3b8' }} tickFormatter={v => `₹${v/1000}k`} />
                  <Tooltip contentStyle={{ borderRadius:'12px', border:'none', boxShadow:'0 8px 24px rgba(0,0,0,0.1)', fontSize:'12px' }} formatter={(v: any) => [formatCurrency(v)]} />
                  <Legend />
                  <Bar dataKey="collected" name="Collected" fill="#0d1b2a" radius={[4,4,0,0]} />
                  <Bar dataKey="due" name="Dues" fill="#f87171" radius={[4,4,0,0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="empty-state" style={{ height:'250px' }}><TrendingUp size={36} /><p>No fee data yet</p></div>}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Fee Status</h3>
          </div>
          <div style={{ padding:'16px 20px 20px', display:'flex', flexDirection:'column', gap:'12px' }}>
            {mounted && (
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie data={feePie} cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={4} dataKey="value">
                    {feePie.map((_, i) => <Cell key={i} fill={COLORS[i]} />)}
                  </Pie>
                  <Tooltip formatter={(v: any) => [formatCurrency(v)]} contentStyle={{ borderRadius:'10px', border:'none', boxShadow:'0 4px 12px rgba(0,0,0,0.1)', fontSize:'12px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
            {feePie.map((p, i) => (
              <div key={p.name} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px', background:'#f8fafc', borderRadius:'10px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                  <div style={{ width:10, height:10, borderRadius:'50%', background:COLORS[i] }} />
                  <span style={{ fontSize:'13px', color:'#475569' }}>{p.name}</span>
                </div>
                <strong style={{ fontFamily:'Outfit,sans-serif', color:'#0f172a' }}>{formatCurrency(p.value)}</strong>
              </div>
            ))}
            <div style={{ textAlign:'center', padding:'8px', background:'linear-gradient(135deg,#0d1b2a,#1e3a5f)', borderRadius:'10px', color:'white' }}>
              <p style={{ fontSize:'11px', opacity:0.7 }}>Collection Rate</p>
              <p style={{ fontFamily:'Outfit,sans-serif', fontSize:'22px', fontWeight:800, color:'#d4af37' }}>{collectionRate}%</p>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Students by Class</h3>
          </div>
          <div style={{ padding:'16px 20px 20px' }}>
            {mounted && classData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={classData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize:11, fill:'#94a3b8' }} />
                  <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize:11, fill:'#94a3b8' }} width={60} />
                  <Tooltip contentStyle={{ borderRadius:'12px', border:'none', boxShadow:'0 8px 24px rgba(0,0,0,0.1)', fontSize:'12px' }} />
                  <Bar dataKey="count" name="Students" fill="#d4af37" radius={[0,4,4,0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="empty-state" style={{ height:'220px' }}><Users size={36}/><p>No class data</p></div>}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Subject Performance (Avg %)</h3>
          </div>
          <div style={{ padding:'16px 20px 20px' }}>
            {mounted && subjectData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={subjectData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize:10, fill:'#94a3b8' }} />
                  <YAxis domain={[0,100]} axisLine={false} tickLine={false} tick={{ fontSize:11, fill:'#94a3b8' }} />
                  <Tooltip contentStyle={{ borderRadius:'12px', border:'none', boxShadow:'0 8px 24px rgba(0,0,0,0.1)', fontSize:'12px' }} formatter={(v: any) => [`${v}%`]} />
                  <Bar dataKey="avg" name="Avg %" fill="#0d1b2a" radius={[4,4,0,0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="empty-state" style={{ height:'220px' }}><BookOpen size={36}/><p>No result data</p></div>}
          </div>
        </div>
      </div>
    </div>
  );
}
