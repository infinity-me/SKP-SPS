"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface LoginIdItem {
  id: string;
  profile_id: string;
  category: "student" | "staff";
  identifier_raw: string;
  source_kind: string;
  has_personal_email: boolean;
  status: "active" | "revoked";
  assigned_at: string;
  revoked_at?: string | null;
  profiles?: { display_name?: string; status?: string } | null;
}

interface ProfileOption {
  id: string;
  display_name: string;
  status: string;
}

interface AuditRow {
  id: string;
  action: string;
  entity_type?: string;
  entity_id?: string;
  reason?: string | null;
  created_at: string;
}

function sourceLabel(sourceKind: string, lang: "en" | "hi"): string {
  const map: Record<string, [string, string]> = {
    manual_school_id: ["Verified School ID", "सत्यापित विद्यालय आईडी"],
    student_admission_no: ["Student Admission Number", "छात्र प्रवेश संख्या"],
    student_sr_no: ["Student SR Number", "छात्र एस.आर. संख्या"],
    employee_no: ["Staff Employee Number", "स्टाफ़ कर्मचारी संख्या"],
  };
  return (map[sourceKind] ?? [sourceKind, sourceKind])[lang === "hi" ? 1 : 0];
}

function actionLabel(action: string, lang: "en" | "hi"): string {
  const map: Record<string, [string, string]> = {
    "auth.login_id_assigned": ["Login ID assigned", "लॉगिन आईडी आवंटित की गई"],
    "auth.login_id_revoked": ["Login ID suspended", "लॉगिन आईडी निलंबित की गई"],
    "auth.login_id_reactivated": ["Login ID reactivated", "लॉगिन आईडी पुनः सक्रिय की गई"],
    "auth.recovery_token_issued": ["One-time recovery code issued", "एक बार का रिकवरी कोड जारी किया गया"],
  };
  return (map[action] ?? ["Login ID updated", "लॉगिन आईडी अपडेट की गई"])[lang === "hi" ? 1 : 0];
}

