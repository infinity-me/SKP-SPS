'use client';
import { useState, useEffect, Suspense } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { authService } from '@/lib/api';
import { Menu, Bell, Search } from 'lucide-react';

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  '/dashboard': { title: 'Dashboard', subtitle: 'Overview of school operations' },
  '/dashboard/analytics': { title: 'Analytics', subtitle: 'Performance & financial metrics' },
  '/dashboard/students': { title: 'Students', subtitle: 'Manage student records' },
  '/dashboard/attendance': { title: 'Attendance', subtitle: 'Daily & monthly attendance tracking' },
  '/dashboard/exams': { title: 'Exams & Results', subtitle: 'Manage exams and mark entry' },
  '/dashboard/fees': { title: 'Fee Management', subtitle: 'Collection, structure & automation' },
  '/dashboard/fees?tab=collect': { title: 'Fee Collection', subtitle: 'Collect fees by student' },
  '/dashboard/fees?tab=structure': { title: 'Fee Structure', subtitle: 'Define class-wise fee heads' },
  '/dashboard/fees?tab=records': { title: 'Dues & Transactions', subtitle: 'Track and manage all fee records' },
  '/dashboard/admissions': { title: 'Admissions', subtitle: 'Manage enquiries and admissions' },
  '/dashboard/transport': { title: 'Transport', subtitle: 'Routes, vehicles and bus passes' },
  '/dashboard/staff': { title: 'Staff Management', subtitle: 'Teachers and support staff' },
  '/dashboard/certificates': { title: 'Certificates', subtitle: 'TC, character & merit certificates' },
  '/dashboard/notices': { title: 'Notices & Circulars', subtitle: 'Publish school announcements' },
  '/dashboard/calendar': { title: 'Academic Calendar', subtitle: 'Events and holidays' },
  '/dashboard/inventory': { title: 'Inventory', subtitle: 'Books, stationery and assets' },
  '/dashboard/printables': { title: 'Printables & Reports', subtitle: 'Marksheets, receipts, due notices & class sheets' },
  '/dashboard/import': { title: 'Data Import', subtitle: 'Import students from VIDYAOne or CSV file' },
  '/dashboard/settings': { title: 'Settings', subtitle: 'School configuration' },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState<any>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!authService.isLoggedIn()) {
      router.push('/login');
      return;
    }
    setUser(authService.getUser());
  }, [router]);

  const page = PAGE_TITLES[pathname] || { title: 'SKP Suite', subtitle: '' };

  return (
    <div className="layout">
      <Suspense fallback={null}>
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </Suspense>

      <div className="main-content">
        {/* Topbar */}
        <header className="topbar">
          <div className="topbar-left">
            <button className="hamburger-btn" onClick={() => setSidebarOpen(true)}>
              <Menu size={22} />
            </button>
            <div>
              <h1 className="topbar-title">{page.title}</h1>
              {page.subtitle && <p className="topbar-subtitle">{page.subtitle}</p>}
            </div>
          </div>

          <div className="topbar-right">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '7px 14px', fontSize: '13px', color: '#94a3b8', cursor: 'pointer' }}>
              <Search size={15} />
              <span style={{ display: 'none' }} className="search-text">Quick search...</span>
              <kbd style={{ background: '#e2e8f0', borderRadius: '5px', padding: '1px 5px', fontSize: '11px', color: '#64748b', marginLeft: '4px' }}>⌘K</kbd>
            </div>
            <button className="btn btn-ghost btn-icon" style={{ position: 'relative' }}>
              <Bell size={19} />
              <span style={{ position: 'absolute', top: '6px', right: '6px', width: '7px', height: '7px', background: '#d4af37', borderRadius: '50%' }} />
            </button>
            {user && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px', background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '10px' }}>
                <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'linear-gradient(135deg,#0d1b2a,#1e3a5f)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, color: '#d4af37', flexShrink: 0 }}>
                  {(user.name || 'A')[0]}
                </div>
                <div style={{ display: 'none' }}>
                  <p style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>{user.name}</p>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="page-container animate-fade">
          {children}
        </main>
      </div>

      <style>{`
        @media (min-width: 640px) { .search-text { display: inline !important; } }
        @media (min-width: 768px) { .topbar-right > div:last-child > div:last-child { display: flex !important; } }
      `}</style>
    </div>
  );
}
