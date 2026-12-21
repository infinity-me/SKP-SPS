'use client';
import { useState, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { authService } from '@/lib/api';
import {
  LayoutDashboard, GraduationCap, CreditCard, BookOpen,
  Calendar, Users, FileText, BarChart3, Settings, LogOut,
  ChevronRight, Bell, Menu, X, Bus, UserCheck, ClipboardList,
  Award, Package, DollarSign, Megaphone, Search, Printer, Upload
} from 'lucide-react';

const NAV = [
  {
    group: 'Overview',
    items: [
      { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
      { label: 'Analytics', href: '/dashboard/analytics', icon: BarChart3 },
    ]
  },
  {
    group: 'Academics',
    items: [
      { label: 'Students', href: '/dashboard/students', icon: GraduationCap },
      { label: 'Attendance', href: '/dashboard/attendance', icon: UserCheck },
      { label: 'Exams & Results', href: '/dashboard/exams', icon: BookOpen },
    ]
  },
  {
    group: 'Finance',
    items: [
      { label: 'Fee Collection', href: '/dashboard/fees?tab=collect', icon: CreditCard },
      { label: 'Fee Structure', href: '/dashboard/fees?tab=structure', icon: DollarSign },
      { label: 'Dues & Reports', href: '/dashboard/fees?tab=records', icon: FileText },
    ]
  },
  {
    group: 'Operations',
    items: [
      { label: 'Admissions', href: '/dashboard/admissions', icon: ClipboardList },
      { label: 'Staff', href: '/dashboard/staff', icon: Users },
    ]
  },
  {
    group: 'Records',
    items: [
      { label: 'Printables', href: '/dashboard/printables', icon: Printer },
      { label: 'Notices', href: '/dashboard/notices', icon: Megaphone },
      { label: 'Calendar', href: '/dashboard/calendar', icon: Calendar },
    ]
  },
  {
    group: 'System',
    items: [
      { label: 'Import Data', href: '/dashboard/import', icon: Upload },
      { label: 'Settings', href: '/dashboard/settings', icon: Settings },
    ]
  }
];

export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);

  useEffect(() => { setUser(authService.getUser()); }, []);

  const searchParams = useSearchParams();

  const isActive = (href: string) => {
    const [hrefPath, hrefQuery] = href.split('?');
    if (!pathname.startsWith(hrefPath === '/dashboard' ? hrefPath : hrefPath)) return false;
    if (hrefPath === '/dashboard' && pathname !== '/dashboard') return false;
    if (hrefQuery) {
      const tab = new URLSearchParams(hrefQuery).get('tab');
      return tab ? searchParams.get('tab') === tab : true;
    }
    return hrefPath === '/dashboard' ? pathname === hrefPath : pathname.startsWith(hrefPath);
  };

  const handleLogout = () => {
    if (confirm('Sign out of SKP Suite?')) authService.logout();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {open && <div className="backdrop show" onClick={onClose} style={{ display: 'block' }} />}

      <aside className={`sidebar ${open ? 'open' : ''}`}>
        {/* Logo */}
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">S</div>
          <div className="sidebar-logo-text">
            <h2>SKP Suite</h2>
            <span>School Management</span>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon" style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.4)', display: 'none' }} id="sidebar-close-btn">
            <X size={18} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="sidebar-nav">
          {NAV.map(group => (
            <div key={group.group}>
              <p className="sidebar-group-label">{group.group}</p>
              {group.items.map(item => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link key={item.href} href={item.href} onClick={onClose}
                    className={`sidebar-link ${active ? 'active' : ''}`}>
                    <Icon size={17} className="icon" />
                    {item.label}
                    {active && <ChevronRight size={13} style={{ marginLeft: 'auto', opacity: 0.6 }} />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="sidebar-footer">
          {user && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', marginBottom: '6px' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'linear-gradient(135deg,#d4af37,#b8960a)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, color: '#0d1b2a', flexShrink: 0 }}>
                {(user.name || 'A')[0].toUpperCase()}
              </div>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: '13px', fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</p>
                <p style={{ fontSize: '10.5px', color: 'rgba(255,255,255,0.4)', textTransform: 'capitalize' }}>{user.role}</p>
              </div>
            </div>
          )}
          <button onClick={handleLogout} className="sidebar-link" style={{ width: '100%', border: 'none', background: 'transparent', color: 'rgba(239,68,68,0.75)', cursor: 'pointer' }}>
            <LogOut size={17} className="icon" /> Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}
