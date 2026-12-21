'use client';
import { Award } from 'lucide-react';

export default function CertificatesPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Certificates</h1>
          <p className="section-subtitle">Scheduled for Phase 7 (Serialised Issue & Verification)</p>
        </div>
      </div>
      <div className="card" style={{ padding: '28px', textAlign: 'center', color: '#475569' }}>
        <Award size={36} style={{ margin: '0 auto 12px', color: '#94a3b8' }} />
        <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>Not Connected to Certificate Ledger Yet</h3>
        <p style={{ margin: 0, fontSize: '14px' }}>
          Unwired Download/Print controls have been disabled until serialised certificate approval, revocation, and PDF snapshots are implemented in Phase 7.
        </p>
      </div>
    </div>
  );
}
