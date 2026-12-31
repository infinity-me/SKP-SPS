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
  contextLabel?: string;
}

interface LinkedSourceRecord {
  id: string;
  sourceKind: "student_admission_no" | "student_sr_no" | "employee_no";
  category: "student" | "staff";
  schoolNumber: string;
  label: string;
  status: string;
  active: boolean;
  branchId: string | null;
  branchName: string | null;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

interface PreviewSummary {
  status: string;
  identifierNorm?: string;
  linkedLabel?: string | null;
  reasons: string[];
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
    manual_school_id: ["Verified School ID (Manual)", "सत्यापित विद्यालय आईडी (मैनुअल)"],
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

function linkedCompositeKey(r: LinkedSourceRecord): string {
  return `${r.sourceKind}::${r.id}`;
}

export default function AdminLoginIdsPage() {
  const [lang, setLang] = useState<"en" | "hi">("en");
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);

  // Main list state (strictly school-scoped server search & pagination)
  const [items, setItems] = useState<LoginIdItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searchIncomplete, setSearchIncomplete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"" | "student" | "staff">("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "revoked">("");

  // Eligible profile picker state (school-scoped + readable class/employee context)
  const [profileQ, setProfileQ] = useState("");
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [profileTotal, setProfileTotal] = useState(0);
  const [profileOffset, setProfileOffset] = useState(0);
  const [profileHasMore, setProfileHasMore] = useState(false);
  const [profilesIncomplete, setProfilesIncomplete] = useState(false);
  const [profileErr, setProfileErr] = useState("");
  const [selectedProfile, setSelectedProfile] = useState<ProfileOption | null>(null);

  // Linked official school records loaded automatically for the selected profile (NO UUID input!)
  const [linkedRecords, setLinkedRecords] = useState<LinkedSourceRecord[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(false);
  const [linkedErr, setLinkedErr] = useState("");

  // Guided clerk form: Find person -> Choose linked record or manual ID -> Preview -> Confirm -> Result
  const [form, setForm] = useState({
    profileId: "",
    category: "student" as "student" | "staff",
    sourceKind: "student_admission_no" as "student_admission_no" | "student_sr_no" | "employee_no" | "manual_school_id",
    sourceRecordId: "",
    branchId: "",
    identifier: "",
    hasPersonalEmail: false,
  });
  const [previewSummary, setPreviewSummary] = useState<PreviewSummary | null>(null);
  const [busy, setBusy] = useState(false);

  // Confirmation dialog for Suspend / Reactivate
  const [pendingAction, setPendingAction] = useState<{ item: LoginIdItem; action: "revoke" | "reactivate" } | null>(null);
  const [actionReason, setActionReason] = useState("");

  // Dedicated audit history state (distinguishes 403 restricted vs empty vs partial EVEN ON ZERO MATCHES!)
  const [auditItems, setAuditItems] = useState<AuditRow[]>([]);
  const [auditRestricted, setAuditRestricted] = useState(false);
  const [auditErr, setAuditErr] = useState("");
  const [auditPartial, setAuditPartial] = useState(false);

  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [auditWarn, setAuditWarn] = useState("");
  const [onceToken, setOnceToken] = useState(""); // Ephemeral memory only — never stored/logged/URL-shared!

  const listAbortRef = useRef<AbortController | null>(null);
  const profAbortRef = useRef<AbortController | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);

  const resetPreview = () => {
    setPreviewSummary(null);
    setAuditWarn("");
  };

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
        searchIncomplete?: boolean;
        message?: string;
        requestId?: string;
      } | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setItems([]);
        setSearchIncomplete(false);
        setErr(`${json?.message || t("Could not load school login IDs.", "लॉगिन आईडी लोड नहीं हो सकीं।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setItems(json?.items ?? []);
        setTotal(Number(json?.total ?? 0));
        setHasMore(Boolean(json?.hasMore));
        setSearchIncomplete(Boolean(json?.searchIncomplete));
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
        profilesIncomplete?: boolean;
        message?: string;
      } | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setProfiles([]);
        setProfilesIncomplete(false);
        setProfileErr(json?.message || t("Could not load eligible accounts.", "पात्र खाते लोड नहीं हो सके।"));
      } else {
        setProfiles(json?.profiles ?? []);
        setProfileTotal(Number(json?.profileTotal ?? 0));
        setProfileHasMore(Boolean(json?.profileHasMore));
        setProfilesIncomplete(Boolean(json?.profilesIncomplete));
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setProfileErr(t("Network error loading eligible accounts.", "पात्र खाते लोड करते समय नेटवर्क त्रुटि।"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.category, profileOffset, profileQ]);

  const loadLinkedRecords = useCallback(async (profileId: string, category: "student" | "staff") => {
    linkAbortRef.current?.abort();
    setLinkedRecords([]);
    setLinkedErr("");
    if (!profileId) return;
    const ctrl = new AbortController();
    linkAbortRef.current = ctrl;
    setLinkedLoading(true);
    try {
      const qs = new URLSearchParams({ linkedRecordsFor: profileId, linkedCategory: category });
      const res = await fetch(`/api/v1/admin/login-identifiers?${qs.toString()}`, { cache: "no-store", signal: ctrl.signal });
      const json = (await res.json().catch(() => null)) as {
        records?: LinkedSourceRecord[];
        branches?: BranchOption[];
        message?: string;
      } | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setLinkedErr(json?.message || t("Could not load linked school records.", "संबद्ध विद्यालय रिकॉर्ड लोड नहीं हो सके।"));
        return;
      }
      const recs = json?.records ?? [];
      setLinkedRecords(recs);
      setBranches(json?.branches ?? []);

      // If EXACTLY ONE active official linked record exists, preselect it cleanly (never silently switch to manual!).
      const activeRecs = recs.filter((r) => r.active);
      if (activeRecs.length === 1) {
        const only = activeRecs[0];
        setForm((prev) =>
          prev.profileId === profileId && prev.category === category
            ? {
                ...prev,
                sourceKind: only.sourceKind,
                sourceRecordId: only.id,
                branchId: only.branchId || "",
                identifier: only.schoolNumber,
              }
            : prev
        );
      } else {
        setForm((prev) =>
          prev.profileId === profileId && prev.category === category
            ? { ...prev, sourceRecordId: "", branchId: "", identifier: "" }
            : prev
        );
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") {
        setLinkedErr(t("Network error loading linked school records.", "संबद्ध रिकॉर्ड लोड करते समय नेटवर्क त्रुटि।"));
      }
    } finally {
      if (!ctrl.signal.aborted) setLinkedLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditRestricted(false);
    setAuditErr("");
    try {
      const res = await fetch("/api/v1/admin/login-identifiers?auditOnly=1&aLimit=15&aOffset=0", { cache: "no-store" });
      if (res.status === 403) {
        setAuditItems([]);
        setAuditRestricted(true);
        setAuditPartial(false);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        items?: AuditRow[];
        historyPartial?: boolean;
        message?: string;
      } | null;
      if (!res.ok) {
        setAuditItems([]);
        setAuditPartial(false);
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

  const activeLinkedRecords = linkedRecords.filter((r) => r.active);
  const selectedLinkedRecord = linkedRecords.find((r) => r.sourceKind === form.sourceKind && r.id === form.sourceRecordId) ?? null;

  const handleCategoryChange = (cat: "student" | "staff") => {
    resetPreview();
    setLinkedRecords([]);
    setLinkedErr("");
    setSelectedProfile(null);
    setProfileOffset(0);
    setForm({
      profileId: "",
      category: cat,
      sourceKind: cat === "student" ? "student_admission_no" : "employee_no",
      sourceRecordId: "",
      branchId: "",
      identifier: "",
      hasPersonalEmail: false,
    });
  };

  const handleProfileChange = (profileId: string) => {
    const chosen = profiles.find((p) => p.id === profileId) ?? null;
    resetPreview();
    setSelectedProfile(chosen);
    setForm((prev) => ({
      ...prev,
      profileId,
      sourceKind: prev.category === "student" ? "student_admission_no" : "employee_no",
      sourceRecordId: "",
      branchId: "",
      identifier: "",
    }));
    void loadLinkedRecords(profileId, form.category);
  };

  const handleSourceModeChange = (mode: "linked" | "manual") => {
    resetPreview();
    if (mode === "manual") {
      setForm((prev) => ({ ...prev, sourceKind: "manual_school_id", sourceRecordId: "", identifier: "" }));
    } else if (activeLinkedRecords.length === 1) {
      const only = activeLinkedRecords[0];
      setForm((prev) => ({
        ...prev,
        sourceKind: only.sourceKind,
        sourceRecordId: only.id,
        branchId: only.branchId || "",
        identifier: only.schoolNumber,
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        sourceKind: prev.category === "student" ? "student_admission_no" : "employee_no",
        sourceRecordId: "",
        identifier: "",
      }));
    }
  };

  const handlePickLinkedRecord = (key: string) => {
    resetPreview();
    const rec = linkedRecords.find((r) => linkedCompositeKey(r) === key);
    if (!rec) {
      setForm((prev) => ({ ...prev, sourceRecordId: "", identifier: "" }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      sourceKind: rec.sourceKind,
      sourceRecordId: rec.id,
      branchId: rec.branchId || prev.branchId,
      identifier: rec.schoolNumber,
    }));
  };

  const previewAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    setAuditWarn("");
    setOnceToken("");
    setPreviewSummary(null);

    if (!form.profileId) {
      setErr(t("Step 2: Select an eligible verified account first.", "चरण 2: पहले एक पात्र सत्यापित खाता चुनें।"));
      return;
    }
    if (form.sourceKind !== "manual_school_id" && !form.sourceRecordId) {
      setErr(
        form.category === "student"
          ? t("Select a linked student record, or explicitly choose Verified School ID (Manual).", "संबद्ध छात्र रिकॉर्ड चुनें, या स्पष्ट रूप से मैनुअल आईडी चुनें।")
          : t("Select a linked employee record, or explicitly choose Verified School ID (Manual).", "संबद्ध कर्मचारी रिकॉर्ड चुनें, या स्पष्ट रूप से मैनुअल आईडी चुनें।")
      );
      return;
    }
    const idTrim = form.identifier.trim();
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
          rows: [
            {
              profileId: form.profileId,
              category: form.category,
              identifier: idTrim,
              sourceKind: form.sourceKind,
              sourceRecordId: form.sourceKind === "manual_school_id" ? null : form.sourceRecordId,
              branchId: form.branchId || null,
            },
          ],
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        results?: Array<{ status?: string; identifierNorm?: string; linkedLabel?: string | null; reasons?: string[] }>;
        message?: string;
        requestId?: string;
      } | null;
      if (!res.ok) {
        setErr(`${json?.message || t("Preview failed.", "पूर्वावलोकन विफल रहा।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
        return;
      }
      const r0 = json?.results?.[0];
      const summary: PreviewSummary = {
        status: r0?.status || "INVALID",
        identifierNorm: r0?.identifierNorm,
        linkedLabel: r0?.linkedLabel ?? null,
        reasons: Array.isArray(r0?.reasons) ? r0!.reasons! : [],
      };
      setPreviewSummary(summary);
      if (summary.status === "READY") {
        setMsg(t("Preview verified. Review the details below and click Confirm to save.", "पूर्वावलोकन सत्यापित हो गया। नीचे विवरण जाँचकर पुष्टि करें।"));
      } else {
        setErr(summary.reasons[0] || t("This choice is not eligible. Review the reason shown below.", "यह चयन पात्र नहीं है। नीचे दिया गया कारण देखें।"));
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmAssign = async () => {
    setBusy(true);
    setErr("");
    setMsg("");
    setAuditWarn("");
    setOnceToken("");
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assign",
          profileId: form.profileId,
          category: form.category,
          identifier: form.identifier.trim(),
          sourceKind: form.sourceKind,
          sourceRecordId: form.sourceKind === "manual_school_id" ? null : form.sourceRecordId,
          branchId: form.branchId || null,
          hasPersonalEmail: form.hasPersonalEmail,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
        requestId?: string;
        auditRecorded?: boolean;
        auditWarning?: string;
      } | null;
      if (!res.ok) {
        setPreviewSummary(null);
        setErr(`${json?.message || t("Assignment failed.", "आईडी आवंटन विफल रहा।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setMsg(t("School login ID assigned. No role permissions were changed.", "लॉगिन आईडी आवंटित हुई। कोई भूमिका अधिकार नहीं बदला गया।"));
        if (json?.auditWarning) setAuditWarn(json.auditWarning);
        setPreviewSummary(null);
        setForm((prev) => ({ ...prev, sourceRecordId: "", identifier: "" }));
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
    setAuditWarn("");
    setOnceToken("");
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "issue_recovery_token", identifierId, expiresInHours: 24 }),
      });
      const json = (await res.json().catch(() => null)) as {
        recoveryToken?: string;
        message?: string;
        requestId?: string;
        auditWarning?: string;
      } | null;
      if (!res.ok || !json?.recoveryToken) {
        setErr(`${json?.message || t("Could not issue recovery code.", "रिकवरी कोड जारी नहीं हो सका।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setOnceToken(json.recoveryToken);
        if (json?.auditWarning) setAuditWarn(json.auditWarning);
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
    setAuditWarn("");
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
      const json = (await res.json().catch(() => null)) as {
        message?: string;
        requestId?: string;
        sessionsRevoked?: boolean;
        auditWarning?: string;
      } | null;
      if (!res.ok) {
        setErr(`${json?.message || t("Status update failed.", "स्थिति अपडेट विफल रहा।")}${json?.requestId ? ` (Ref: ${json.requestId.slice(0, 8)})` : ""}`);
      } else {
        setMsg(
          pendingAction.action === "revoke"
            ? t(
                `Login ID ${pendingAction.item.identifier_raw} suspended${json?.sessionsRevoked ? " and active sessions revoked" : ""}. Re-sign-in is required if reactivated later.`,
                `लॉगिन आईडी ${pendingAction.item.identifier_raw} निलंबित की गई${json?.sessionsRevoked ? " और सक्रिय सत्र बंद किए गए" : ""}।`
              )
            : t(`Login ID ${pendingAction.item.identifier_raw} reactivated after eligibility re-check.`, `पात्रता पुनः जाँच के बाद ${pendingAction.item.identifier_raw} सक्रिय की गई।`)
        );
        if (json?.auditWarning) setAuditWarn(json.auditWarning);
        setPendingAction(null);
        setActionReason("");
        await Promise.all([loadList(offset), loadAudit()]);
      }
    } finally {
      setBusy(false);
    }
  };

  const isManualMode = form.sourceKind === "manual_school_id";

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-primary">
            {t("School Login IDs", "विद्यालय लॉगिन आईडी")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              "Follow: Find person -> Select linked record -> Preview -> Confirm. Administrator accounts remain Email + MFA only.",
              "क्रम: व्यक्ति खोजें -> संबद्ध रिकॉर्ड चुनें -> पूर्वावलोकन -> पुष्टि। प्रशासक खाते केवल ईमेल + MFA से अलग रहते हैं।"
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
      {auditWarn && <div role="alert" className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs font-semibold text-amber-900">{auditWarn}</div>}
      {onceToken && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-900">
              {t("One-Time Office Recovery Code (shown once only — never send by chat/email):", "एक बार का रिकवरी कोड (केवल अभी दिखाया गया):")}
            </p>
            <button
              type="button"
              onClick={() => setOnceToken("")}
              className="px-2.5 py-1 rounded border border-amber-400 text-xs font-bold text-amber-900 hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-600"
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
              onChange={(e) => handleCategoryChange(e.target.value as "student" | "staff")}
              className="w-full border rounded-lg px-3 py-2 text-sm font-normal"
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
            {profilesIncomplete && (
              <p className="text-[11px] text-amber-800 font-semibold">
                {t("Search reached safety limit — type a more specific name to narrow results.", "खोज सीमा पूरी हुई — नाम और स्पष्ट लिखें।")}
              </p>
            )}
            <select
              aria-label={t("Select verified person", "सत्यापित व्यक्ति चुनें")}
              value={form.profileId}
              onChange={(e) => handleProfileChange(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm font-normal"
            >
              <option value="">{t(`Select from ${profileTotal} eligible account(s)...`, `${profileTotal} पात्र खातों में से चुनें...`)}</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.contextLabel ? `${p.display_name} — ${p.contextLabel}` : p.display_name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between text-[11px] font-normal text-slate-500">
              <span>
                {selectedProfile
                  ? t(
                      `Selected: ${selectedProfile.display_name}${selectedProfile.contextLabel ? ` (${selectedProfile.contextLabel})` : ""}`,
                      `चयनित: ${selectedProfile.display_name}${selectedProfile.contextLabel ? ` (${selectedProfile.contextLabel})` : ""}`
                    )
                  : t("No person selected", "कोई चयन नहीं")}
              </span>
              <div className="flex gap-2">
                <button type="button" disabled={profileOffset === 0} onClick={() => setProfileOffset(Math.max(0, profileOffset - PROFILE_PAGE_SIZE))} className="underline disabled:opacity-40">{t("Prev", "पिछला")}</button>
                <button type="button" disabled={!profileHasMore} onClick={() => setProfileOffset(profileOffset + PROFILE_PAGE_SIZE)} className="underline disabled:opacity-40">{t("Next", "अगला")}</button>
              </div>
            </div>
          </div>

          <div className="space-y-1 text-xs font-bold text-slate-700 md:col-span-2">
            <p>{t("3. Source Mapping", "3. स्रोत मिलान")}</p>
            <div className="flex flex-wrap gap-3 font-normal text-sm">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="sourceMode"
                  checked={!isManualMode}
                  onChange={() => handleSourceModeChange("linked")}
                />
                {form.category === "student"
                  ? t("Linked student record (Admission / SR No)", "संबद्ध छात्र रिकॉर्ड (प्रवेश / एस.आर. संख्या)")
                  : t("Linked employee record (Employee No)", "संबद्ध कर्मचारी रिकॉर्ड (कर्मचारी संख्या)")}
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="sourceMode"
                  checked={isManualMode}
                  onChange={() => handleSourceModeChange("manual")}
                />
                {t("Verified School ID (Manual)", "सत्यापित विद्यालय आईडी (मैनुअल)")}
              </label>
            </div>
          </div>

          {!isManualMode && form.profileId && (
            <div className="md:col-span-2 space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
              {linkedLoading ? (
                <p className="text-xs text-slate-600">{t("Loading linked school records...", "संबद्ध विद्यालय रिकॉर्ड लोड हो रहे हैं...")}</p>
              ) : linkedErr ? (
                <p className="text-xs font-semibold text-red-700">{linkedErr}</p>
              ) : linkedRecords.length === 0 ? (
                <p className="text-xs text-amber-900">
                  {form.category === "student"
                    ? t(
                        "No student record is linked to this account yet. Link the student profile in Student Registry first, or explicitly select Verified School ID (Manual).",
                        "इस खाते से अभी कोई छात्र रिकॉर्ड जुड़ा नहीं है। पहले छात्र रजिस्ट्री में खाता जोड़ें, या स्पष्ट रूप से मैनुअल आईडी चुनें।"
                      )
                    : t(
                        "No employee record is linked to this account yet. Link the employee profile in HR first, or explicitly select Verified School ID (Manual).",
                        "इस खाते से अभी कोई कर्मचारी रिकॉर्ड जुड़ा नहीं है। पहले HR में खाता जोड़ें, या स्पष्ट रूप से मैनुअल आईडी चुनें।"
                      )}
                </p>
              ) : activeLinkedRecords.length === 1 && linkedRecords.length === 1 ? (
                <div className="space-y-1 text-xs text-slate-800">
                  <p className="font-bold text-emerald-800">
                    {t("Matched official school record:", "सत्यापित विद्यालय रिकॉर्ड मिल गया:")}
                  </p>
                  <p>{activeLinkedRecords[0].label}</p>
                  <p>
                    {t("School Number:", "विद्यालय संख्या:")}{" "}
                    <span className="font-mono font-bold">{activeLinkedRecords[0].schoolNumber}</span>
                  </p>
                </div>
              ) : (
                <label className="block space-y-1 text-xs font-bold text-slate-700">
                  {t("Select linked official record", "संबद्ध आधिकारिक रिकॉर्ड चुनें")}
                  <select
                    aria-label={t("Linked official record", "संबद्ध आधिकारिक रिकॉर्ड")}
                    value={selectedLinkedRecord ? linkedCompositeKey(selectedLinkedRecord) : ""}
                    onChange={(e) => handlePickLinkedRecord(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm font-normal bg-white"
                  >
                    <option value="">{t(`Choose from ${linkedRecords.length} record(s)...`, `${linkedRecords.length} रिकॉर्ड में से चुनें...`)}</option>
                    {linkedRecords.map((r) => (
                      <option key={linkedCompositeKey(r)} value={linkedCompositeKey(r)} disabled={!r.active}>
                        {r.label}{!r.active ? " (inactive)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {branches.length > 1 && (
            <label className="space-y-1 text-xs font-bold text-slate-700">
              {t("Branch (optional)", "शाखा (वैकल्पिक)")}
              <select
                value={form.branchId}
                onChange={(e) => { resetPreview(); setForm({ ...form, branchId: e.target.value }); }}
                className="w-full border rounded-lg px-3 py-2 text-sm font-normal"
              >
                <option value="">{t("Default / All school branches", "डिफ़ॉल्ट / सभी शाखाएँ")}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
          )}

          <label className="space-y-1 text-xs font-bold text-slate-700">
            {t("4. School-Issued ID (preserves leading zeros)", "4. विद्यालय आईडी (प्रारंभिक शून्य सुरक्षित)")}
            <input
              required
              type="text"
              readOnly={!isManualMode && Boolean(selectedLinkedRecord)}
              value={form.identifier}
              onChange={(e) => { resetPreview(); setForm({ ...form, identifier: e.target.value }); }}
              placeholder={form.category === "student" ? "000123" : "TCH-0042 / EMP007"}
              className={`w-full border rounded-lg px-3 py-2 text-sm font-mono font-normal ${!isManualMode && selectedLinkedRecord ? "bg-slate-100 text-slate-800" : ""}`}
            />
          </label>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-2">
            <input
              type="checkbox"
              checked={form.hasPersonalEmail}
              onChange={(e) => { resetPreview(); setForm({ ...form, hasPersonalEmail: e.target.checked }); }}
            />
            {t("Account also has a personal recovery email", "खाते में व्यक्तिगत रिकवरी ईमेल भी है")}
          </label>
        </div>

        {previewSummary && (
          <div
            role={previewSummary.status === "READY" ? "status" : "alert"}
            className={`p-4 rounded-xl border text-xs space-y-1 ${
              previewSummary.status === "READY"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : "bg-red-50 border-red-200 text-red-900"
            }`}
          >
            <p className="font-bold">
              {previewSummary.status === "READY"
                ? t("Ready to assign (no role permissions will change):", "आवंटन हेतु तैयार (कोई भूमिका अधिकार नहीं बदलेगा):")
                : t("Not eligible — fix the issue below:", "पात्र नहीं — नीचे दी गई समस्या ठीक करें:")}
            </p>
            <p>
              {selectedProfile?.display_name || t("Linked School Account", "संबद्ध विद्यालय खाता")} ·{" "}
              <span className="font-mono font-bold">{form.identifier.trim()}</span> · {sourceLabel(form.sourceKind, lang)}
            </p>
            {previewSummary.linkedLabel && <p>{previewSummary.linkedLabel}</p>}
            {previewSummary.reasons.map((r, i) => (
              <p key={i} className="font-semibold">• {r}</p>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="px-4 py-2 border border-primary text-primary rounded-xl text-sm font-bold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary">
            {t("Preview Assignment", "आवंटन का पूर्वावलोकन")}
          </button>
          {previewSummary?.status === "READY" && (
            <button type="button" disabled={busy} onClick={() => void confirmAssign()} className="px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary">
              {t("Confirm & Save Login ID", "पुष्टि करें व आईडी सहेजें")}
            </button>
          )}
        </div>
      </form>

      {pendingAction && (
        <div role="dialog" aria-label={t("Confirm Login ID status change", "स्थिति परिवर्तन की पुष्टि करें")} className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-3">
          <p className="text-sm font-bold text-amber-950">
            {pendingAction.action === "revoke"
              ? t(
                  `Confirm suspending ${pendingAction.item.identifier_raw}? Active sessions for this account will be revoked immediately.`,
                  `${pendingAction.item.identifier_raw} को निलंबित करने की पुष्टि करें? सक्रिय सत्र तुरंत बंद कर दिए जाएँगे।`
                )
              : t(
                  `Confirm reactivating ${pendingAction.item.identifier_raw}? Eligibility will be re-checked before activation.`,
                  `${pendingAction.item.identifier_raw} को पुनः सक्रिय करने की पुष्टि करें? सक्रिय करने से पहले पात्रता पुनः जाँची जाएगी।`
                )}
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

        {searchIncomplete && (
          <p role="alert" className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
            {t("Search results may be incomplete because the safety scan limit was reached. Enter a more specific ID or name.", "सुरक्षा सीमा पूरी होने से खोज परिणाम अधूरे हो सकते हैं। कृपया अधिक स्पष्ट आईडी या नाम दर्ज करें।")}
          </p>
        )}

        <div className="overflow-x-auto">
          {loading ? (
            <p className="text-sm text-slate-500">{t("Loading...", "लोड हो रहा है...")}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500">
              {searchIncomplete
                ? t("No matches found inside the scanned slice — refine your search to check remaining records.", "जाँचे गए हिस्से में कोई मिलान नहीं मिला — अधिक स्पष्ट खोज करें।")
                : t("No school login IDs match your filter.", "कोई लॉगिन आईडी नहीं मिली।")}
            </p>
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
                    <td className="py-2 pr-3">{item.profiles?.display_name || t("Linked School Account", "संबद्ध विद्यालय खाता")}</td>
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
        ) : (
          <>
            {auditPartial && (
              <p role="alert" className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                {t(
                  "Showing only the latest 2,000 events scanned — older Login ID events may exist. Open Full Activity History for complete records.",
                  "केवल नवीनतम 2,000 घटनाएँ जाँची गईं — पुरानी घटनाएँ मौजूद हो सकती हैं। पूरा ऑडिट इतिहास खोलें।"
                )}
              </p>
            )}
            {auditItems.length === 0 ? (
              <p className="text-xs text-slate-500">
                {auditPartial
                  ? t("No Login ID events appeared in the latest 2,000 events scanned.", "नवीनतम 2,000 घटनाओं में कोई लॉगिन आईडी घटना नहीं मिली।")
                  : t("No login ID activity events recorded yet.", "अभी कोई ऑडिट घटना दर्ज नहीं है।")}
              </p>
            ) : (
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
