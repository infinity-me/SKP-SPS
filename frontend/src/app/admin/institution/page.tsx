"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Save, AlertCircle, CheckCircle2, ShieldAlert, Lock } from "lucide-react";

interface PublicSettingsForm {
  school_name: string;
  short_name: string;
  domain: string;
  village: string;
  road: string;
  block_city: string;
  district: string;
  state: string;
  pin_code: string;
  country: string;
  phone: string;
  email: string;
  office_hours: string;
  principal_name: string;
  affiliation_code: string;
  academic_session: string;
  status: "draft" | "published";
}

interface Branch { id: string; code: string; name: string; is_default: boolean; status: string }
interface FeatureFlag { id: string; key: string; enabled: boolean; description: string | null }

const EMPTY_FORM: PublicSettingsForm = {
  school_name: "",
  short_name: "",
  domain: "",
  village: "",
  road: "",
  block_city: "",
  district: "",
  state: "",
  pin_code: "",
  country: "India",
  phone: "",
  email: "",
  office_hours: "",
  principal_name: "",
  affiliation_code: "",
  academic_session: "",
  status: "draft",
};

export default function AdminInstitutionPage() {
  const [form, setForm] = useState<PublicSettingsForm>(EMPTY_FORM);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [envAllowsDelivery, setEnvAllowsDelivery] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [success, setSuccess] = useState("");

  useEffect(() => {
    Promise.all([
      fetch("/api/v1/admin/institution", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/admin/settings-flags", { credentials: "same-origin", cache: "no-store" }),
    ])
      .then(async ([instRes, flagRes]) => {
        const inst = (await instRes.json().catch(() => null)) as {
          success?: boolean;
          code?: string;
          message?: string;
          school?: { name?: string | null } | null;
          publicSettings?: Partial<PublicSettingsForm> | null;
          branches?: Branch[];
        } | null;
        if (!instRes.ok || !inst?.success) {
          setError({ code: inst?.code, message: inst?.message || "Unable to load institution details." });
          return;
        }
        const p = inst.publicSettings;
        if (p) {
          setForm({
            school_name: p.school_name ?? "",
            short_name: p.short_name ?? "",
            domain: p.domain ?? "",
            village: p.village ?? "",
            road: p.road ?? "",
            block_city: p.block_city ?? "",
            district: p.district ?? "",
            state: p.state ?? "",
            pin_code: p.pin_code ?? "",
            country: p.country ?? "India",
            phone: p.phone ?? "",
            email: p.email ?? "",
            office_hours: p.office_hours ?? "",
            principal_name: p.principal_name ?? "",
            affiliation_code: p.affiliation_code ?? "",
            academic_session: p.academic_session ?? "",
            status: p.status === "published" ? "published" : "draft",
          });
        } else if (inst.school?.name) {
          const schoolName = inst.school.name;
          setForm((prev) => ({ ...prev, school_name: schoolName }));
        }
        setBranches(inst.branches ?? []);

        const fJson = (await flagRes.json().catch(() => null)) as {
          success?: boolean;
          featureFlags?: FeatureFlag[];
          externalDeliveryAllowedByEnv?: boolean;
        } | null;
        if (flagRes.ok && fJson?.success) {
          setFlags(fJson.featureFlags ?? []);
          setEnvAllowsDelivery(Boolean(fJson.externalDeliveryAllowedByEnv));
        }
      })
      .catch(() => setError({ message: "Network error loading institution configuration." }))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess("");
    try {
      const res = await fetch("/api/v1/admin/institution", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          short_name: form.short_name || null,
          domain: form.domain || null,
          village: form.village || null,
          road: form.road || null,
          block_city: form.block_city || null,
          district: form.district || null,
          state: form.state || null,
          pin_code: form.pin_code || null,
          phone: form.phone || null,
          email: form.email || null,
          office_hours: form.office_hours || null,
          principal_name: form.principal_name || null,
          affiliation_code: form.affiliation_code || null,
          academic_session: form.academic_session || null,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        message?: string;
        publicSettings?: { status: string };
      } | null;
      if (!res.ok || !json?.success || !json.publicSettings) {
        setError({ code: json?.code, message: json?.message || "Failed to save institution profile." });
        return;
      }
      setSuccess(`Institution settings saved (${json.publicSettings.status}) and recorded in append-only audit log.`);
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (flag: FeatureFlag) => {
    setError(null);
    setSuccess("");
    const res = await fetch("/api/v1/admin/settings-flags", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: flag.key, enabled: !flag.enabled }),
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      code?: string;
      message?: string;
      featureFlag?: FeatureFlag;
    } | null;
    if (!res.ok || !json?.success || !json.featureFlag) {
      setError({ code: json?.code, message: json?.message || "Could not toggle flag." });
      return;
    }
    const updatedFlag = json.featureFlag;
    setFlags((prev) => prev.map((f) => (f.key === flag.key ? updatedFlag : f)));
    setSuccess(`Feature flag "${flag.key}" updated.`);
  };

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading institution profile…</div>;
  if (error?.code === "MFA_AAL2_REQUIRED" || error?.code === "AUTH_REQUIRED" || error?.code === "FORBIDDEN") {
    return (
      <div className="max-w-2xl bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <ShieldAlert size={20} className="shrink-0 mt-0.5" />
          <p>{error.message}</p>
        </div>
        {error.code === "MFA_AAL2_REQUIRED" && (
          <Link href="/auth/mfa?next=/admin/institution" className="inline-flex px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            Complete Authenticator Verification
          </Link>
        )}
      </div>
    );
  }

  const field = (label: string, key: keyof PublicSettingsForm, placeholder = "", type = "text") => (
    <div className="space-y-1">
      <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{label}</label>
      <input
        type={type}
        value={String(form[key] ?? "")}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        placeholder={placeholder}
        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-primary outline-none focus:ring-2 focus:ring-primary/10"
      />
    </div>
  );

  return (
    <div className="space-y-8 pb-16">
      <div>
        <h1 className="text-2xl font-heading font-black text-primary tracking-tight flex items-center gap-2">
          <Building2 size={24} className="text-gold-500" /> Institution Profile
        </h1>
        <p className="text-sm text-slate-500">Draft vs. published public details. Optional unconfirmed fields stay blank until verified.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
          <AlertCircle size={16} /> {error.message}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-sm">
          <CheckCircle2 size={16} /> {success}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {field("School Name *", "school_name", "SKP Sainik Public School")}
          {field("Short Name", "short_name", "SKP SPS")}
          {field("Domain", "domain", "skpsps.in")}
          {field("Village", "village", "Manihari")}
          {field("Road", "road", "Deoria Road")}
          {field("Block / City", "block_city", "Salempur")}
          {field("District", "district", "Deoria")}
          {field("State", "state", "Uttar Pradesh")}
          {field("PIN Code", "pin_code", "274509")}
          {field("Country", "country", "India")}
          {field("Official Phone (optional)", "phone", "Leave blank until confirmed")}
          {field("Official Email (optional)", "email", "Leave blank until confirmed", "email")}
          {field("Office Hours (optional)", "office_hours", "Leave blank until confirmed")}
          {field("Principal Name (optional)", "principal_name", "Leave blank until confirmed")}
          {field("Affiliation Code (optional)", "affiliation_code", "Leave blank until confirmed")}
          {field("Academic Session Label (optional)", "academic_session", "e.g., 2026-27")}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-bold text-primary">Publication state:</span>
            <select
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value === "published" ? "published" : "draft" }))}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-primary"
            >
              <option value="draft">Draft (hidden from public site)</option>
              <option value="published">Published (live on public site)</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-50"
          >
            <Save size={15} /> {saving ? "Saving…" : "Save Institution Profile"}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
          <h2 className="text-lg font-heading font-bold text-primary">Branches</h2>
          {branches.length === 0 ? (
            <p className="text-sm text-slate-500">No branches configured yet.</p>
          ) : (
            <div className="space-y-2">
              {branches.map((b) => (
                <div key={b.id} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold text-primary">{b.name}</p>
                    <p className="text-xs text-slate-500 font-mono">{b.code}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700">{b.is_default ? "Primary" : b.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-heading font-bold text-primary">Feature Flags</h2>
            {!envAllowsDelivery && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-1 rounded-full">
                <Lock size={11} /> External delivery locked
              </span>
            )}
          </div>
          {flags.length === 0 ? (
            <p className="text-sm text-slate-500">No feature flags loaded (apply institution bootstrap).</p>
          ) : (
            <div className="space-y-2">
              {flags.map((f) => (
                <div key={f.key} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono font-bold text-primary">{f.key}</p>
                    <p className="text-[11px] text-slate-500">{f.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFlag(f)}
                    className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                      f.enabled ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {f.enabled ? "ON" : "OFF"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
