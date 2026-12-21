"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { broadcastAuthStateChange, subscribeAuthStateChange } from "@/lib/auth/notify-tabs";

export default function DashboardSessionActions() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return subscribeAuthStateChange((ev) => {
      if (ev === "logout") {
        router.replace("/login?reason=session_expired");
      } else {
        router.refresh();
      }
    });
  }, [router]);

  const handleLogout = async (scope: "local" | "global") => {
    const label =
      scope === "global"
        ? "Sign out of ALL devices and revoke active sessions?"
        : "Sign out of this device?";
    if (!window.confirm(label)) return;
    setBusy(true);
    try {
      await fetch(`/api/v1/auth/logout?scope=${scope}`, {
        method: "POST",
        credentials: "same-origin",
      });
      broadcastAuthStateChange("logout");
      router.replace("/login");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href="/auth/activate"
        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
      >
        Change Password
      </Link>
      <Link
        href="/auth/mfa"
        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
      >
        MFA Settings
      </Link>
      <button
        type="button"
        disabled={busy}
        onClick={() => handleLogout("local")}
        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
      >
        Sign Out
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => handleLogout("global")}
        className="px-3 py-2 rounded-xl border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        Revoke All Devices
      </button>
    </div>
  );
}
