"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X, AlertTriangle } from "lucide-react";

interface BannerNotice {
  id: string;
  title: string;
  category: string;
  actionLink?: string | null;
}

export default function NoticeBar() {
  const [urgent, setUrgent] = useState<BannerNotice | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/public/notices?category=urgent&limit=1")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : null))
      .then((json) => {
        if (!active) return;
        const item = (json?.items ?? [])[0];
        if (!item) return;
        try {
          if (window.sessionStorage.getItem(`dismiss_notice_${item.id}`) === "1") return;
        } catch {
          // Ignore storage access errors.
        }
        setUrgent(item);
      })
      .catch(() => {
        // Silent degrade when no urgent notice exists.
      });
    return () => {
      active = false;
    };
  }, []);

  if (!urgent || dismissed) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950"
    >
      <div className="flex min-w-0 items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <p className="truncate font-medium">
          {urgent.title}{" "}
          {urgent.actionLink && urgent.actionLink.startsWith("/") && (
            <Link href={urgent.actionLink} className="ml-1 underline font-semibold">
              Read more
            </Link>
          )}
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss urgent notice"
        onClick={() => {
          setDismissed(true);
          try {
            window.sessionStorage.setItem(`dismiss_notice_${urgent.id}`, "1");
          } catch {
            // Ignore storage access errors.
          }
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-amber-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
