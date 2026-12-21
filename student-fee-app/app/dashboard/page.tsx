'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { studentService, feeService, admissionService, analyticsService } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  GraduationCap, CreditCard, TrendingUp, Users, ArrowUpRight,
  ArrowDownRight, CheckCircle2, Clock, AlertCircle, BookOpen,
  UserCheck, Bus, Award, ChevronRight, Activity
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';

const feeChartData = [
  { month: 'Apr', collected: 185000, due: 42000 },
  { month: 'May', collected: 210000, due: 38000 },
  { month: 'Jun', collected: 195000, due: 55000 },
  { month: 'Jul', collected: 230000, due: 31000 },
  { month: 'Aug', collected: 218000, due: 44000 },
  { month: 'Sep', collected: 245000, due: 27000 },
];

const quickLinks = [
  { label: 'Add Student', href: '/dashboard/students', icon: GraduationCap, color: '#3b82f6' },
  { label: 'Collect Fee', href: '/dashboard/fees', icon: CreditCard, color: '#10b981' },
  { label: 'Mark Attendance', href: '/dashboard/attendance', icon: UserCheck, color: '#f59e0b' },
  { label: 'Enter Marks', href: '/dashboard/exams', icon: BookOpen, color: '#8b5cf6' },
  { label: 'New Admission', href: '/dashboard/admissions', icon: Award, color: '#ec4899' },
  { label: 'Transport', href: '/dashboard/transport', icon: Bus, color: '#06b6d4' },
];

