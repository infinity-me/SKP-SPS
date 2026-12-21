"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Users, UserPlus, ShieldCheck, ArrowRightLeft, UploadCloud, FileSpreadsheet, ArrowLeft } from "lucide-react";

const TABS = [
  { href: "/staff/registry", label: "Directory · सूची", icon: Users, exact: true },
  { href: "/staff/registry/new", label: "Enrol · प्रवेश", icon: UserPlus },
  { href: "/staff/registry/guardians", label: "Guardians · अभिभावक", icon: ShieldCheck },
  { href: "/staff/registry/transitions", label: "Transitions · प्रोन्नति", icon: ArrowRightLeft },
  { href: "/staff/registry/imports", label: "Import · आयात", icon: UploadCloud },
  { href: "/staff/registry/reports", label: "Reports · रिपोर्ट", icon: FileSpreadsheet },
];

export default function RegistryLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link
                href="/admin/setup"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-primary px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
              >
                <ArrowLeft size={14} /> Admin
              </Link>
              <div>
                <h1 className="text-base sm:text-lg font-heading font-black text-primary leading-tight">
                  SKP Student Registry
                </h1>
                <p className="text-[11px] text-slate-500">
                  Canonical School OS 2.0 record · कोई स्वतः Auth खाता नहीं बनता
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">
              Private · No-Store
            </span>
          </div>

          <nav aria-label="Registry sections" className="flex gap-1 overflow-x-auto pb-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = t.exact
                ? pathname === t.href
                : pathname === t.href || pathname.startsWith(`${t.href}/`);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-xl text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 hover:text-primary"
                  }`}
                >
                  <Icon size={14} />
                  {t.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</main>
    </div>
  );
}
