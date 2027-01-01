"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { PREVIEW_UNAVAILABLE_COPY } from "@/lib/preview-policy";

interface FeePlan { id: string; label: string; effective_from: string | null; effective_until: string | null }
interface FeeItem { fee_plan_id: string; fee_head: string; frequency: string; amount_paise: number; due_note: string | null }

export default function FeesPage() {
  const { informationalPreview } = usePublicCapabilities();
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [plans, setPlans] = useState<FeePlan[]>([]);
  const [items, setItems] = useState<FeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  const load = () => {
    setLoading(true);
    setError(false);
    setReloadTick((n) => n + 1);
  };

  useEffect(() => {
    let active = true;
    fetch("/api/v1/public/directory?kind=fees")
      .then((res) => (res.ok ? (res.json() as Promise<{ plans?: FeePlan[]; items?: FeeItem[] }>) : Promise.reject()))
      .then((json) => {
        if (active) {
          setPlans(json.plans ?? []);
          setItems(json.items ?? []);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "प्रकाशित शुल्क संरचना" : "Published Fee Structure"}</h1>
            <p className="mt-2 text-slate-600">
              {hi
                ? "यहाँ केवल स्वीकृत कक्षा-वार शुल्क विवरण दिखाया गया है। व्यक्तिगत छात्र बकाया केवल साइन-इन के बाद दिखता है।"
                : "Only approved class-wise fee schedules are shown here. Individual student dues are strictly private after sign-in."}
            </p>
          </div>
          {!informationalPreview && (
            <Link href="/pay-fees" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
              {hi ? "शुल्क भुगतान जानकारी" : "Fee Payment Info"}
            </Link>
          )}
        </div>

        {informationalPreview && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            {hi ? PREVIEW_UNAVAILABLE_COPY.feesPayHint.hi : PREVIEW_UNAVAILABLE_COPY.feesPayHint.en}
          </p>
        )}

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{hi ? "शुल्क सूची लोड हो रही है..." : "Loading fee schedules..."}</div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            {hi ? "अभी शुल्क सूची लोड नहीं हो सकी।" : "Could not load fee schedules right now."}
            <button type="button" onClick={load} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi
              ? "वर्तमान में कोई शुल्क सूची ऑनलाइन प्रकाशित नहीं है। कृपया विद्यालय कार्यालय से संपर्क करें।"
              : "No approved fee schedules are published online yet. Please contact the school office for current session fees."}
          </div>
        ) : (
          <div className="space-y-5">
            {plans.map((plan) => {
              const planItems = items.filter((i) => i.fee_plan_id === plan.id);
              return (
                <section key={plan.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 bg-[#f3f6fa] px-5 py-3">
                    <h2 className="font-heading text-lg font-bold text-[#183451]">{plan.label}</h2>
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-100 text-slate-600">
                      <tr>
                        <th className="px-5 py-2.5 font-semibold">{hi ? "शुल्क मद" : "Fee head"}</th>
                        <th className="px-5 py-2.5 font-semibold">{hi ? "आवृत्ति" : "Frequency"}</th>
                        <th className="px-5 py-2.5 text-right font-semibold">{hi ? "राशि (INR)" : "Amount (INR)"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {planItems.map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-5 py-3 font-medium">
                            {it.fee_head}
                            {it.due_note && <span className="block text-xs text-slate-500">{it.due_note}</span>}
                          </td>
                          <td className="px-5 py-3 capitalize">{it.frequency.replace("_", " ")}</td>
                          <td className="px-5 py-3 text-right font-semibold">
                            ₹{(it.amount_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
