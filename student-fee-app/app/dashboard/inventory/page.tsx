'use client';
import { Package } from 'lucide-react';

export default function InventoryPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Inventory</h1>
          <p className="section-subtitle">Scheduled for Phase 7 (Department Portals)</p>
        </div>
      </div>
      <div className="card" style={{ padding: '28px', textAlign: 'center', color: '#475569' }}>
        <Package size={36} style={{ margin: '0 auto 12px', color: '#94a3b8' }} />
        <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>Not Connected to Database Yet</h3>
        <p style={{ margin: 0, fontSize: '14px' }}>
          Sample stock items have been removed so demo counts are never mistaken for live inventory. Requisitions, stock ledger, and vendor tracking arrive in Phase 7.
        </p>
      </div>
    </div>
  );
}
