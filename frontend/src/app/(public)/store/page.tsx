"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface StoreItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  description: string | null;
  unitPricePaise: number;
  availableQty: number;
}

interface OrderRow {
  id: string;
  order_ref: string;
  status: string;
  total_paise: number;
  created_at: string;
}

function makeKey(productId: string): string {
  const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `ord-${productId.slice(0, 8)}-${rand}`;
}

export default function StorePage() {
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [items, setItems] = useState<StoreItem[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  // One stable idempotency key per product attempt; reset ONLY after a confirmed reservation.
  const [attemptKeys, setAttemptKeys] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    setLoadErr(false);
    try {
      const [catR, ordR] = await Promise.all([
        fetch("/api/v1/public/directory?kind=store"),
        fetch("/api/v1/store/orders", { credentials: "same-origin" }),
      ]);
      if (!catR.ok) {
        setLoadErr(true);
        setItems([]);
      } else {
        const catJ = (await catR.json()) as { items?: StoreItem[] };
        setItems(catJ.items ?? []);
      }
      if (ordR.ok) {
        setSignedIn(true);
        const ordJ = (await ordR.json()) as { orders?: OrderRow[] };
        setOrders(ordJ.orders ?? []);
      } else {
        setSignedIn(false);
      }
    } catch {
      setLoadErr(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const reserve = async (productId: string) => {
    setMsg(null);
    const key = attemptKeys[productId] || makeKey(productId);
    if (!attemptKeys[productId]) {
      setAttemptKeys((prev) => ({ ...prev, [productId]: key }));
    }
    try {
      const res = await fetch("/api/v1/store/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ idempotencyKey: key, items: [{ productId, qty: 1 }] }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; note?: string };
      if (!res.ok) {
        setMsg({ tone: "err", text: json.message || (hi ? "आरक्षण नहीं हो सका।" : "Could not reserve.") });
        return;
      }
      setAttemptKeys((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      setMsg({ tone: "ok", text: json.note || (hi ? "वस्तु आरक्षित की गई।" : "Item reserved.") });
      await load();
    } catch {
      setMsg({ tone: "err", text: hi ? "नेटवर्क त्रुटि — पुनः प्रयास दोहरा ऑर्डर नहीं बनाएगा।" : "Network issue — retrying will not create a duplicate reservation." });
    }
  };

  const cancel = async (orderId: string) => {
    setMsg(null);
    const res = await fetch("/api/v1/store/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ orderId }),
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    setMsg({
      tone: res.ok ? "ok" : "err",
      text: res.ok
        ? hi ? "आरक्षण रद्द कर दिया गया और स्टॉक वापस जोड़ा गया।" : "Reservation cancelled and stock returned."
        : json.message || (hi ? "रद्द नहीं हो सका।" : "Could not cancel."),
    });
    if (res.ok) await load();
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "स्टेशनरी स्टोर" : "Stationery Store"}</h1>
            <p className="mt-2 text-slate-600">
              {hi
                ? "स्टेशनरी आरक्षण शिक्षण शुल्क से पूरी तरह अलग है। विद्यालय काउंटर पर लेते समय भुगतान करें।"
                : "Stationery reservations are completely separate from tuition fees. Pay at the school counter on pickup."}
            </p>
          </div>
          {!signedIn && (
            <Link href="/login?next=%2Fstore" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
              {hi ? "आरक्षण के लिए साइन इन करें" : "Sign in to reserve"}
            </Link>
          )}
        </div>

        {msg && (
          <p role="alert" className={`rounded-lg border px-4 py-3 text-sm ${msg.tone === "err" ? "border-red-200 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-950"}`}>
            {msg.text}
          </p>
        )}

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "स्टोर सूची लोड हो रही है..." : "Loading store catalogue..."}
          </div>
        ) : loadErr ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            {hi ? "स्टोर सूची लोड नहीं हो सकी।" : "Could not load the store catalogue right now."}
            <button type="button" onClick={load} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "अभी कोई स्टेशनरी सामग्री ऑनलाइन प्रकाशित नहीं है।" : "No stationery items are published online right now."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <article key={item.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
                <div>
                  <p className="text-xs uppercase text-slate-500">{item.category}</p>
                  <h2 className="mt-1 font-heading text-lg font-bold text-[#183451]">{item.name}</h2>
                  {item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}
                  <p className="mt-3 text-lg font-bold text-[#172b40]">₹{(item.unitPricePaise / 100).toLocaleString("en-IN")}</p>
                  <p className="text-xs text-slate-500">
                    {item.availableQty > 0
                      ? hi ? `${item.availableQty} उपलब्ध` : `${item.availableQty} available`
                      : hi ? "स्टॉक समाप्त" : "Out of stock"}
                  </p>
                </div>
                {signedIn && (
                  <button
                    type="button"
                    disabled={item.availableQty <= 0}
                    onClick={() => reserve(item.id)}
                    className="mt-4 min-h-[44px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    {hi ? "1 आरक्षित करें" : "Reserve 1"}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}

        {signedIn && orders.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 font-heading text-lg font-bold text-[#183451]">{hi ? "मेरे आरक्षण" : "My Reservations"}</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <span className="font-mono font-semibold">{o.order_ref}</span>
                    <span className="ml-3">₹{(o.total_paise / 100).toLocaleString("en-IN")}</span>
                    <span className="ml-3 capitalize text-slate-600">{o.status}</span>
                  </div>
                  {o.status === "reserved" && (
                    <button type="button" onClick={() => cancel(o.id)} className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700">
                      {hi ? "रद्द करें" : "Cancel"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
