"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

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
  categoryHint?: "student" | "staff" | "both";
}

interface AuditRow {
  id: string;
  action: string;
  entity_type?: string;
  entity_id?: string | null;
  reason?: string | null;
  occurred_at: string;
  actor_display_name?: string | null;
}

const PAGE_SIZE = 25;
const PROFILE_PAGE_SIZE = 20;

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

  // Main list state (server-side search & pagination)
  const [items, setItems] = useState<LoginIdItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"" | "student" | "staff">("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "revoked">("");

  // Eligible profile picker state (dedicated paginated search)
  const [profileQ, setProfileQ] = useState("");
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [profileTotal, setProfileTotal] = useState(0);
  const [profileOffset, setProfileOffset] = useState(0);
  const [profileHasMore, setProfileHasMore] = useState(false);
  const [profileErr, setProfileErr] = useState("");
  const [selectedProfileLabel, setSelectedProfileLabel] = useState("");

  // Guided clerk form: Find person -> Choose ID -> Preview -> Confirm -> Result
  const [form, setForm] = useState({
    profileId: "",
    category: "student" as "student" | "staff",
    identifier: "",
    sourceKind: "manual_school_id",
    sourceRecordId: "",
    hasPersonalEmail: false,
  });
  const [previewReady, setPreviewReady] = useState(false);
  const [busy, setBusy] = useState(false);

  // Confirmation panel for Suspend / Reactivate
  const [pendingAction, setPendingAction] = useState<{ item: LoginIdItem; action: "revoke" | "reactivate" } | null>(null);
  const [actionReason, setActionReason] = useState("");

  // Dedicated audit history state (distinguishes 403 restricted vs empty vs partial)
  const [auditItems, setAuditItems] = useState<AuditRow[]>([]);
  const [auditRestricted, setAuditRestricted] = useState(false);
  const [auditErr, setAuditErr] = useState("");
  const [auditPartial, setAuditPartial] = useState(false);

  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [onceToken, setOnceToken] = useState(""); // Ephemeral memory only — never stored/logged/URL-shared!

  const listAbortRef = useRef<AbortController | null>(null);
  const profAbortRef = useRef<AbortController | null>(null);

  const loadList = useCallback(async (nextOffset = offset) => {
    listAbortRef.current?.abort();
    const ctrl = new AbortController();
    listAbortRef.current = ctrl;
    setLoading(true);
    setErr("");
    try {
      const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(nextOffset) });
      if (searchQ.trim()) qs.set("q", searchQ.trim());
      if (categoryFilter) qs.set("category", categoryFilter);
      if (statusFilter) qs.set("status", statusFilter);

      const res = await fetch(`/api/v1/admin/login-identifiers?${qs.toString()}`, { cache: "no-store", signal: ctrl.signal });
      const json = (await res.json().catch(() => null)) as {
        items?: LoginIdItem[];
        total?: number;
        hasMore?: boolean;
        message?: string;
        requestId?: string;
      } | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setItems([]);
        setErr(`${json?.message || t("Could not load school login IDs.", "लॉगिन आईडी लोड नहीं हो सकीं।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setItems(json?.items ?? []);
        setTotal(Number(json?.total ?? 0));
        setHasMore(Boolean(json?.hasMore));
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setErr(t("Network error while loading login IDs.", "लॉगिन आईडी लोड करते समय नेटवर्क त्रुटि।"));
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter, offset, searchQ, statusFilter]);

  const loadProfiles = useCallback(async (nextPOffset = profileOffset) => {
    profAbortRef.current?.abort();
    const ctrl = new AbortController();
    profAbortRef.current = ctrl;
    setProfileErr("");
    try {
      const qs = new URLSearchParams({
        profilesOnly: "1",
        pCategory: form.category,
        pLimit: String(PROFILE_PAGE_SIZE),
        pOffset: String(nextPOffset),
      });
      if (profileQ.trim()) qs.set("pq", profileQ.trim());
      const res = await fetch(`/api/v1/admin/login-identifiers?${qs.toString()}`, { cache: "no-store", signal: ctrl.signal });
      const json = (await res.json().catch(() => null)) as {
        profiles?: ProfileOption[];
        profileTotal?: number;
        profileHasMore?: boolean;
        message?: string;
      } | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setProfiles([]);
        setProfileErr(json?.message || t("Could not load eligible accounts.", "पात्र खाते लोड नहीं हो सके।"));
      } else {
        setProfiles(json?.profiles ?? []);
        setProfileTotal(Number(json?.profileTotal ?? 0));
        setProfileHasMore(Boolean(json?.profileHasMore));
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setProfileErr(t("Network error loading eligible accounts.", "पात्र खाते लोड करते समय नेटवर्क त्रुटि।"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.category, profileOffset, profileQ]);

  const loadAudit = useCallback(async () => {
    setAuditRestricted(false);
    setAuditErr("");
    try {
      const res = await fetch("/api/v1/admin/login-identifiers?auditOnly=1&aLimit=15&aOffset=0", { cache: "no-store" });
      if (res.status === 403) {
        setAuditItems([]);
        setAuditRestricted(true);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        items?: AuditRow[];
        historyPartial?: boolean;
        message?: string;
      } | null;
      if (!res.ok) {
        setAuditErr(json?.message || t("Could not load activity history.", "ऑडिट इतिहास लोड नहीं हो सका।"));
      } else {
        setAuditItems(json?.items ?? []);
        setAuditPartial(Boolean(json?.historyPartial));
      }
    } catch {
      setAuditErr(t("Network error loading activity history.", "ऑडिट इतिहास लोड करते समय नेटवर्क त्रुटि।"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void loadList(offset); }, 180);
    return () => clearTimeout(timer);
  }, [loadList, offset]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadProfiles(profileOffset); }, 180);
    return () => clearTimeout(timer);
  }, [loadProfiles, profileOffset]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const previewAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    setOnceToken("");
    const idTrim = form.identifier.trim();
    if (!form.profileId.trim()) {
      setErr(t("Step 1: Select an eligible verified account first.", "चरण 1: पहले एक पात्र सत्यापित खाता चुनें।"));
      return;
    }
    if (!idTrim || idTrim.includes("@") || /\s/.test(idTrim)) {
      setErr(t("Enter a school ID without spaces or @ (leading zeros are preserved).", "बिना स्पेस या @ के विद्यालय आईडी दर्ज करें (प्रारंभिक शून्य सुरक्षित रहते हैं)।"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview_batch",
          rows: [{ profileId: form.profileId.trim(), category: form.category, identifier: idTrim, sourceKind: form.sourceKind }],
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        results?: Array<{ status?: string; identifierNorm?: string }>;
        message?: string;
        requestId?: string;
      } | null;
      if (!res.ok) {
        setErr(json?.message || t("Preview failed.", "पूर्वावलोकन विफल रहा।"));
        return;
      }
      const r0 = json?.results?.[0];
      if (r0?.status === "READY") {
        setPreviewReady(true);
        setMsg(t(`Preview ready: ${idTrim} will be linked without changing any role permissions. Click Confirm to save.`, `पूर्वावलोकन तैयार है: ${idTrim} बिना किसी भूमिका अधिकार बदलाव के जोड़ा जाएगा। पुष्टि करने के लिए नीचे क्लिक करें।`));
      } else if (r0?.status === "CONFLICT_EXISTING") {
        setPreviewReady(false);
        setErr(t("This school ID is already active for another account.", "यह विद्यालय आईडी पहले से किसी अन्य खाते के लिए सक्रिय है।"));
      } else if (r0?.status === "ADMIN_EMAIL_ONLY") {
        setPreviewReady(false);
        setErr(t("Administrator accounts must stay Email + MFA only.", "प्रशासक खाते केवल ईमेल + MFA से लॉगिन करते हैं।"));
      } else {
        setPreviewReady(false);
        setErr(t("Please check the school ID format and try again.", "कृपया विद्यालय आईडी प्रारूप जाँचकर पुनः प्रयास करें।"));
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmAssign = async () => {
    setBusy(true);
    setErr("");
    setMsg("");
    setOnceToken("");
    try {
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
      const json = (await res.json().catch(() => null)) as { message?: string; requestId?: string } | null;
      if (!res.ok) {
        setErr(`${json?.message || t("Assignment failed.", "आईडी आवंटन विफल रहा।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setMsg(t("School login ID assigned and recorded in activity history. No role permissions were changed.", "लॉगिन आईडी आवंटित और ऑडिट में दर्ज हुई। कोई भूमिका अधिकार नहीं बदला गया।"));
        setPreviewReady(false);
        setForm({ ...form, identifier: "", sourceRecordId: "" });
        await Promise.all([loadList(0), loadAudit()]);
        setOffset(0);
      }
    } finally {
      setBusy(false);
    }
  };

  const issueRecovery = async (identifierId: string) => {
    setErr("");
    setMsg("");
    setOnceToken("");
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "issue_recovery_token", identifierId, expiresInHours: 24 }),
      });
      const json = (await res.json().catch(() => null)) as { recoveryToken?: string; message?: string; requestId?: string } | null;
      if (!res.ok || !json?.recoveryToken) {
        setErr(`${json?.message || t("Could not issue recovery code.", "रिकवरी कोड जारी नहीं हो सका।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setOnceToken(json.recoveryToken);
        setMsg(t("One-time recovery code created (valid 24 hours). Hand it privately in person only.", "एक बार का रिकवरी कोड बन गया (24 घंटे मान्य)। केवल व्यक्तिगत रूप से सौंपें।"));
        await loadAudit();
      }
    } finally {
      setBusy(false);
    }
  };

  const submitPendingStatus = async () => {
    if (!pendingAction) return;
    const cleanReason = actionReason.trim();
    if (cleanReason.length < 3) {
      setErr(t("Enter a clear reason (at least 3 characters) before confirming.", "पुष्टि से पहले कम से कम 3 अक्षरों का कारण दर्ज करें।"));
      return;
    }
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: pendingAction.action,
          identifierId: pendingAction.item.id,
          reason: cleanReason,
        }),
      });
      const json = (await res.json().catch(() => null)) as { message?: string; requestId?: string } | null;
      if (!res.ok) {
        setErr(`${json?.message || t("Status update failed.", "स्थिति अपडेट विफल रहा।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setMsg(
          pendingAction.action === "revoke"
            ? t(`Login ID ${pendingAction.item.identifier_raw} suspended and audited.`, `लॉगिन आईडी ${pendingAction.item.identifier_raw} निलंबित और ऑडिट में दर्ज हुई।`)
            : t(`Login ID ${pendingAction.item.identifier_raw} reactivated and audited.`, `लॉगिन आईडी ${pendingAction.item.identifier_raw} पुनः सक्रिय और ऑडिट में दर्ज हुई।`)
        );
        setPendingAction(null);
        setActionReason("");
        await Promise.all([loadList(offset), loadAudit()]);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-primary">
            {t("School Login IDs", "विद्यालय लॉगिन आईडी")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              "Follow: Find person -> Choose ID -> Preview -> Confirm -> Result. Administrator accounts remain Email + MFA only.",
              "क्रम: व्यक्ति खोजें -> आईडी चुनें -> पूर्वावलोकन -> पुष्टि -> परिणाम। प्रशासक खाते केवल ईमेल + MFA से अलग रहते हैं।"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {lang === "en" ? "हिन्दी" : "English"}
          </button>
          <Link href="/admin/audit" className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-800 hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-primary">
            {t("Full Activity History", "पूरा ऑडिट इतिहास")}
          </Link>
        </div>
      </div>

      {err && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">{err}</div>}
      {msg && <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700">{msg}</div>}
      {onceToken && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-900">
              {t("One-Time Office Recovery Code (shown once only — never send by chat/email):", "एक बार का रिकवरी कोड (केवल अभी दिखाया गया):")}
            </p>
            <button
              type="button"
              onClick={() => setOnceToken("")}
              className="px-2.5 py-1 rounded border border-amber-400 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              {t("Hide & Clear Code", "कोड छिपाएँ व हटाएँ")}
            </button>
          </div>
          <code className="block text-sm font-mono break-all text-slate-900">{onceToken}</code>
        </div>
      )}

      <form onSubmit={previewAssign} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-bold text-primary">{t("Assign a Verified Login ID", "सत्यापित लॉगिन आईडी आवंटित करें")}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1 text-xs font-bold text-slate-700">
            {t("1. Category", "1. श्रेणी")}
            <select
              value={form.category}
              onChange={(e) => {
                setPreviewReady(false);
                setProfileOffset(0);
                setForm({ ...form, category: e.target.value as "student" | "staff", profileId: "" });
                setSelectedProfileLabel("");
              }}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              <option value="student">{t("Student (Registration Number)", "छात्र (पंजीकरण संख्या)")}</option>
              <option value="staff">{t("Staff / Teacher (Teacher ID)", "स्टाफ़ / शिक्षक (शिक्षक आईडी)")}</option>
            </select>
          </label>
          <div className="space-y-1 text-xs font-bold text-slate-700">
            <label htmlFor="profile-search-input">{t("2. Find Eligible Person (non-admin)", "2. पात्र व्यक्ति खोजें (गैर-प्रशासक)")}</label>
            <input
              id="profile-search-input"
              type="search"
              value={profileQ}
              onChange={(e) => { setProfileOffset(0); setProfileQ(e.target.value); }}
              placeholder={t("Search by name (English or हिन्दी)...", "नाम से खोजें (English या हिन्दी)...")}
              className="w-full border rounded-lg px-3 py-2 text-sm font-normal"
            />
            {profileErr && <p className="text-xs text-red-700 font-semibold">{profileErr}</p>}
            <select
              aria-label={t("Select verified person", "सत्यापित व्यक्ति चुनें")}
              value={form.profileId}
              onChange={(e) => {
                const chosen = profiles.find((p) => p.id === e.target.value);
                setPreviewReady(false);
                setForm({ ...form, profileId: e.target.value });
                setSelectedProfileLabel(chosen ? chosen.display_name : "");
              }}
              className="w-full border rounded-lg px-3 py-2 text-sm font-normal"
            >
              <option value="">{t(`Select from ${profileTotal} eligible account(s)...`, `${profileTotal} पात्र खातों में से चुनें...`)}</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.display_name}</option>
              ))}
            </select>
            <div className="flex items-center justify-between text-[11px] font-normal text-slate-500">
              <span>{selectedProfileLabel ? t(`Selected: ${selectedProfileLabel}`, `चयनित: ${selectedProfileLabel}`) : t("No person selected", "कोई चयन नहीं")}</span>
              <div className="flex gap-2">
                <button type="button" disabled={profileOffset === 0} onClick={() => setProfileOffset(Math.max(0, profileOffset - PROFILE_PAGE_SIZE))} className="underline disabled:opacity-40">{t("Prev", "पिछला")}</button>
                <button type="button" disabled={!profileHasMore} onClick={() => setProfileOffset(profileOffset + PROFILE_PAGE_SIZE)} className="underline disabled:opacity-40">{t("Next", "अगला")}</button>
              </div>
            </div>
          </div>

          <label className="space-y-1 text-xs font-bold text-slate-700">
            {t("3. Source Mapping", "3. स्रोत मिलान")}
            <select value={form.sourceKind} onChange={(e) => { setPreviewReady(false); setForm({ ...form, sourceKind: e.target.value }); }} className="w-full border rounded-lg px-3 py-2 text-sm font-normal">
              <option value="manual_school_id">{t("Verified School ID (Manual)", "सत्यापित विद्यालय आईडी (मैनुअल)")}</option>
              <option value="student_admission_no">{t("Student Admission Number", "छात्र प्रवेश संख्या")}</option>
              <option value="student_sr_no">{t("Student SR Number", "छात्र एस.आर. संख्या")}</option>
              <option value="employee_no">{t("Staff Employee Number", "स्टाफ़ कर्मचारी संख्या")}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-bold text-slate-700">
            {t("4. School-Issued ID (preserves leading zeros)", "4. विद्यालय आईडी (प्रारंभिक शून्य सुरक्षित)")}
            <input required type="text" value={form.identifier} onChange={(e) => { setPreviewReady(false); setForm({ ...form, identifier: e.target.value }); }} placeholder="000123 / TCH-0042" className="w-full border rounded-lg px-3 py-2 text-sm font-mono font-normal" />
          </label>
          {form.sourceKind !== "manual_school_id" && (
            <label className="space-y-1 text-xs font-bold text-slate-700">
              {t("Linked Record Reference ID (required for official record match)", "संबद्ध रिकॉर्ड संदर्भ आईडी")}
              <input required type="text" value={form.sourceRecordId} onChange={(e) => { setPreviewReady(false); setForm({ ...form, sourceRecordId: e.target.value }); }} className="w-full border rounded-lg px-3 py-2 text-sm font-mono font-normal" />
            </label>
          )}
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-2">
            <input type="checkbox" checked={form.hasPersonalEmail} onChange={(e) => setForm({ ...form, hasPersonalEmail: e.target.checked })} />
            {t("Account also has a personal recovery email", "खाते में व्यक्तिगत रिकवरी ईमेल भी है")}
          </label>
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="px-4 py-2 border border-primary text-primary rounded-xl text-sm font-bold disabled:opacity-50">
            {t("Preview Assignment", "आवंटन का पूर्वावलोकन")}
          </button>
          {previewReady && (
            <button type="button" disabled={busy} onClick={() => void confirmAssign()} className="px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold disabled:opacity-50">
              {t("Confirm & Save Login ID", "पुष्टि करें व आईडी सहेजें")}
            </button>
          )}
        </div>
      </form>

      {pendingAction && (
        <div role="dialog" aria-label={t("Confirm Login ID status change", "स्थिति परिवर्तन की पुष्टि करें")} className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-3">
          <p className="text-sm font-bold text-amber-950">
            {pendingAction.action === "revoke"
              ? t(`Confirm suspending ${pendingAction.item.identifier_raw}? The user will be unable to sign in with this ID until reactivated.`, `${pendingAction.item.identifier_raw} को निलंबित करने की पुष्टि करें? पुनः सक्रिय करने तक लॉगिन बंद रहेगा।`)
              : t(`Confirm reactivating ${pendingAction.item.identifier_raw}?`, `${pendingAction.item.identifier_raw} को पुनः सक्रिय करने की पुष्टि करें?`)}
          </p>
          <label className="block text-xs font-bold text-slate-800">
            {t("Required reason (recorded in audit history):", "अनिवार्य कारण (ऑडिट इतिहास में दर्ज):")}
            <input
              type="text"
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={t("e.g. Lost card replaced / Verified at office", "जैसे कार्ड बदला / कार्यालय में सत्यापित")}
              className="mt-1 w-full md:w-96 border rounded-lg px-3 py-2 text-sm font-normal bg-white"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void submitPendingStatus()} className="px-4 py-2 bg-primary text-white rounded-lg text-xs font-bold disabled:opacity-50">
              {t("Confirm", "पुष्टि करें")}
            </button>
            <button type="button" onClick={() => { setPendingAction(null); setActionReason(""); }} className="px-4 py-2 border border-slate-300 bg-white rounded-lg text-xs font-bold text-slate-700">
              {t("Cancel", "रद्द करें")}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="search"
            aria-label={t("Search login IDs or names", "लॉगिन आईडी या नाम खोजें")}
            value={searchQ}
            onChange={(e) => { setOffset(0); setSearchQ(e.target.value); }}
            placeholder={t("Search ID or name (English / हिन्दी)...", "आईडी या नाम खोजें...")}
            className="border rounded-lg px-3 py-2 text-sm md:col-span-2"
          />
          <select aria-label={t("Category filter", "श्रेणी फ़िल्टर")} value={categoryFilter} onChange={(e) => { setOffset(0); setCategoryFilter(e.target.value as "" | "student" | "staff"); }} className="border rounded-lg px-3 py-2 text-sm">
            <option value="">{t("All categories", "सभी श्रेणियाँ")}</option>
            <option value="student">{t("Students", "छात्र")}</option>
            <option value="staff">{t("Staff / Teachers", "स्टाफ़ / शिक्षक")}</option>
          </select>
          <select aria-label={t("Status filter", "स्थिति फ़िल्टर")} value={statusFilter} onChange={(e) => { setOffset(0); setStatusFilter(e.target.value as "" | "active" | "revoked"); }} className="border rounded-lg px-3 py-2 text-sm">
            <option value="">{t("All statuses", "सभी स्थितियाँ")}</option>
            <option value="active">{t("Active", "सक्रिय")}</option>
            <option value="revoked">{t("Suspended", "निलंबित")}</option>
          </select>
        </div>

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
                    <td className="py-2 pr-3 font-mono font-bold whitespace-nowrap">{item.identifier_raw}</td>
                    <td className="py-2 pr-3">{item.profiles?.display_name || item.profile_id.slice(0, 8)}</td>
                    <td className="py-2 pr-3">{item.category === "student" ? t("Student", "छात्र") : t("Staff / Teacher", "स्टाफ़ / शिक्षक")}</td>
                    <td className="py-2 pr-3">{sourceLabel(item.source_kind, lang)}</td>
                    <td className="py-2 pr-3">{item.status === "active" ? t("Active", "सक्रिय") : t("Suspended", "निलंबित")}</td>
                    <td className="py-2 flex flex-wrap gap-3">
                      {item.status === "active" ? (
                        <>
                          <button type="button" disabled={busy} onClick={() => void issueRecovery(item.id)} className="text-xs font-bold text-amber-700 hover:underline disabled:opacity-50">
                            {t("Issue recovery code", "रिकवरी कोड जारी करें")}
                          </button>
                          <button type="button" disabled={busy} onClick={() => { setPendingAction({ item, action: "revoke" }); setActionReason(""); }} className="text-xs font-bold text-red-700 hover:underline disabled:opacity-50">
                            {t("Suspend", "निलंबित करें")}
                          </button>
                        </>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => { setPendingAction({ item, action: "reactivate" }); setActionReason(""); }} className="text-xs font-bold text-emerald-700 hover:underline disabled:opacity-50">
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

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-2 border-t">
          <span>{t(`Showing ${items.length} of ${total} record(s)`, `${total} में से ${items.length} रिकॉर्ड दिख रहे हैं`)}</span>
          <div className="flex gap-2">
            <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="px-3 py-1 border rounded disabled:opacity-40">{t("Previous", "पिछला")}</button>
            <button type="button" disabled={!hasMore} onClick={() => setOffset(offset + PAGE_SIZE)} className="px-3 py-1 border rounded disabled:opacity-40">{t("Next", "अगला")}</button>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
        <h2 className="text-base font-bold text-primary">{t("Recent Login ID Activity", "हालिया लॉगिन आईडी गतिविधि")}</h2>
        {auditRestricted ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
            {t("Activity history is restricted to accounts with audit permission and MFA.", "ऑडिट इतिहास केवल ऑडिट अनुमति और MFA वाले खातों के लिए उपलब्ध है।")}
          </p>
        ) : auditErr ? (
          <p className="text-xs text-red-700 font-semibold">{auditErr}</p>
        ) : auditItems.length === 0 ? (
          <p className="text-xs text-slate-500">{t("No login ID activity events recorded yet.", "अभी कोई ऑडिट घटना दर्ज नहीं है।")}</p>
        ) : (
          <>
            <ul className="divide-y text-xs text-slate-700">
              {auditItems.map((a) => (
                <li key={a.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">
                    {actionLabel(a.action, lang)}
                    {a.reason ? ` — ${a.reason}` : ""}
                    {a.actor_display_name ? ` (${a.actor_display_name})` : ""}
                  </span>
                  <span className="text-slate-500">{new Date(a.occurred_at).toLocaleString("en-IN")}</span>
                </li>
              ))}
            </ul>
            {auditPartial && (
              <p className="text-[11px] text-slate-500">
                {t("Scanned latest 2,000 events. Open Full Activity History for older records.", "नवीनतम 2,000 घटनाएँ जाँची गईं। पुराने रिकॉर्ड के लिए पूरा ऑडिट इतिहास खोलें।")}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
