"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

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

export default function StorePage() {
  const [items, setItems] = useState<StoreItem[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [catR, ordR] = await Promise.all([
        fetch("/api/v1/public/directory?kind=store"),
        fetch("/api/v1/store/orders", { credentials: "same-origin" }),
      ]);
      const catJ = catR.ok ? await (catR.json() as Promise<any>) : { items: [] };
      setItems(catJ.items ?? []);
      if (ordR.ok) {
        setSignedIn(true);
        const ordJ = await (ordR.json() as Promise<any>);
        setOrders(ordJ.orders ?? []);
      } else {
        setSignedIn(false);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const reserve = async (productId: string) => {
    setMsg(null);
    const key = `ord-${productId}-${Date.now()}`;
    const res = await fetch("/api/v1/store/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ idempotencyKey: key, items: [{ productId, qty: 1 }] }),
    });
    const json = await (res.json() as Promise<any>);
    setMsg(json.message || json.note || (res.ok ? "Item reserved." : "Could not reserve."));
    if (res.ok) load();
  };

  const cancel = async (orderId: string) => {
    const res = await fetch("/api/v1/store/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ orderId }),
    });
    const json = await (res.json() as Promise<any>);
    setMsg(res.ok ? "Reservation cancelled and stock returned." : json.message || "Could not cancel.");
    if (res.ok) load();
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">Stationery Store</h1>
            <p className="mt-2 text-slate-600">
              Stationery reservations are completely separate from tuition fees. Pay at the school counter on pickup.
            </p>
          </div>
          {!signedIn && (
            <Link href="/login?next=%2Fstore" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
              Sign in to reserve
            </Link>
          )}
        </div>

        {msg && <p className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm">{msg}</p>}

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading store catalogue...</div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No stationery items are published online right now.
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
                  <p className="text-xs text-slate-500">{item.availableQty > 0 ? `${item.availableQty} available` : "Out of stock"}</p>
                </div>
                {signedIn && (
                  <button
                    type="button"
                    disabled={item.availableQty <= 0}
                    onClick={() => reserve(item.id)}
                    className="mt-4 min-h-[44px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    Reserve 1
                  </button>
                )}
              </article>
            ))}
          </div>
        )}

        {signedIn && orders.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 font-heading text-lg font-bold text-[#183451]">My Reservations</h2>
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
                      Cancel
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
