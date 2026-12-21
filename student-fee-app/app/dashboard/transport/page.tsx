'use client';
import { Bus, MapPin, Users, Plus, X, Edit2, Trash2, Search } from 'lucide-react';
import { useState } from 'react';

const SAMPLE_ROUTES = [
  { id:1, name:'Route A – North Zone', stops:'City Center, Main Market, Gandhi Nagar, School', vehicle:'Bus MH-12-AB-1234', students:28, fee:800 },
  { id:2, name:'Route B – South Zone', stops:'Railway Station, Vijay Nagar, Civil Lines, School', vehicle:'Bus MH-12-CD-5678', students:34, fee:900 },
  { id:3, name:'Route C – East Zone', stops:'Industrial Area, Sector 5, Sector 12, School', vehicle:'Van MH-12-EF-9012', students:15, fee:700 },
];

export default function TransportPage() {
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>
      <div className="section-header">
        <div>
          <h1 className="section-title">Transport Management</h1>
          <p className="section-subtitle">Scheduled for Phase 7 (Department Portals)</p>
        </div>
      </div>
      <div className="card" style={{ padding:'28px', textAlign:'center', color:'#475569' }}>
        <Bus size={36} style={{ margin:'0 auto 12px', color:'#94a3b8' }} />
        <h3 style={{ margin:'0 0 8px', color:'#0f172a' }}>Not Connected to Database Yet</h3>
        <p style={{ margin:0, fontSize:'14px' }}>
          Sample route records have been removed to prevent confusion with live school data. Transport routes, vehicles, drivers, and boarding rosters will launch after the Supabase transport schema is enabled in Phase 7.
        </p>
      </div>
    </div>
  );
}
