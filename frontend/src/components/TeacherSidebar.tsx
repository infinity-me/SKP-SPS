"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Calendar,
  Users,
  CheckSquare,
  BookOpen,
  Award,
  BarChart3,
  MessageSquare,
  UserCheck,
  LogOut,
  Menu,
  X,
} from "lucide-react";

const teacherMenuItems = [
  { name: "Today", href: "/teacher", icon: LayoutDashboard },
  { name: "Schedule", href: "/teacher/schedule", icon: Calendar },
  { name: "Students", href: "/teacher/students", icon: Users },
  { name: "Attendance", href: "/teacher/attendance", icon: CheckSquare },
  { name: "Learning", href: "/teacher/learning", icon: BookOpen },
  { name: "Results", href: "/teacher/results", icon: Award },
  { name: "Analytics", href: "/teacher/analytics", icon: BarChart3 },
  { name: "Notices & PTM", href: "/teacher/notice", icon: MessageSquare },
  { name: "Availability & Leave", href: "/teacher/self", icon: UserCheck },
];

export default function TeacherSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const handleSignOut = async () => {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {}
    sessionStorage.clear();
    router.push("/login");
  };

  const navContent = (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#183451] flex items-center justify-center text-[#D4AF37] font-black text-sm">
            T
          </div>
          <div>
            <h2 className="font-heading font-bold text-[#183451] text-sm leading-none">Teacher Hub</h2>
            <p className="text-[11px] text-slate-500 mt-1">Assigned Classes</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X size={18} />
        </button>
      </div>

      <nav aria-label="Teacher navigation" className="flex-1 overflow-y-auto p-3 space-y-1">
        {teacherMenuItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                "min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-sm font-semibold",
                active
                  ? "bg-[#183451] text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-[#183451]"
              )}
            >
              <Icon size={18} className={active ? "text-[#D4AF37]" : "text-slate-400"} />
              <span>{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-100 space-y-1">
        <Link
          href="/dashboard"
          className="min-h-[44px] flex items-center gap-3 px-3.5 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 rounded-xl"
        >
          Switch workspace
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 text-sm font-bold text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-xl transition-colors"
        >
          <LogOut size={18} />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="lg:hidden fixed top-3 left-3 z-50 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white border border-slate-200 shadow-sm text-[#183451]"
        aria-label="Open teacher navigation"
      >
        <Menu size={20} />
      </button>

      {open && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/40"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "w-64 h-screen bg-white border-r border-slate-200 fixed left-0 top-0 z-50 transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {navContent}
      </aside>
    </>
  );
}
