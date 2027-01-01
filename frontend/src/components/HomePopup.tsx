"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { isPreviewAllowedHref } from "@/lib/preview-policy";

interface Campaign {
  id: string;
  kind: string;
  title: string;
  body: string;
  cta_label?: string | null;
  cta_link?: string | null;
  dismiss_key: string;
  frequency_hours: number;
}

export default function HomePopup() {
  const { informationalPreview } = usePublicCapabilities();
  const [campaign, setCampaign] = useState<Campaign | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/public/home")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : null))
      .then((json) => {
        if (!active) return;
        const pop = (json?.campaigns ?? []).find((c: Campaign) => c.kind === "popup");
        if (!pop) return;
        try {
          const last = Number(window.localStorage.getItem(`skp_popup_${pop.dismiss_key}`) || "0");
          const waitMs = Math.max(1, pop.frequency_hours || 24) * 60 * 60 * 1000;
          if (last && Date.now() - last < waitMs) return;
        } catch {
          // Ignore storage access errors.
        }
        setCampaign(pop);
      })
      .catch(() => {
        // Silent degrade.
      });
    return () => {
      active = false;
    };
  }, []);

  if (!campaign) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(`skp_popup_${campaign.dismiss_key}`, String(Date.now()));
    } catch {
      // Ignore storage access errors.
    }
    setCampaign(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="skp-campaign-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#183451]/60 p-4"
    >
      <div className="relative w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close announcement"
          className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <h2 id="skp-campaign-title" className="pr-10 font-heading text-xl font-bold text-[#183451]">
          {campaign.title}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-700">{campaign.body}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          {campaign.cta_label &&
            campaign.cta_link &&
            campaign.cta_link.startsWith("/") &&
            (!informationalPreview || isPreviewAllowedHref(campaign.cta_link)) && (
            <Link
              href={campaign.cta_link}
              onClick={dismiss}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white hover:bg-[#10263d]"
            >
              {campaign.cta_label}
            </Link>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
