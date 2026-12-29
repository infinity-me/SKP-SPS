"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Home,
  BookOpen,
  CheckSquare,
  CreditCard,
  HelpCircle,
  LogOut,
  FileDown,
  AlertCircle,
  CheckCircle2,
  Globe,
} from "lucide-react";

type TabId = "home" | "academics" | "tasks" | "fees" | "help";

interface ChildLink {
  studentId: string;
  fullName: string;
  admissionNo: string;
  relationship: string;
  scopes: string[];
}

interface OverviewPayload {
  student: {
    studentId: string;
    fullName: string;
    admissionNo: string;
    className: string | null;
    sectionName: string | null;
    rollNo: number | null;
  };
  hasAcademicScope?: boolean;
  hasFinanceScope?: boolean;
  attendance: { ratePercent: number | null; numerator: number; denominator: number } | null;
  reports: Array<{ id: string; revision: number; state: string; is_current: boolean; snapshot: { examinationName?: string; percentage?: number; grade?: string }; released_at: string }>;
  upcomingAssignments: Array<{ id: string; title: string; due_at: string | null; subjects?: { name?: string } }>;
  classNotices: Array<{ id: string; title: string; body: string; published_at: string }>;
  pendingFeePaise: number | null;
}

/**
 * ONE Combined Family Experience shared by `/student` and `/parent`.
 * Preserves strictly separate Student vs Guardian identities & server-verified scopes.
 * Uses AbortController + requestToken guard so switching siblings NEVER paints stale data!
 */