export default function DashboardPage() {
  const [stats, setStats] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [fees, setFees] = useState<any[]>([]);
  const [admissions, setAdmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    Promise.all([
      studentService.getAll().catch(() => ({ data: { data: [] } })),
      feeService.getAll().catch(() => ({ data: { data: [] } })),
      admissionService.getAll().catch(() => ({ data: { data: [] } })),
      analyticsService.getStats().catch(() => ({ data: { data: null } })),
    ]).then(([sRes, fRes, aRes, stRes]) => {
      setStudents(sRes.data.data || []);
      setFees(fRes.data.data || []);
      setAdmissions(aRes.data.data || []);
      setStats(stRes.data.data);
    }).finally(() => setLoading(false));
  }, []);

  const totalCollected = fees.filter((f: any) => f.status === 'paid').reduce((a: number, f: any) => a + f.amount, 0);
  const totalDue = fees.filter((f: any) => f.status === 'pending').reduce((a: number, f: any) => a + f.amount, 0);
  const paidCount = fees.filter((f: any) => f.status === 'paid').length;
  const pendingCount = fees.filter((f: any) => f.status === 'pending').length;

  const statCards = [
    { label: 'Total Students', value: students.length, icon: GraduationCap, iconBg: '#eff6ff', iconColor: '#3b82f6', change: '+12', up: true },
    { label: 'Fee Collected', value: formatCurrency(totalCollected), icon: CheckCircle2, iconBg: '#ecfdf5', iconColor: '#10b981', change: '+8%', up: true },
    { label: 'Outstanding Dues', value: formatCurrency(totalDue), icon: AlertCircle, iconBg: '#fef2f2', iconColor: '#ef4444', change: '-3%', up: false },
    { label: 'New Admissions', value: admissions.length, icon: Users, iconBg: '#f5f3ff', iconColor: '#8b5cf6', change: '+5', up: true },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
      {/* Welcome Banner */}
      <div style={{ background: 'linear-gradient(135deg, #0d1b2a 0%, #1e3a5f 100%)', borderRadius: '20px', padding: '28px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '20px', boxShadow: '0 8px 32px rgba(13,27,42,0.2)' }}>
        <div>
          <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: '12.5px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: '6px' }}>Good {new Date().getHours() < 12 ? 'Morning' : new Date().getHours() < 17 ? 'Afternoon' : 'Evening'}</p>
          <h2 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '24px', fontWeight: 800, color: '#fff', marginBottom: '8px' }}>School Management Suite</h2>
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '13.5px' }}>
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          {[{ v: students.length, l: 'Students' }, { v: paidCount, l: 'Paid Today' }, { v: pendingCount, l: 'Pending' }].map(s => (
            <div key={s.l} style={{ background: 'rgba(255,255,255,0.08)', borderRadius: '14px', padding: '14px 20px', textAlign: 'center', minWidth: '90px' }}>
              <p style={{ fontFamily: 'Outfit, sans-serif', fontSize: '22px', fontWeight: 800, color: '#d4af37' }}>{loading ? '—' : s.v}</p>
              <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)', fontWeight: 600, marginTop: '2px' }}>{s.l}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid-4">
        {statCards.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={s.label} className="stat-card animate-fade" style={{ animationDelay: `${i * 0.06}s` }}>
              <div className="stat-icon" style={{ background: s.iconBg }}>
                <Icon size={20} color={s.iconColor} />
              </div>
              <p className="stat-label">{s.label}</p>
              <p className="stat-value">{loading ? <span className="skeleton" style={{ display: 'block', height: '32px', width: '80px' }} /> : s.value}</p>
              <span className={`stat-change ${s.up ? 'up' : 'down'}`}>
                {s.up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                {s.change} this month
              </span>
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Quick Actions</h3>
          <span style={{ fontSize: '12px', color: '#94a3b8' }}>Common tasks at a glance</span>
        </div>
        <div style={{ padding: '20px 24px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '12px' }}>
          {quickLinks.map(q => {
            const Icon = q.icon;
            return (
              <Link key={q.href} href={q.href} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', padding: '18px 12px', borderRadius: '14px', border: '1.5px solid #f1f5f9', background: '#fafcff', transition: 'all 0.18s', textAlign: 'center', cursor: 'pointer' }}
                onMouseOver={e => { (e.currentTarget as HTMLElement).style.borderColor = q.color; (e.currentTarget as HTMLElement).style.background = `${q.color}08`; }}
                onMouseOut={e => { (e.currentTarget as HTMLElement).style.borderColor = '#f1f5f9'; (e.currentTarget as HTMLElement).style.background = '#fafcff'; }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: `${q.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon size={20} color={q.color} />
                </div>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#374151' }}>{q.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Charts Row */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '20px' }}>
        {/* Fee Chart */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Fee Collection Trend</h3>
            <div className="tabs">
              <button className="tab active">Monthly</button>
              <button className="tab">Yearly</button>
            </div>
          </div>
          <div style={{ padding: '20px 24px 24px' }}>
            {mounted && (
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={feeChartData}>
                  <defs>
                    <linearGradient id="cGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0d1b2a" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#0d1b2a" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="dGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.15} />
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={v => `₹${v/1000}k`} />
                  <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 8px 24px rgba(0,0,0,0.1)', fontSize: '12px' }} formatter={(v: any) => [formatCurrency(v)]} />
                  <Area type="monotone" dataKey="collected" name="Collected" stroke="#0d1b2a" strokeWidth={2.5} fill="url(#cGrad)" />
                  <Area type="monotone" dataKey="due" name="Dues" stroke="#ef4444" strokeWidth={2} fill="url(#dGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Recent Admissions */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Admissions</h3>
            <Link href="/dashboard/admissions" style={{ fontSize: '12px', color: '#d4af37', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '3px' }}>
              View all <ChevronRight size={13} />
            </Link>
          </div>
          <div style={{ padding: '8px 0' }}>
            {loading ? [1,2,3].map(i => (
              <div key={i} style={{ padding: '12px 20px', display: 'flex', gap: '12px', alignItems: 'center' }}>
                <div className="skeleton" style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div className="skeleton" style={{ height: 12, width: '70%', marginBottom: 5 }} />
                  <div className="skeleton" style={{ height: 10, width: '40%' }} />
                </div>
              </div>
            )) : admissions.slice(0, 6).map((a: any) => (
              <div key={a.id} style={{ padding: '10px 20px', display: 'flex', gap: '12px', alignItems: 'center', borderBottom: '1px solid #f8fafc', transition: 'background 0.15s' }}
                onMouseOver={e => (e.currentTarget as HTMLElement).style.background = '#f8fafc'}
                onMouseOut={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, color: '#d4af37', flexShrink: 0 }}>
                  {(a.firstName || 'A')[0]}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.firstName} {a.lastName}</p>
                  <p style={{ fontSize: '11px', color: '#94a3b8' }}>Class {a.classApplied}</p>
                </div>
                <span className={`badge ${a.status === 'Approved' ? 'badge-green' : a.status === 'Rejected' ? 'badge-red' : 'badge-yellow'}`} style={{ fontSize: '10.5px' }}>
                  {a.status || 'Pending'}
                </span>
              </div>
            ))}
            {!loading && admissions.length === 0 && (
              <div className="empty-state" style={{ padding: '32px' }}>
                <p style={{ fontSize: '13px', color: '#94a3b8' }}>No admissions yet</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Fee Transactions */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Recent Fee Transactions</h3>
          <Link href="/dashboard/fees" style={{ fontSize: '12px', color: '#d4af37', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '3px' }}>
            View all <ChevronRight size={13} />
          </Link>
        </div>
        <div className="table-wrapper" style={{ borderRadius: 0, border: 'none', boxShadow: 'none' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Fee Type</th>
                <th>Due Date</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? [1,2,3,4,5].map(i => (
                <tr key={i}>
                  {[1,2,3,4,5].map(j => <td key={j}><div className="skeleton" style={{ height: 12, width: `${60+j*10}px` }} /></td>)}
                </tr>
              )) : fees.slice(0, 8).map((f: any) => (
                <tr key={f.id}>
                  <td>
                    <strong>{f.student?.user?.name || 'N/A'}</strong>
                    <br />
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>#{f.student?.admissionNo}</span>
                  </td>
                  <td>{f.type}</td>
                  <td>{formatDate(f.dueDate)}</td>
                  <td><strong style={{ color: '#0d1b2a', fontFamily: 'Outfit, sans-serif' }}>{formatCurrency(f.amount)}</strong></td>
                  <td>
                    <span className={`badge ${f.status === 'paid' ? 'badge-green' : 'badge-yellow'}`}>
                      {f.status === 'paid' ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                      {f.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!loading && fees.length === 0 && (
                <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: '40px', fontStyle: 'italic' }}>No fee records found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