export default function AdminLoginIdsPage() {
  const [lang, setLang] = useState<"en" | "hi">("en");
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);

  const [items, setItems] = useState<LoginIdItem[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [auditItems, setAuditItems] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"" | "student" | "staff">("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "revoked">("");
  const [actionReason, setActionReason] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [onceToken, setOnceToken] = useState("");
  const [form, setForm] = useState({
    profileId: "",
    category: "student" as "student" | "staff",
    identifier: "",
    sourceKind: "manual_school_id",
    sourceRecordId: "",
    hasPersonalEmail: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const qs = new URLSearchParams({ includeProfiles: "1" });
      if (searchQ.trim()) qs.set("q", searchQ.trim());
      if (categoryFilter) qs.set("category", categoryFilter);
      if (statusFilter) qs.set("status", statusFilter);

      const [res, audRes] = await Promise.all([
        fetch(`/api/v1/admin/login-identifiers?${qs.toString()}`, { cache: "no-store" }),
        fetch("/api/v1/admin/audit?limit=100", { cache: "no-store" }),
      ]);
      const json = (await res.json().catch(() => null)) as {
        items?: LoginIdItem[];
        profiles?: ProfileOption[];
        message?: string;
      } | null;
      if (!res.ok) setErr(json?.message || t("Could not load school login IDs.", "लॉगिन आईडी लोड नहीं हो सकीं।"));
      else {
        setItems(json?.items ?? []);
        if (Array.isArray(json?.profiles)) setProfiles(json.profiles);
      }

      if (audRes.ok) {
        const aj = (await audRes.json().catch(() => null)) as { items?: AuditRow[] } | null;
        setAuditItems((aj?.items ?? []).filter((r) => r.entity_type === "login_identifiers" || (r.action || "").startsWith("auth.login_id") || r.action === "auth.recovery_token_issued"));
      }
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter, searchQ, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const assign = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    setOnceToken("");
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "assign",
        profileId: form.profileId.trim(),
        category: form.category,
        identifier: form.identifier.trim(),
        sourceKind: form.sourceKind,
        sourceRecordId: form.sourceRecordId.trim() || null,
        hasPersonalEmail: form.hasPersonalEmail,
      }),
    });
    const json = (await res.json().catch(() => null)) as { message?: string } | null;
    if (!res.ok) setErr(json?.message || t("Assignment failed. Check for duplicate IDs or invalid format.", "आईडी आवंटन विफल रहा। डुप्लीकेट आईडी या प्रारूप जाँचें।"));
    else {
      setMsg(t("School login ID assigned and recorded in activity history. No role permissions were changed.", "लॉगिन आईडी आवंटित और ऑडिट में दर्ज हुई। कोई भूमिका अधिकार नहीं बदला गया।"));
      setForm({ ...form, identifier: "", sourceRecordId: "" });
      await load();
    }
  };

  const issueRecovery = async (identifierId: string) => {
    setErr("");
    setMsg("");
    setOnceToken("");
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "issue_recovery_token", identifierId, expiresInHours: 24 }),
    });
    const json = (await res.json().catch(() => null)) as { recoveryToken?: string; message?: string } | null;
    if (!res.ok || !json?.recoveryToken) setErr(json?.message || t("Could not issue recovery code.", "रिकवरी कोड जारी नहीं हो सका।"));
    else {
      setOnceToken(json.recoveryToken);
      setMsg(t("One-time recovery code created (valid 24 hours). Hand it privately in person only.", "एक बार का रिकवरी कोड बन गया (24 घंटे मान्य)। केवल व्यक्तिगत रूप से सौंपें।"));
      await load();
    }
  };

  const changeStatus = async (identifierId: string, action: "revoke" | "reactivate") => {
    const cleanReason = actionReason.trim() || (action === "revoke" ? "Suspended by school administrator" : "Reactivated by school administrator");
    if (cleanReason.length < 3) {
      setErr(t("Enter a short reason (at least 3 characters).", "कृपया कम से कम 3 अक्षरों का कारण दर्ज करें।"));
      return;
    }
    setErr("");
    setMsg("");
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, identifierId, reason: cleanReason }),
    });
    const json = (await res.json().catch(() => null)) as { message?: string } | null;
    if (!res.ok) setErr(json?.message || t("Status update failed.", "स्थिति अपडेट विफल रहा।"));
    else {
      setMsg(
        action === "revoke"
          ? t("Login ID suspended and audited.", "लॉगिन आईडी निलंबित और ऑडिट में दर्ज हुई।")
          : t("Login ID reactivated and audited.", "लॉगिन आईडी पुनः सक्रिय और ऑडिट में दर्ज हुई।")
      );
      setActionReason("");
      await load();
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-primary">
            {t("School Login IDs (Registration Number & Teacher ID)", "विद्यालय लॉगिन आईडी (पंजीकरण संख्या एवं शिक्षक आईडी)")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              "Link verified student and staff accounts to school-issued IDs without granting role permissions. Administrator accounts continue using Email + MFA separately.",
              "सत्यापित छात्र एवं स्टाफ़ खातों को विद्यालय आईडी से जोड़ें। इससे कोई भूमिका अधिकार नहीं बढ़ता। प्रशासक ईमेल + MFA से अलग लॉगिन करते हैं।"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            {lang === "en" ? "हिन्दी" : "English"}
          </button>
          <Link href="/admin/audit" className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-800 hover:bg-slate-200">
            {t("Full Activity History", "पूरा ऑडिट इतिहास")}
          </Link>
        </div>
      </div>

      {err && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">{err}</div>}
      {msg && <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700">{msg}</div>}
      {onceToken && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-1">
          <p className="text-xs font-bold text-amber-900">
            {t("One-Time Office Recovery Code (shown once only):", "एक बार का रिकवरी कोड (केवल अभी दिखाया गया):")}
          </p>
          <code className="block text-sm font-mono break-all text-slate-900">{onceToken}</code>
        </div>
      )}

      <form onSubmit={assign} className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="space-y-1 text-xs font-bold text-slate-700">
          {t("Category", "श्रेणी")}
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as "student" | "staff" })} className="w-full border rounded-lg px-3 py-2 text-sm">
            <option value="student">{t("Student (Registration Number)", "छात्र (पंजीकरण संख्या)")}</option>
            <option value="staff">{t("Staff / Teacher (Teacher ID)", "स्टाफ़ / शिक्षक (शिक्षक आईडी)")}</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          {t("Source Mapping", "स्रोत मिलान")}
          <select value={form.sourceKind} onChange={(e) => setForm({ ...form, sourceKind: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm">
            <option value="manual_school_id">{t("Verified School ID (Manual)", "सत्यापित विद्यालय आईडी (मैनुअल)")}</option>
            <option value="student_admission_no">{t("Student Admission Number", "छात्र प्रवेश संख्या")}</option>
            <option value="student_sr_no">{t("Student SR Number", "छात्र एस.आर. संख्या")}</option>
            <option value="employee_no">{t("Staff Employee Number", "स्टाफ़ कर्मचारी संख्या")}</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          {t("School-Issued ID (preserves leading zeros)", "विद्यालय आईडी (प्रारंभिक शून्य सुरक्षित)")}
          <input required type="text" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} placeholder="000123 / TCH-0042" className="w-full border rounded-lg px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          {t("Verified Account Profile ID (non-admin)", "सत्यापित खाता प्रोफ़ाइल आईडी (गैर-प्रशासक)")}
          {profiles.length > 0 ? (
            <select value={form.profileId} onChange={(e) => setForm({ ...form, profileId: e.target.value })} required className="w-full border rounded-lg px-3 py-2 text-sm">
              <option value="">{t("Select verified user...", "सत्यापित उपयोगकर्ता चुनें...")}</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.display_name} ({p.id.slice(0, 8)})</option>
              ))}
            </select>
          ) : (
            <input required type="text" value={form.profileId} onChange={(e) => setForm({ ...form, profileId: e.target.value })} placeholder={t("Account Reference ID", "खाता संदर्भ आईडी")} className="w-full border rounded-lg px-3 py-2 text-sm font-mono" />
          )}
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          {t("Linked Record ID (required for student/employee mapping)", "संबद्ध रिकॉर्ड आईडी")}
          <input type="text" value={form.sourceRecordId} onChange={(e) => setForm({ ...form, sourceRecordId: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm font-mono" />
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-5">
          <input type="checkbox" checked={form.hasPersonalEmail} onChange={(e) => setForm({ ...form, hasPersonalEmail: e.target.checked })} />
          {t("Account also has a personal recovery email", "खाते में व्यक्तिगत रिकवरी ईमेल भी है")}
        </label>
        <div className="md:col-span-2">
          <button type="submit" className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            {t("Assign Verified Login ID", "सत्यापित लॉगिन आईडी आवंटित करें")}
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="search"
            aria-label={t("Search login IDs or names", "लॉगिन आईडी या नाम खोजें")}
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={t("Search ID or name...", "आईडी या नाम खोजें...")}
            className="border rounded-lg px-3 py-2 text-sm md:col-span-2"
          />
          <select aria-label="Category filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as "" | "student" | "staff")} className="border rounded-lg px-3 py-2 text-sm">
            <option value="">{t("All categories", "सभी श्रेणियाँ")}</option>
            <option value="student">{t("Students", "छात्र")}</option>
            <option value="staff">{t("Staff / Teachers", "स्टाफ़ / शिक्षक")}</option>
          </select>
          <select aria-label="Status filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | "active" | "revoked")} className="border rounded-lg px-3 py-2 text-sm">
            <option value="">{t("All statuses", "सभी स्थितियाँ")}</option>
            <option value="active">{t("Active", "सक्रिय")}</option>
            <option value="revoked">{t("Suspended / Revoked", "निलंबित")}</option>
          </select>
        </div>
        <label className="block text-xs font-semibold text-slate-600">
          {t("Optional reason for suspend / reactivate:", "निलंबन / पुनः सक्रियण का कारण:")}
          <input
            type="text"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder={t("e.g. Lost card replaced / Verified at office", "जैसे कार्ड बदला / कार्यालय में सत्यापित")}
            className="mt-1 w-full md:w-96 border rounded-lg px-3 py-1.5 text-sm"
          />
        </label>

        <div className="overflow-x-auto">
          {loading ? (
            <p className="text-sm text-slate-500">{t("Loading...", "लोड हो रहा है...")}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No school login IDs match your filter.", "कोई लॉगिन आईडी नहीं मिली।")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b">
                  <th className="py-2 pr-3">{t("ID", "आईडी")}</th>
                  <th className="py-2 pr-3">{t("Name", "नाम")}</th>
                  <th className="py-2 pr-3">{t("Category", "श्रेणी")}</th>
                  <th className="py-2 pr-3">{t("Source", "स्रोत")}</th>
                  <th className="py-2 pr-3">{t("Status", "स्थिति")}</th>
                  <th className="py-2">{t("Actions", "कार्रवाई")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-mono font-bold">{item.identifier_raw}</td>
                    <td className="py-2 pr-3">{item.profiles?.display_name || item.profile_id.slice(0, 8)}</td>
                    <td className="py-2 pr-3">{item.category === "student" ? t("Student", "छात्र") : t("Staff / Teacher", "स्टाफ़ / शिक्षक")}</td>
                    <td className="py-2 pr-3">{sourceLabel(item.source_kind, lang)}</td>
                    <td className="py-2 pr-3">{item.status === "active" ? t("Active", "सक्रिय") : t("Suspended", "निलंबित")}</td>
                    <td className="py-2 flex flex-wrap gap-3">
                      {item.status === "active" ? (
                        <>
                          <button type="button" onClick={() => void issueRecovery(item.id)} className="text-xs font-bold text-amber-700 hover:underline">
                            {t("Issue recovery code", "रिकवरी कोड जारी करें")}
                          </button>
                          <button type="button" onClick={() => void changeStatus(item.id, "revoke")} className="text-xs font-bold text-red-700 hover:underline">
                            {t("Suspend", "निलंबित करें")}
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => void changeStatus(item.id, "reactivate")} className="text-xs font-bold text-emerald-700 hover:underline">
                          {t("Reactivate", "पुनः सक्रिय करें")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
        <h2 className="text-base font-bold text-primary">{t("Recent Login ID Activity", "हालिया लॉगिन आईडी गतिविधि")}</h2>
        {auditItems.length === 0 ? (
          <p className="text-xs text-slate-500">{t("No login ID audit events recorded yet.", "अभी कोई ऑडिट घटना दर्ज नहीं है।")}</p>
        ) : (
          <ul className="divide-y text-xs text-slate-700">
            {auditItems.slice(0, 12).map((a) => (
              <li key={a.id} className="py-2 flex flex-wrap justify-between gap-2">
                <span className="font-semibold">{actionLabel(a.action, lang)}{a.reason ? ` — ${a.reason}` : ""}</span>
                <span className="text-slate-500">{new Date(a.created_at).toLocaleString("en-IN")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
