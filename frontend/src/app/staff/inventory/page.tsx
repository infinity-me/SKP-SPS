"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface NamedRef { id: string; code?: string; name: string }
interface BudgetRef { id: string; budget_head: string; label: string; allocated_paise: number }
interface ItemRow { id: string; sku: string; name: string; item_kind: string; reorder_level: number }
interface StockBal { itemId: string; sku: string; name: string; available: number; reserved: number; reorderLevel: number; lowStock: boolean }
interface AssetRow { id: string; asset_tag: string; item_name?: string; location_name?: string; custodian_name?: string; status: string }
interface ReqRow { id: string; req_no: string; purpose: string; estimated_paise: number; status: string }
interface PoRow { id: string; po_no: string; supplier_name?: string; budget_id?: string | null; committed_paise: number; recognised_paise: number; released_commitment_paise: number; status: string }
interface PoLineRow { id: string; po_id: string; item_name?: string; ordered_qty: number; accepted_qty: number; unit_price_paise: number }
interface InvRow { id: string; invoice_no: string; supplier_name?: string; amount_paise: number; status: string }
interface VoucherRef { id: string; voucher_no: string; payee_name: string; amount_paise: number; status: string }

const inr = (p: number) => `₹${(Number(p || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

export default function InventoryPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [locations, setLocations] = useState<NamedRef[]>([]);
  const [suppliers, setSuppliers] = useState<NamedRef[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [balances, setBalances] = useState<StockBal[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [reqs, setReqs] = useState<ReqRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [poLines, setPoLines] = useState<PoLineRow[]>([]);
  const [invs, setInvs] = useState<InvRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRef[]>([]);
  const [budgets, setBudgets] = useState<BudgetRef[]>([]);

  const [locName, setLocName] = useState("");
  const [supName, setSupName] = useState("");
  const [itName, setItName] = useState("");
  const [mvItem, setMvItem] = useState("");
  const [mvLoc, setMvLoc] = useState("");
  const [mvType, setMvType] = useState("opening");
  const [mvQty, setMvQty] = useState("10");
  const [reqPurpose, setReqPurpose] = useState("");
  const [reqEst, setReqEst] = useState("1000");
  const [poSup, setPoSup] = useState("");
  const [poBudget, setPoBudget] = useState("");
  const [poItem, setPoItem] = useState("");
  const [poQty, setPoQty] = useState("5");
  const [poPrice, setPoPrice] = useState("200");
  const [grLine, setGrLine] = useState("");
  const [grLoc, setGrLoc] = useState("");
  const [grDeliv, setGrDeliv] = useState("3");
  const [grRej, setGrRej] = useState("0");
  const [viSup, setViSup] = useState("");
  const [viPo, setViPo] = useState("");
  const [viNo, setViNo] = useState("");
  const [viAmt, setViAmt] = useState("600");
  const [matchVoucher, setMatchVoucher] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/inventory", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Inventory access denied.", "इन्वेंटरी पहुँच अस्वीकृत।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setLocations(j.locations ?? []);
      setSuppliers(j.suppliers ?? []);
      setItems(j.items ?? []);
      setBalances(j.stockBalances ?? []);
      setAssets(j.assets ?? []);
      setReqs(j.requisitions ?? []);
      setPos(j.purchaseOrders ?? []);
      setPoLines(j.poLines ?? []);
      setInvs(j.vendorInvoices ?? []);
      setVouchers(j.vouchers ?? []);
      setBudgets(j.budgets ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/inventory", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Inventory action failed.", "इन्वेंटरी कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Inventory, Purchasing & Assets"
      titleHi="इन्वेंटरी, ख़रीद और संपत्ति"
      subtitleEn="Ledger-backed stock balances, separate purchase approvals, partial goods receipts, and vendor invoice matching."
      subtitleHi="लेजर आधारित स्टॉक, अलग ख़रीद स्वीकृति, आंशिक माल प्राप्ति और विक्रेता बिल मिलान।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_location", name: locName }, t("Store room added.", "भंडार जोड़ा गया।")).then((ok) => ok && setLocName("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 flex gap-2 items-center min-w-0">
          <input required value={locName} onChange={(e) => setLocName(e.target.value)} placeholder={t("New store location", "नया भंडार स्थान")} className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] shrink-0 px-3 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Add", "जोड़ें")}</button>
        </form>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_supplier", name: supName }, t("Supplier added.", "विक्रेता जोड़ा गया।")).then((ok) => ok && setSupName("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 flex gap-2 items-center min-w-0">
          <input required value={supName} onChange={(e) => setSupName(e.target.value)} placeholder={t("New supplier name", "नया विक्रेता")} className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] shrink-0 px-3 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Add", "जोड़ें")}</button>
        </form>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_item", name: itName, itemKind: "consumable" }, t("Item added.", "वस्तु जोड़ी गई।")).then((ok) => ok && setItName("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 flex gap-2 items-center min-w-0">
          <input required value={itName} onChange={(e) => setItName(e.target.value)} placeholder={t("New item name", "नई वस्तु")} className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] shrink-0 px-3 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Add", "जोड़ें")}</button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[#183451]">
            <tr>
              <th className="px-4 py-3">{t("Code", "कोड")}</th>
              <th className="px-4 py-3">{t("Item", "वस्तु")}</th>
              <th className="px-4 py-3">{t("Available", "उपलब्ध")}</th>
              <th className="px-4 py-3">{t("Reserved", "आरक्षित")}</th>
              <th className="px-4 py-3">{t("Alert", "अलर्ट")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {balances.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No stock items yet.", "अभी कोई वस्तु नहीं।")}</td></tr>
            ) : balances.map((b) => (
              <tr key={b.itemId}>
                <td className="px-4 py-3 font-mono text-xs">{b.sku}</td>
                <td className="px-4 py-3 font-medium">{b.name}</td>
                <td className="px-4 py-3 font-semibold">{b.available}</td>
                <td className="px-4 py-3">{b.reserved}</td>
                <td className="px-4 py-3">{b.lowStock ? <span className="text-xs font-bold text-amber-800">{t("Low stock", "कम स्टॉक")}</span> : t("OK", "ठीक")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "record_movement", itemId: mvItem, locationId: mvLoc, movementType: mvType, qty: Number(mvQty) }, t("Stock movement posted.", "स्टॉक लेनदेन दर्ज।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Record stock movement", "स्टॉक लेनदेन दर्ज करें")}</h2>
          <div className="grid grid-cols-2 gap-2">
            <select required value={mvItem} onChange={(e) => setMvItem(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Item", "वस्तु")}</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
            <select required value={mvLoc} onChange={(e) => setMvLoc(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Location", "स्थान")}</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select value={mvType} onChange={(e) => setMvType(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="opening">{t("Opening balance", "प्रारंभिक स्टॉक")}</option>
              <option value="receipt">{t("Receipt", "प्राप्ति")}</option>
              <option value="issue">{t("Issue", "वितरण")}</option>
              <option value="adjustment">{t("Adjustment (approval perm)", "समायोजन")}</option>
            </select>
            <input type="number" required value={mvQty} onChange={(e) => setMvQty(e.target.value)} aria-label={t("Quantity", "मात्रा")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          </div>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Record movement", "दर्ज करें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_requisition", purpose: reqPurpose, estimatedPaise: Math.round(Number(reqEst) * 100) }, t("Requisition submitted.", "माँग पत्र भेजा गया।")).then((ok) => ok && setReqPurpose("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Purchase requisition", "ख़रीद माँग पत्र")}</h2>
          <input required value={reqPurpose} onChange={(e) => setReqPurpose(e.target.value)} placeholder={t("Purpose", "उद्देश्य")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input type="number" min={0} value={reqEst} onChange={(e) => setReqEst(e.target.value)} aria-label={t("Estimated INR", "अनुमानित ₹")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Submit requisition", "भेजें")}</button>
        </form>
      </div>

      {reqs.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Requisitions", "माँग पत्र सूची")}</h2>
          {reqs.map((rq) => (
            <div key={rq.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-sm">
              <span><strong>{rq.req_no}</strong> · {rq.purpose} · {inr(rq.estimated_paise)} ({rq.status})</span>
              {rq.status === "submitted" && (
                <div className="space-x-2">
                  <button type="button" onClick={() => void post({ action: "approve_requisition", requisitionId: rq.id, decision: "approved" }, t("Requisition approved.", "माँग पत्र स्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve", "स्वीकृत")}</button>
                  <button type="button" onClick={() => void post({ action: "approve_requisition", requisitionId: rq.id, decision: "rejected" }, t("Requisition rejected.", "अस्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Reject", "अस्वीकृत")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_po", supplierId: poSup, budgetId: poBudget || undefined, lines: [{ itemId: poItem, orderedQty: Number(poQty), unitPricePaise: Math.round(Number(poPrice) * 100) }] }, t("Purchase order drafted.", "ख़रीद आदेश तैयार।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Create purchase order", "ख़रीद आदेश बनाएँ")}</h2>
          <select required value={poSup} onChange={(e) => setPoSup(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Supplier", "विक्रेता")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={poBudget} onChange={(e) => setPoBudget(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Optional budget head", "वैकल्पिक बजट")}</option>
            {budgets.map((b) => <option key={b.id} value={b.id}>{b.label} ({inr(b.allocated_paise)})</option>)}
          </select>
          <select required value={poItem} onChange={(e) => setPoItem(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Item", "वस्तु")}</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={1} value={poQty} onChange={(e) => setPoQty(e.target.value)} aria-label={t("Ordered qty", "मात्रा")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
            <input type="number" min={0} value={poPrice} onChange={(e) => setPoPrice(e.target.value)} aria-label={t("Unit price INR", "दर ₹")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          </div>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Create PO", "आदेश बनाएँ")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => {
          e.preventDefault();
          const line = poLines.find((pl) => pl.id === grLine);
          if (!line) return;
          void post({ action: "receive_goods", poId: line.po_id, poLineId: line.id, locationId: grLoc, deliveredQty: Number(grDeliv), rejectedQty: Number(grRej) }, t("Goods receipt saved.", "माल प्राप्ति दर्ज।"));
        }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Receive goods (partial / rejected)", "माल प्राप्ति")}</h2>
          <select required value={grLine} onChange={(e) => setGrLine(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Choose PO line", "PO लाइन चुनें")}</option>
            {poLines.map((pl) => <option key={pl.id} value={pl.id}>{pl.item_name} ({pl.accepted_qty}/{pl.ordered_qty})</option>)}
          </select>
          <select required value={grLoc} onChange={(e) => setGrLoc(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Receiving location", "स्थान")}</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={0} value={grDeliv} onChange={(e) => setGrDeliv(e.target.value)} aria-label={t("Delivered qty", "प्राप्त")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
            <input type="number" min={0} value={grRej} onChange={(e) => setGrRej(e.target.value)} aria-label={t("Rejected qty", "अस्वीकृत")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          </div>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold">{t("Record receipt", "प्राप्ति दर्ज")}</button>
        </form>
      </div>

      {pos.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Purchase orders", "ख़रीद आदेश सूची")}</h2>
          {pos.map((po) => {
            const openCommit = Math.max(0, Number(po.committed_paise) - Number(po.recognised_paise) - Number(po.released_commitment_paise));
            return (
              <div key={po.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-sm">
                <span><strong>{po.po_no}</strong> · {po.supplier_name} · {inr(po.committed_paise)} · Rec: {inr(po.recognised_paise)} · Open: {inr(openCommit)} ({po.status})</span>
                <div className="flex flex-wrap gap-2">
                  {po.status === "draft" && <button type="button" onClick={() => void post({ action: "approve_po", poId: po.id, decision: "open" }, t("PO approved.", "PO स्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve PO", "स्वीकृत")}</button>}
                  {["open", "partial_received", "received"].includes(po.status) && openCommit > 0 && (
                    <button type="button" onClick={() => void post({ action: "release_po_commitment", poId: po.id, amountPaise: openCommit }, t("Remaining commitment released.", "शेष प्रतिबद्धता मुक्त की गई।"))} className="min-h-[36px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">{t("Release open commitment", "शेष राशि मुक्त करें")}</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#183451]">{t("Vendor invoices & voucher match", "विक्रेता बिल मिलान")}</h2>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "record_vendor_invoice", supplierId: viSup, poId: viPo || undefined, invoiceNo: viNo, amountPaise: Math.round(Number(viAmt) * 100) }, t("Vendor invoice entered.", "बिल दर्ज।")).then((ok) => ok && setViNo("")); }} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <select required value={viSup} onChange={(e) => setViSup(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs">
            <option value="">{t("Supplier", "विक्रेता")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={viPo} onChange={(e) => setViPo(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs">
            <option value="">{t("Optional PO", "PO चुनें")}</option>
            {pos.map((p) => <option key={p.id} value={p.id}>{p.po_no}</option>)}
          </select>
          <input required value={viNo} onChange={(e) => setViNo(e.target.value)} placeholder={t("Invoice no.", "बिल नं.")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs" />
          <input type="number" min={0} value={viAmt} onChange={(e) => setViAmt(e.target.value)} aria-label={t("Amount INR", "राशि ₹")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs" />
          <button type="submit" className="min-h-[42px] rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Add invoice", "बिल जोड़ें")}</button>
        </form>
        {invs.map((vi) => (
          <div key={vi.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-xs">
            <span><strong>{vi.invoice_no}</strong> · {vi.supplier_name} · {inr(vi.amount_paise)} ({vi.status})</span>
            {vi.status === "pending_match" && (
              <div className="flex gap-2">
                <select value={matchVoucher[vi.id] || ""} onChange={(e) => setMatchVoucher((p) => ({ ...p, [vi.id]: e.target.value }))} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2">
                  <option value="">{t("Optional voucher", "वाउचर चुनें")}</option>
                  {vouchers.map((vc) => <option key={vc.id} value={vc.id}>{vc.voucher_no}</option>)}
                </select>
                <button type="button" onClick={() => void post({ action: "match_invoice_voucher", invoiceId: vi.id, voucherId: matchVoucher[vi.id] || undefined }, t("Invoice matched.", "बिल मिलान पूर्ण।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white font-bold">{t("Match", "मिलान")}</button>
              </div>
            )}
          </div>
        ))}
        {assets.length > 0 && <p className="text-xs text-slate-500 pt-2">{t(`Tracked assets: ${assets.length}`, `पंजीकृत संपत्तियाँ: ${assets.length}`)}</p>}
      </div>
    </DepartmentWorkspace>
  );
}
