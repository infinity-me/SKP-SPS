"use client";

import { FormEvent, useEffect, useState } from "react";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";
import { formatIstDisplay } from "@/lib/cms/ist";

type OpsTab = "enquiries" | "hr" | "alumni" | "store";

interface StoreProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  description: string | null;
  unit_price_paise: number;
  stock_qty: number;
  reserved_qty: number;
  status: "draft" | "published" | "archived";
  version: number;
}

interface StoreOrder {
  id: string;
  order_ref: string;
  status: "reserved" | "fulfilled" | "cancelled";
  total_paise: number;
  note: string | null;
  created_at: string;
  fulfilled_at: string | null;
  cancelled_at: string | null;
}

interface StoreOrderItem {
  order_id: string;
  product_id: string;
  qty: number;
  unit_price_paise: number;
}

export default function StaffOperationsPage() {
  const [tab, setTab] = useState<OpsTab>("enquiries");
  const [enquiries, setEnquiries] = useState<Array<Record<string, unknown>>>([]);
  const [slots, setSlots] = useState<Array<Record<string, unknown>>>([]);
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [vacancies, setVacancies] = useState<Array<Record<string, unknown>>>([]);
  const [jobApps, setJobApps] = useState<Array<Record<string, unknown>>>([]);
  const [canManageHr, setCanManageHr] = useState(false);
  const [alumni, setAlumni] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [orderItems, setOrderItems] = useState<StoreOrderItem[]>([]);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  // Visit slot form
  const [slotDate, setSlotDate] = useState("");
  const [slotStart, setSlotStart] = useState("10:00");
  const [slotEnd, setSlotEnd] = useState("10:30");
  const [slotCap, setSlotCap] = useState(2);

  // Vacancy form
  const [vacTitle, setVacTitle] = useState("");
  const [vacDept, setVacDept] = useState("Academics");
  const [vacDesc, setVacDesc] = useState("");
  const [vacQual, setVacQual] = useState("");
  const [vacClose, setVacClose] = useState("");

  // Store product form
  const [pSku, setPSku] = useState("");
  const [pName, setPName] = useState("");
  const [pCat, setPCat] = useState("stationery");
  const [pDesc, setPDesc] = useState("");
  const [pPrice, setPPrice] = useState(50);
  const [pStock, setPStock] = useState(10);
  const [pStatus, setPStatus] = useState<"draft" | "published" | "archived">("draft");
  const [editingProd, setEditingProd] = useState<StoreProduct | null>(null);
  const [orderLookup, setOrderLookup] = useState("");

  // HR note map
  const [hrNoteMap, setHrNoteMap] = useState<Record<string, string>>({});

  const load = async (q: OpsTab) => {
    setLoading(true);
    try {
      const url = q === "store" ? "/api/v1/staff/store" : `/api/v1/staff/operations?queue=${q}`;
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        setNotice({ tone: "bad", text: j.message || "You do not have access to this department queue." });
        return;
      }
      const j = (await res.json()) as Record<string, unknown>;
      if (q === "enquiries") {
        setEnquiries((j.enquiries as Array<Record<string, unknown>>) ?? []);
        setSlots((j.slots as Array<Record<string, unknown>>) ?? []);
        setBookings((j.bookings as Array<Record<string, unknown>>) ?? []);
      } else if (q === "hr") {
        setVacancies((j.vacancies as Array<Record<string, unknown>>) ?? []);
        setJobApps((j.applications as Array<Record<string, unknown>>) ?? []);
        setCanManageHr(Boolean(j.canManageHr));
      } else if (q === "alumni") {
        setAlumni((j.items as Array<Record<string, unknown>>) ?? []);
      } else {
        setProducts((j.products as StoreProduct[]) ?? []);
        setOrders((j.orders as StoreOrder[]) ?? []);
        setOrderItems((j.orderItems as StoreOrderItem[]) ?? []);
      }
    } catch {
      setNotice({ tone: "bad", text: "Network problem while loading this queue." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setNotice(null);
    load(tab);
  }, [tab]);

  const addSlot = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/v1/staff/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind: "visit_slot", slot_date: slotDate, starts_at: slotStart, ends_at: slotEnd, capacity: Number(slotCap) }),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (res.ok) {
      setNotice({ tone: "good", text: "Campus visit slot published." });
      await load("enquiries");
    } else {
      setNotice({ tone: "bad", text: j.message || "Could not add visit slot." });
    }
  };

  const addVacancy = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/v1/staff/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        kind: "vacancy",
        title: vacTitle,
        department: vacDept,
        description: vacDesc,
        qualifications: vacQual || null,
        closes_on: vacClose || null,
        status: "open",
      }),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (res.ok) {
      setVacTitle("");
      setVacDesc("");
      setVacQual("");
      setVacClose("");
      setNotice({ tone: "good", text: "Vacancy published on /careers." });
      await load("hr");
    } else {
      setNotice({ tone: "bad", text: j.message || "Could not create vacancy." });
    }
  };

  const patchStatus = async (kind: string, id: string, extra: Record<string, unknown>) => {
    setNotice(null);
    const res = await fetch("/api/v1/staff/operations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind, id, ...extra }),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (res.ok) {
      setNotice({ tone: "good", text: "Record updated." });
      await load(tab);
    } else {
      setNotice({ tone: "bad", text: j.message || "Could not update item." });
    }
  };

  const openResume = async (appId: string) => {
    setNotice(null);
    const res = await fetch(`/api/v1/public/job-resume?id=${encodeURIComponent(appId)}`, { credentials: "same-origin" });
    const j = (await res.json().catch(() => ({}))) as { signedUrl?: string; message?: string };
    if (res.ok && j.signedUrl) window.open(j.signedUrl, "_blank", "noopener,noreferrer");
    else setNotice({ tone: "bad", text: j.message || "Could not open résumé." });
  };

  const saveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const body = editingProd
      ? {
          kind: "product",
          id: editingProd.id,
          name: pName,
          category: pCat,
          description: pDesc || null,
          unitPricePaise: Math.round(Number(pPrice) * 100),
          stockQty: Number(pStock),
          status: pStatus,
          expectedVersion: editingProd.version,
        }
      : {
          sku: pSku,
          name: pName,
          category: pCat,
          description: pDesc,
          unitPricePaise: Math.round(Number(pPrice) * 100),
          stockQty: Number(pStock),
          status: pStatus,
        };
    const res = await fetch("/api/v1/staff/store", {
      method: editingProd ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) {
      setNotice({ tone: "bad", text: j.message || "Could not save store item." });
      return;
    }
    setNotice({ tone: "good", text: editingProd ? "Store item updated." : "Store item added." });
    setEditingProd(null);
    setPSku("");
    setPName("");
    setPDesc("");
    setPPrice(50);
    setPStock(10);
    setPStatus("draft");
    await load("store");
  };

  const actOrder = async (orderId: string, action: "fulfil" | "cancel") => {
    setNotice(null);
    const res = await fetch("/api/v1/staff/store", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind: "order", id: orderId, action }),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not update order." });
    else {
      setNotice({ tone: "good", text: action === "fulfil" ? "Order marked fulfilled and stock deducted." : "Order cancelled and reserved stock released." });
      await load("store");
    }
  };

  const prodName = (id: string) => products.find((p) => p.id === id)?.name ?? "Item";
  const filteredOrders = orderLookup.trim()
    ? orders.filter((o) => o.order_ref.toLowerCase().includes(orderLookup.trim().toLowerCase()))
    : orders;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations, HR &amp; Stationery Store"
        description="Manage front-desk enquiries, campus visit slots, alumni consent, HR-restricted job applications, and stationery counter stock/orders."
      />
      <div className="flex flex-wrap gap-2">
        {(["enquiries", "hr", "alumni", "store"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold capitalize ${tab === t ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}
          >
            {t === "hr" ? "Careers & HR" : t === "store" ? "Stationery Store" : t}
          </button>
        ))}
      </div>
      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading queue...</div>
      ) : tab === "enquiries" ? (
        <div className="space-y-6">
          <form onSubmit={addSlot} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap gap-3 items-end">
            <label className="text-sm font-medium">Visit date<input type="date" required value={slotDate} onChange={(e) => setSlotDate(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <label className="text-sm font-medium">Start<input type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <label className="text-sm font-medium">End<input type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <label className="text-sm font-medium">Capacity<input type="number" min={1} max={50} value={slotCap} onChange={(e) => setSlotCap(Number(e.target.value))} className="mt-1 block min-h-[40px] w-24 rounded-lg border px-3" /></label>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">Add slot</button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Enquiries ({enquiries.length})</h2>
            {enquiries.length === 0 ? <p className="text-sm text-slate-500">No enquiries yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {enquiries.map((e) => (
                  <li key={String(e.id)} className="flex flex-wrap justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold">{String(e.name)} ({String(e.reference_code)}) · {String(e.phone)}</p>
                      <p className="text-slate-600">{String(e.message)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs capitalize text-slate-500">{String(e.status).replace("_", " ")}</span>
                      {e.status === "new" && (
                        <button type="button" onClick={() => patchStatus("enquiry", String(e.id), { status: "in_progress" })} className="rounded border px-3 py-1 text-xs font-semibold">Start</button>
                      )}
                      {e.status !== "closed" && (
                        <button type="button" onClick={() => patchStatus("enquiry", String(e.id), { status: "closed" })} className="rounded border px-3 py-1 text-xs font-semibold">Mark closed</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-semibold text-[#183451]">Visit slots ({slots.length}) &amp; bookings ({bookings.length})</h2>
            {slots.length > 0 && (
              <ul className="divide-y divide-slate-100 text-sm">
                {slots.map((s) => (
                  <li key={String(s.id)} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {String(s.slot_date)} · {String(s.starts_at).slice(0, 5)}–{String(s.ends_at).slice(0, 5)} · {String(s.booked_count)}/{String(s.capacity)} booked ({String(s.status)})
                    </span>
                    <button
                      type="button"
                      onClick={() => patchStatus("visit_slot", String(s.id), { status: s.status === "open" ? "closed" : "open" })}
                      className="rounded border px-2.5 py-1 text-xs font-semibold"
                    >
                      {s.status === "open" ? "Close slot" : "Reopen"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {bookings.length === 0 ? <p className="text-sm text-slate-500">No visit bookings yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {bookings.map((b) => (
                  <li key={String(b.id)} className="py-2">{String(b.reference_code)} — {String(b.visitor_name)} ({String(b.contact_phone)}) · {String(b.status)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : tab === "hr" ? (
        <div className="space-y-6">
          {canManageHr && (
            <form onSubmit={addVacancy} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="font-semibold text-[#183451]">Post open vacancy (MFA required)</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input required placeholder="Job title" value={vacTitle} onChange={(e) => setVacTitle(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
                <input required placeholder="Department" value={vacDept} onChange={(e) => setVacDept(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
                <input type="date" aria-label="Closes on" value={vacClose} onChange={(e) => setVacClose(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
              </div>
              <input placeholder="Qualifications (optional)" value={vacQual} onChange={(e) => setVacQual(e.target.value)} className="min-h-[40px] w-full rounded-lg border px-3 text-sm" />
              <textarea required rows={2} placeholder="Role summary" value={vacDesc} onChange={(e) => setVacDesc(e.target.value)} className="w-full rounded-lg border p-3 text-sm" />
              <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">Publish vacancy</button>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Vacancies ({vacancies.length})</h2>
            {vacancies.length === 0 ? <p className="text-sm text-slate-500">No vacancies created yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {vacancies.map((v) => (
                  <li key={String(v.id)} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span><strong>{String(v.title)}</strong> · {String(v.department)} · <span className="capitalize">{String(v.status)}</span></span>
                    {canManageHr && (
                      <button
                        type="button"
                        onClick={() => patchStatus("vacancy", String(v.id), { status: v.status === "open" ? "closed" : "open" })}
                        className="rounded border px-3 py-1 text-xs font-semibold"
                      >
                        {v.status === "open" ? "Close vacancy" : "Reopen"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Job Applications ({jobApps.length})</h2>
            {jobApps.length === 0 ? <p className="text-sm text-slate-500">No job applications received yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm space-y-2">
                {jobApps.map((a) => {
                  const id = String(a.id);
                  return (
                    <li key={id} className="pt-3 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{String(a.applicant_name)} ({String(a.reference_code)})</p>
                          <p className="text-xs text-slate-600">{String(a.contact_phone)} · {String(a.contact_email || "No email")} · <span className="capitalize font-semibold">{String(a.status).replace("_", " ")}</span></p>
                          {Boolean(a.summary) && <p className="mt-1 text-xs text-slate-700">{String(a.summary)}</p>}
                        </div>
                        {Boolean(a.resume_object_key) && (
                          <button type="button" onClick={() => openResume(id)} className="rounded border border-[#183451] px-3 py-1 text-xs font-semibold text-[#183451]">
                            View résumé (60s)
                          </button>
                        )}
                      </div>
                      {canManageHr && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            placeholder="Private HR note..."
                            value={hrNoteMap[id] ?? String(a.internal_note ?? "")}
                            onChange={(e) => setHrNoteMap((prev) => ({ ...prev, [id]: e.target.value }))}
                            className="min-h-[32px] min-w-[180px] flex-1 rounded border px-2 text-xs"
                          />
                          {(["under_review", "interview", "offered", "declined", "withdrawn"] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => patchStatus("job_application", id, { status: st, note: hrNoteMap[id] })}
                              className="rounded border px-2.5 py-1 text-[11px] font-semibold capitalize"
                            >
                              {st.replace("_", " ")}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : tab === "alumni" ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-semibold text-[#183451]">Alumni registrations ({alumni.length})</h2>
          {alumni.length === 0 ? <p className="text-sm text-slate-500">No alumni registrations yet.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {alumni.map((a) => (
                <li key={String(a.id)} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-semibold">{String(a.full_name)} · Batch {String(a.graduation_year)}</p>
                    <p className="text-xs text-slate-600">Status: <span className="capitalize">{String(a.status)}</span> · Public consent: {a.consent_public_listing ? "Yes" : "No"}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => patchStatus("alumni", String(a.id), { status: "approved" })} className="rounded border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">Approve</button>
                    <button type="button" onClick={() => patchStatus("alumni", String(a.id), { status: "rejected" })} className="rounded border border-red-300 px-3 py-1 text-xs font-semibold text-red-700">Reject</button>
                    <button type="button" onClick={() => patchStatus("alumni", String(a.id), { status: "withdrawn", consent_public_listing: false })} className="rounded border px-3 py-1 text-xs font-semibold">Withdraw consent</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={saveProduct} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-[#183451]">{editingProd ? `Edit item (${editingProd.sku})` : "Add stationery item (MFA required)"}</h2>
              {editingProd && (
                <button type="button" onClick={() => { setEditingProd(null); setPSku(""); setPName(""); setPDesc(""); }} className="text-xs underline">Cancel edit</button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {!editingProd && (
                <input required placeholder="SKU (e.g. NB-A4)" value={pSku} onChange={(e) => setPSku(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm font-mono" />
              )}
              <input required placeholder="Item name" value={pName} onChange={(e) => setPName(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
              <input placeholder="Category" value={pCat} onChange={(e) => setPCat(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
              <select value={pStatus} onChange={(e) => setPStatus(e.target.value as "draft" | "published" | "archived")} className="min-h-[40px] rounded-lg border bg-white px-2 text-sm">
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
              <label className="text-xs font-medium">Price (INR)<input type="number" min={0} step="0.01" value={pPrice} onChange={(e) => setPPrice(Number(e.target.value))} className="mt-1 block min-h-[38px] w-full rounded-lg border px-2 text-sm" /></label>
              <label className="text-xs font-medium">Stock qty<input type="number" min={0} value={pStock} onChange={(e) => setPStock(Number(e.target.value))} className="mt-1 block min-h-[38px] w-full rounded-lg border px-2 text-sm" /></label>
              <input placeholder="Short description (optional)" value={pDesc} onChange={(e) => setPDesc(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm sm:col-span-2" />
            </div>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">
              {editingProd ? "Save changes" : "Add item"}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Catalogue ({products.length})</h2>
            {products.length === 0 ? <p className="text-sm text-slate-500">No stationery items yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {products.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <span className="font-mono text-xs text-slate-500">{p.sku}</span>{" "}
                      <strong>{p.name}</strong> · ₹{(p.unit_price_paise / 100).toLocaleString("en-IN")} · Stock: {p.stock_qty} (reserved: {p.reserved_qty}) · <span className="capitalize">{p.status}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProd(p);
                        setPSku(p.sku);
                        setPName(p.name);
                        setPCat(p.category);
                        setPDesc(p.description ?? "");
                        setPPrice(p.unit_price_paise / 100);
                        setPStock(p.stock_qty);
                        setPStatus(p.status);
                      }}
                      className="rounded border px-3 py-1 text-xs font-semibold"
                    >
                      Edit
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-[#183451]">Reservations &amp; Pickup Orders ({orders.length})</h2>
              <input placeholder="Lookup order ref (ORD-...)" value={orderLookup} onChange={(e) => setOrderLookup(e.target.value)} className="min-h-[36px] rounded-lg border px-3 text-sm font-mono" />
            </div>
            {filteredOrders.length === 0 ? <p className="text-sm text-slate-500">No matching reservations.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {filteredOrders.map((o) => {
                  const lines = orderItems.filter((li) => li.order_id === o.id);
                  return (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <p className="font-semibold">
                          <span className="font-mono">{o.order_ref}</span> · ₹{(o.total_paise / 100).toLocaleString("en-IN")} · <span className="capitalize">{o.status}</span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {lines.map((l) => `${l.qty}× ${prodName(l.product_id)}`).join(", ") || "Items recorded"} · {formatIstDisplay(o.created_at)}
                        </p>
                      </div>
                      {o.status === "reserved" && (
                        <div className="flex gap-2">
                          <button type="button" onClick={() => actOrder(o.id, "fulfil")} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">Mark fulfilled</button>
                          <button type="button" onClick={() => actOrder(o.id, "cancel")} className="rounded border border-red-300 px-3 py-1 text-xs font-semibold text-red-700">Cancel &amp; release</button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
