'use client';
import { useEffect, useState } from 'react';
import { systemSettingsService } from '@/lib/api';
import { School, Info, RefreshCw } from 'lucide-react';

export default function SettingsPage() {
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await systemSettingsService.get();
      setSettings(res.data?.data || null);
    } catch {
      setError('Could not load system settings from the backend.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">School Settings</h1>
          <p className="section-subtitle">Read-only view of centralized backend settings</p>
        </div>
        <button className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>

      <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '14px 16px', fontSize: '13px', color: '#1e3a8a', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
        <Info size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
        <div>
          <strong>Single Settings Authority:</strong> School profile, branding, and policy configuration are edited through the unified Admin Settings screen (<code>/admin/settings</code>) in the main web portal. Local placeholder editing has been disabled so no unsaved changes appear successful.
        </div>
      </div>

      {loading && <div className="card" style={{ padding: '24px', color: '#64748b' }}>Loading current settings…</div>}
      {!loading && error && <div className="card" style={{ padding: '24px', color: '#b91c1c' }}>{error}</div>}
      {!loading && !error && settings && (
        <div className="card">
          <div className="card-header">
            <School size={16} color="#183451" />
            <h3 className="card-title">Active School Profile</h3>
          </div>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
              {[
                ['School Name', settings.schoolName],
                ['Registration No.', settings.registrationNo],
                ['Board Affiliation', settings.affiliation],
                ['Principal', settings.principalName],
                ['Established', settings.established],
                ['Primary Email', settings.primaryEmail],
                ['Phone', settings.phone],
                ['Address', settings.address],
                ['Website', settings.website],
              ].map(([label, val]) => (
                <div key={label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px 14px' }}>
                  <p style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', margin: 0 }}>{label}</p>
                  <p style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', margin: '4px 0 0' }}>{val || 'Pending school confirmation'}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