export default function FamilyPortal({ mode }: { mode: "student" | "guardian" }) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("home");
  const [locale, setLocale] = useState<"en" | "hi">("en");
  const [children, setChildren] = useState<ChildLink[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [familyData, setFamilyData] = useState<{
    leaves: Array<{ id: string; starts_on: string; ends_on: string; reason: string; status: string }>;
    consents: Array<{ id: string; title: string; activity_details: string; deadline_at: string | null }>;
    consentResponses: Array<{ form_id: string; decision: string }>;
    ptmSlots: Array<{ id: string; slot_date: string; starts_at: string; ends_at: string; room_label: string | null; status: string; booked_by_profile_id: string | null; profiles?: { display_name?: string } }>;
    cases: Array<{ id: string; case_ref: string; category: string; subject: string; status: string; is_confidential: boolean; family_case_messages?: Array<{ id: string; body: string; created_at: string }> }>;
    inbox: Array<{ id: string; title: string; body: string; read_at: string | null; created_at: string }>;
  } | null>(null);
  const [timetable, setTimetable] = useState<Array<{ id: string; day_of_week: number; subjects?: { name?: string }; period_slots?: { label?: string; starts_at?: string } }>>([]);
  const [learning, setLearning] = useState<{ assignments: Array<{ id: string; title: string; instructions: string; due_at: string | null; state: string }>; quizzes: Array<{ id: string; title: string; attempt_limit: number; answersReleased: boolean }> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Leave & help forms
  const [leaveForm, setLeaveForm] = useState({ startsOn: "", endsOn: "", reason: "" });
  const [caseForm, setCaseForm] = useState({ category: "help", subject: "", body: "", isConfidential: false });

  // Stale-response guard across rapid sibling switches!
  const abortRef = useRef<AbortController | null>(null);
  const reqTokenRef = useRef(0);

  const t = (en: string, hi: string) => (locale === "hi" ? hi : en);

  // Load authorised children list (for guardian) or direct student overview
  useEffect(() => {
    let active = true;
    (async () => {
      if (mode === "guardian") {
        const r = await fetch("/api/v1/me/children", { credentials: "same-origin", cache: "no-store" });
        const j = await r.json().catch(() => null) as any;
        if (!active) return;
        if (!r.ok) { setError(j?.message || "Please sign in with your linked parent account."); setLoading(false); return; }
        const items: ChildLink[] = j?.items ?? [];
        setChildren(items);
        if (items.length > 0) setSelectedChildId(items[0].studentId);
        else setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [mode]);

  const loadForTarget = useCallback(async (childId: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const token = ++reqTokenRef.current;

    // Immediately purge prior child's cached view so zero stale cross-child leakage!
    setOverview(null);
    setFamilyData(null);
    setTimetable([]);
    setLearning(null);
    setError("");
    setLoading(true);

    try {
      const ovUrl = mode === "student" ? "/api/v1/me/student/overview" : `/api/v1/me/children/${encodeURIComponent(childId)}/overview`;
      const q = mode === "guardian" && childId ? `?studentId=${encodeURIComponent(childId)}` : "";

      const [ovR, famR, ttR, lrR] = await Promise.all([
        fetch(ovUrl, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
        fetch(`/api/v1/family${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
        fetch(`/api/v1/me/timetable${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
        fetch(`/api/v1/learning${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
      ]);

      if (token !== reqTokenRef.current) return; // Discard stale sibling response!

      const ov = await ovR.json().catch(() => null) as any;
      if (!ovR.ok || !ov?.success) {
        setError(ov?.message || "Unable to load your family dashboard right now.");
        return;
      }
      setOverview(ov);
      const fam = await famR.json().catch(() => null) as any;
      const tt = await ttR.json().catch(() => null) as any;
      const lr = await lrR.json().catch(() => null) as any;
      if (token !== reqTokenRef.current) return;
      if (fam?.success) setFamilyData(fam);
      if (tt?.success) setTimetable(tt.entries ?? []);
      if (lr?.success) setLearning(lr);
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      if (token === reqTokenRef.current) setError("Could not load dashboard. Please retry.");
    } finally {
      if (token === reqTokenRef.current) setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (mode === "student") loadForTarget("");
    else if (selectedChildId) loadForTarget(selectedChildId);
  }, [mode, selectedChildId, loadForTarget]);

  const postFamily = async (payload: Record<string, unknown>, okMsg: string) => {
    setError(""); setMsg("");
    const r = await fetch("/api/v1/family", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "Could not save request."); return; }
    setMsg(okMsg);
    await loadForTarget(mode === "guardian" ? selectedChildId : "");
  };

  const handleLogout = async () => {
    abortRef.current?.abort();
    setOverview(null);
    setFamilyData(null);
    try { await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }); } catch {}
    sessionStorage.clear();
    router.push("/login");
  };

  const activeChildParam = mode === "guardian" && selectedChildId ? `?studentId=${encodeURIComponent(selectedChildId)}` : "";

  const tabs: Array<{ id: TabId; label: string; icon: typeof Home }> = [
    { id: "home", label: t("Home", "होम"), icon: Home },
    { id: "academics", label: t("Academics", "पढ़ाई"), icon: BookOpen },
    { id: "tasks", label: t("Tasks", "अवकाश व PTM"), icon: CheckSquare },
    { id: "fees", label: t("Fees", "शुल्क"), icon: CreditCard },
    { id: "help", label: t("Help", "सूचना व मदद"), icon: HelpCircle },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-24 lg:pb-12">
      <header className="bg-[#183451] text-white sticky top-0 z-30 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-bold">
              {mode === "guardian" ? t("Parent / Guardian Portal", "अभिभावक पोर्टल") : t("Student Portal", "छात्र पोर्टल")}
            </p>
            <h1 className="text-base sm:text-lg font-heading font-bold">SKP Sainik Public School</h1>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {mode === "guardian" && children.length > 0 && (
              <label className="sr-only" htmlFor="child-switcher">Select Child</label>
            )}
            {mode === "guardian" && children.length > 0 && (
              <select
                id="child-switcher"
                value={selectedChildId}
                onChange={(e) => setSelectedChildId(e.target.value)}
                className="min-h-[40px] rounded-xl bg-white text-[#183451] text-sm font-semibold px-3"
              >
                {children.map((c) => (
                  <option key={c.studentId} value={c.studentId}>
                    {c.fullName} ({c.admissionNo})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setLocale((l) => (l === "en" ? "hi" : "en"))}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
            >
              <Globe size={14} /> {locale === "en" ? "हिन्दी" : "EN"}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
            >
              <LogOut size={14} /> {t("Sign out", "लॉग आउट")}
            </button>
          </div>
        </div>

        {/* Desktop top tab bar */}
        <nav aria-label="Family portal navigation" className="hidden sm:flex max-w-5xl mx-auto px-4 gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[44px] px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition-colors ${
                  active ? "border-[#D4AF37] text-white" : "border-transparent text-white/75 hover:text-white"
                }`}
              >
                <Icon size={16} /> {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {error && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2 items-center">
            <AlertCircle size={18} /> {error}
          </div>
        )}
        {msg && (
          <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2 items-center">
            <CheckCircle2 size={18} /> {msg}
          </div>
        )}

        {loading ? (
          <div className="p-8 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">{t("Loading your records…", "जानकारी लोड हो रही है…")}</div>
        ) : !overview ? (
          <div className="p-8 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">
            {mode === "guardian"
              ? t("No verified children are linked to this account yet. Contact the school office to link your child.", "इस खाते से अभी कोई सत्यापित छात्र जुड़ा नहीं है। स्कूल कार्यालय से संपर्क करें।")
              : t("No active student record found.", "कोई सक्रिय छात्र रिकॉर्ड नहीं मिला।")}
          </div>
        ) : (
          <>
            {/* Active Student Identity Strip */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-heading font-bold text-[#183451] text-lg">{overview.student.fullName}</p>
                <p className="text-xs text-slate-500">
                  Adm. No. <span className="font-mono">{overview.student.admissionNo}</span>
                  {overview.student.className ? ` · ${overview.student.className} - ${overview.student.sectionName}` : ""}
                  {overview.student.rollNo != null ? ` · Roll ${overview.student.rollNo}` : ""}
                </p>
              </div>
              {overview.pendingFeePaise != null && overview.pendingFeePaise > 0 && (
                <button
                  type="button"
                  onClick={() => setTab("fees")}
                  className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold"
                >
                  {t("Pending Dues", "बकाया शुल्क")}: ₹{(overview.pendingFeePaise / 100).toLocaleString("en-IN")}
                </button>
              )}
            </div>

            {tab === "home" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <p className="text-xs font-bold uppercase text-slate-500">{t("Attendance", "उपस्थिति")}</p>
                  <p className="text-2xl font-black text-[#183451] mt-2">
                    {overview.attendance?.ratePercent != null ? `${overview.attendance.ratePercent.toFixed(2)}%` : t("Not recorded", "अभी उपलब्ध नहीं")}
                  </p>
                  {overview.attendance && overview.attendance.denominator > 0 && (
                    <p className="text-xs text-slate-500 mt-1">
                      {overview.attendance.numerator} / {overview.attendance.denominator} {t("counted days", "दिन")}
                    </p>
                  )}
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <p className="text-xs font-bold uppercase text-slate-500">{t("Published Reports", "प्रकाशित रिपोर्ट")}</p>
                  <p className="text-2xl font-black text-[#183451] mt-2">{overview.reports.length}</p>
                  <button type="button" onClick={() => setTab("academics")} className="text-xs font-bold text-[#183451] underline mt-1">
                    {t("View & Download PDF", "देखें व PDF डाउनलोड करें")}
                  </button>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <p className="text-xs font-bold uppercase text-slate-500">{t("Fees Due", "बकाया शुल्क")}</p>
                  <p className="text-2xl font-black text-[#183451] mt-2">
                    {overview.pendingFeePaise != null ? `₹${(overview.pendingFeePaise / 100).toLocaleString("en-IN")}` : t("Restricted", "सीमित")}
                  </p>
                  {overview.pendingFeePaise != null && (
                    <Link href={`/student/fees${activeChildParam}`} className="text-xs font-bold text-[#183451] underline mt-1 inline-block">
                      {t("Open Fees & Receipts", "शुल्क व रसीदें खोलें")}
                    </Link>
                  )}
                </div>
              </div>
            )}

            {tab === "academics" && (
              <div className="space-y-5">
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-bold text-[#183451]">{t("Report Cards & Revisions", "रिपोर्ट कार्ड")}</h2>
                  {overview.reports.length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No report cards have been published yet.", "अभी कोई रिपोर्ट कार्ड प्रकाशित नहीं हुआ है।")}</p>
                  ) : (
                    <div className="space-y-2">
                      {overview.reports.map((rep) => (
                        <div key={rep.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                          <div>
                            <strong>{rep.snapshot.examinationName || "Term Exam"}</strong> · Rev {rep.revision}
                            {rep.state === "superseded" && <span className="ml-2 text-xs font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">Superseded</span>}
                            <div className="text-xs text-slate-600">
                              {rep.snapshot.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "—"} {rep.snapshot.grade ? `· Grade ${rep.snapshot.grade}` : ""}
                            </div>
                          </div>
                          <a
                            href={`/api/v1/reports/${rep.id}/pdf`}
                            className="min-h-[40px] px-3.5 rounded-xl bg-[#183451] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <FileDown size={14} /> {t("Download PDF", "PDF डाउनलोड")}
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-bold text-[#183451]">{t("Homework & Practice Quizzes", "गृहकार्य व अभ्यास क्विज़")}</h2>
                  {(learning?.assignments ?? []).length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No active assignments.", "अभी कोई गृहकार्य नहीं है।")}</p>
                  ) : (
                    learning!.assignments.map((a) => (
                      <div key={a.id} className="p-3 rounded-xl border border-slate-100 text-sm">
                        <p className="font-semibold text-[#183451]">{a.title}</p>
                        <p className="text-xs text-slate-600">{a.instructions}</p>
                      </div>
                    ))
                  )}
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
                  <h2 className="font-bold text-[#183451]">{t("Class Timetable", "समय सारिणी")}</h2>
                  {timetable.length === 0 ? (
                    <p className="text-sm text-slate-500">{t("Timetable not published yet.", "समय सारिणी अभी प्रकाशित नहीं हुई है।")}</p>
                  ) : (
                    timetable.map((e) => (
                      <p key={e.id} className="text-xs text-slate-700">
                        Day {e.day_of_week} · {e.period_slots?.label} ({e.period_slots?.starts_at?.slice(0, 5)}) — <strong>{e.subjects?.name}</strong>
                      </p>
                    ))
                  )}
                </section>
              </div>
            )}

            {tab === "tasks" && (
              <div className="space-y-5">
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-bold text-[#183451]">{t("Request Student Leave", "अवकाश अनुरोध")}</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input type="date" className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" value={leaveForm.startsOn} onChange={(e) => setLeaveForm({ ...leaveForm, startsOn: e.target.value })} />
                    <input type="date" className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" value={leaveForm.endsOn} onChange={(e) => setLeaveForm({ ...leaveForm, endsOn: e.target.value })} />
                  </div>
                  <input className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" placeholder={t("Reason for leave", "अवकाश का कारण")} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
                  <button
                    type="button"
                    onClick={() => postFamily({ action: "submit_leave", studentId: overview.student.studentId, ...leaveForm }, t("Leave request submitted.", "अवकाश अनुरोध भेजा गया।"))}
                    className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold"
                  >
                    {t("Submit Leave Request", "अनुरोध भेजें")}
                  </button>
                  <div className="space-y-1 pt-2">
                    {(familyData?.leaves ?? []).map((l) => (
                      <p key={l.id} className="text-xs text-slate-600">{l.starts_on} → {l.ends_on}: {l.reason} · <strong className="uppercase">{l.status}</strong></p>
                    ))}
                  </div>
                </section>

                {mode === "guardian" && (
                  <>
                    <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <h2 className="font-bold text-[#183451]">{t("Activity Consents", "सहमति प्रपत्र")}</h2>
                      {(familyData?.consents ?? []).length === 0 ? <p className="text-sm text-slate-500">{t("No open consent forms.", "कोई सहमति प्रपत्र नहीं है।")}</p> : familyData!.consents.map((cf) => {
                        const existing = familyData!.consentResponses.find((r) => r.form_id === cf.id);
                        return (
                          <div key={cf.id} className="p-3 rounded-xl border border-slate-200 text-sm flex flex-wrap items-center justify-between gap-2">
                            <div><strong>{cf.title}</strong><p className="text-xs text-slate-600">{cf.activity_details}</p></div>
                            {existing ? <span className="text-xs font-bold uppercase text-emerald-700">{existing.decision}</span> : (
                              <div className="flex gap-2">
                                <button type="button" onClick={() => postFamily({ action: "respond_consent", formId: cf.id, studentId: overview.student.studentId, decision: "approved" }, "Consent approved.")} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Approve</button>
                                <button type="button" onClick={() => postFamily({ action: "respond_consent", formId: cf.id, studentId: overview.student.studentId, decision: "declined" }, "Consent declined.")} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">Decline</button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </section>

                    <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <h2 className="font-bold text-[#183451]">{t("Book PTM Slot", "PTM समय बुक करें")}</h2>
                      {(familyData?.ptmSlots ?? []).length === 0 ? <p className="text-sm text-slate-500">{t("No open PTM slots published yet.", "अभी कोई PTM समय उपलब्ध नहीं है।")}</p> : familyData!.ptmSlots.map((slot) => (
                        <div key={slot.id} className="p-3 rounded-xl border border-slate-200 text-sm flex flex-wrap items-center justify-between gap-2">
                          <span>{slot.slot_date} · {slot.starts_at.slice(0, 5)}–{slot.ends_at.slice(0, 5)} {slot.room_label ? `(${slot.room_label})` : ""}</span>
                          {slot.status === "open" ? (
                            <button type="button" onClick={() => postFamily({ action: "book_ptm_slot", slotId: slot.id, studentId: overview.student.studentId }, "PTM slot confirmed.")} className="px-3 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold">Book</button>
                          ) : (
                            <span className="text-xs font-bold text-emerald-700 uppercase">{slot.status}</span>
                          )}
                        </div>
                      ))}
                    </section>
                  </>
                )}
              </div>
            )}

            {tab === "fees" && (
              <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                <h2 className="font-bold text-[#183451]">{t("Fees & Receipts", "शुल्क व रसीदें")}</h2>
                {overview.pendingFeePaise == null ? (
                  <p className="text-sm text-slate-600">{t("Finance viewing is not enabled on your guardian link.", "इस खाते को शुल्क विवरण देखने की अनुमति नहीं है।")}</p>
                ) : (
                  <>
                    <p className="text-lg font-bold text-[#183451]">
                      {t("Current Pending Dues", "वर्तमान बकाया")}: ₹{(overview.pendingFeePaise / 100).toLocaleString("en-IN")}
                    </p>
                    <p className="text-xs text-slate-600">
                      {t("Manual bank payments stay pending until the school accounts office verifies the bank credit.", "भुगतान तब तक लंबित रहता है जब तक विद्यालय लेखा विभाग इसकी पुष्टि न कर दे।")}
                    </p>
                    <Link href={`/student/fees${activeChildParam}`} className="inline-flex min-h-[44px] items-center px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">
                      {t("Open Full Fees & Receipts", "पूरा शुल्क व रसीद पृष्ठ खोलें")}
                    </Link>
                  </>
                )}
              </section>
            )}

            {tab === "help" && (
              <div className="space-y-5">
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
                  <h2 className="font-bold text-[#183451]">{t("Class Notices & Inbox", "कक्षा सूचनाएँ व इनबॉक्स")}</h2>
                  {(familyData?.inbox ?? []).length === 0 && overview.classNotices.length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No notices or alerts yet.", "अभी कोई सूचना नहीं है।")}</p>
                  ) : (
                    <div className="space-y-2">
                      {overview.classNotices.map((n) => (
                        <div key={n.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-sm">
                          <p className="font-semibold text-[#183451]">{n.title}</p>
                          <p className="text-xs text-slate-600">{n.body}</p>
                        </div>
                      ))}
                      {(familyData?.inbox ?? []).map((m) => (
                        <div key={m.id} className="p-3 rounded-xl border border-slate-200 text-sm">
                          <p className="font-semibold text-[#183451]">{m.title}</p>
                          <p className="text-xs text-slate-600">{m.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-bold text-[#183451]">{t("Submit Feedback, Help Request, or Confidential Grievance", "सहायता या गोपनीय शिकायत भेजें")}</h2>
                  <select className="min-h-[44px] w-full max-w-xs rounded-xl border border-slate-300 px-3 text-sm" value={caseForm.category} onChange={(e) => setCaseForm({ ...caseForm, category: e.target.value })}>
                    <option value="help">Help Request</option>
                    <option value="feedback">Feedback</option>
                    <option value="attendance_correction">Attendance Correction Request</option>
                    <option value="grievance">Confidential Grievance (Principal only)</option>
                  </select>
                  <input className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" placeholder="Subject" value={caseForm.subject} onChange={(e) => setCaseForm({ ...caseForm, subject: e.target.value })} />
                  <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Details…" value={caseForm.body} onChange={(e) => setCaseForm({ ...caseForm, body: e.target.value })} />
                  <button
                    type="button"
                    onClick={() =>
                      postFamily(
                        { action: "open_case", ...caseForm, studentId: overview.student.studentId },
                        "Submitted privately to the school."
                      )
                    }
                    className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold"
                  >
                    {t("Submit Privately", "गोपनीय रूप से भेजें")}
                  </button>
                  {(familyData?.cases ?? []).map((c) => (
                    <div key={c.id} className="p-3 rounded-xl border border-slate-200 text-xs">
                      <strong>{c.case_ref}</strong> · {c.subject} · <span className="uppercase font-bold">{c.status}</span>
                    </div>
                  ))}
                </section>
              </div>
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom 5-Tab Navigation */}
      <nav aria-label="Mobile family navigation" className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 flex justify-around">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[56px] flex-1 flex flex-col items-center justify-center text-[10px] font-bold ${
                active ? "text-[#183451]" : "text-slate-500"
              }`}
            >
              <Icon size={18} />
              <span className="mt-0.5 truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
