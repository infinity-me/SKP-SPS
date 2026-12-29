"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface StockRow { itemId: string; sku: string; name: string; onHand: number; reserved: number; available: number; lowStock: boolean }
interface PoRow { id: string; po_no: string; status: string; committed_paise: number; recognised_paise: number }

export default function InventoryPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [balances, setBalances] = useState<StockRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/inventory", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Inventory or purchasing permission is required.", "इन्वेंटरी या ख़रीद अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setBalances(j.stockBalances ?? []);
      setPos(j.purchaseOrders ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Inventory, Purchasing & Assets"
      titleHi="इन्वेंटरी, ख़रीद व संपत्ति"
      subtitleEn="Append-only movement ledger, budget commitments, partial goods receipts, and asset custody."
      subtitleHi="स्टॉक गतिविधि लेज़र, बजट प्रतिबद्धता, आंशिक माल प्राप्ति व संपत्ति निगरानी।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Ledger-derived stock balances", "स्टॉक शेष")} ({balances.length})</h2>
          {balances.length === 0 ? <p className="text-sm text-slate-600">{t("No inventory items recorded yet.", "अभी कोई सामग्री दर्ज नहीं है।")}</p> : (
            <div className="divide-y divide-slate-200">
              {balances.map((b) => (
                <div key={b.itemId} className="py-2.5 flex justify-between text-sm">
                  <span className="font-bold text-[#183451]">{b.name} <span className="text-xs font-normal text-slate-500">({b.sku})</span></span>
                  <span className={b.lowStock ? "font-bold text-red-700" : "text-slate-700"}>{b.onHand} / {b.reserved} / {b.available}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Purchase orders", "ख़रीद ऑर्डर")} ({pos.length})</h2>
          {pos.length === 0 ? <p className="text-sm text-slate-600">{t("No purchase orders yet.", "अभी कोई ख़रीद ऑर्डर नहीं।")}</p> : (
            <div className="divide-y divide-slate-200">
              {pos.map((p) => (
                <div key={p.id} className="py-2.5 flex justify-between text-sm">
                  <span className="font-bold text-[#183451]">{p.po_no}</span>
                  <span className="text-xs text-slate-600">₹{(p.committed_paise / 100).toLocaleString("en-IN")} · {p.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
