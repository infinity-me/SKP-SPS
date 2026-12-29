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
  RefreshCcw,
  Upload,
  CheckCheck,
  Bell,
} from "lucide-react";
import FamilyDepartmentsCard from "./FamilyDepartmentsCard";

type TabId = "home" | "academics" | "tasks" | "fees" | "help";
const VALID_TABS: readonly TabId[] = ["home", "academics", "tasks", "fees", "help"];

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
  reports: Array<{
    id: string;
    revision: number;
    state: string;
    is_current: boolean;
    snapshot: { examinationName?: string; percentage?: number; grade?: string };
    released_at: string;
  }>;
  upcomingAssignments: Array<{ id: string; title: string; due_at: string | null; subjects?: { name?: string } }>;
  classNotices: Array<{ id: string; title: string; body: string; published_at: string }>;
  pendingFeePaise: number | null;
}

interface LearningAssignment {
  id: string;
  title: string;
  instructions: string;
  due_at: string | null;
  max_score?: number | null;
  allow_late?: boolean;
  state: string;
  subjects?: { name?: string };
}

interface LearningSubmission {
  id: string;
  assignment_id: string;
  revision_no: number;
  text_body: string | null;
  file_name: string | null;
  file_size: number | null;
  status: string;
  is_late: boolean;
  score: number | null;
  feedback: string | null;
  feedback_released_at: string | null;
  submitted_at: string;
}

interface QuizQuestion {
  id: string;
  questionType: "mcq" | "true_false" | "short";
  prompt: string;
  options: string[];
  maxMarks: number;
  correctAnswer?: string;
  explanation?: string;
}

interface LearningQuiz {
  id: string;
  title: string;
  instructions?: string;
  attempt_limit: number;
  answersReleased: boolean;
  questions?: QuizQuestion[];
}

interface QuizAttempt {
  id: string;
  quiz_id: string;
  attempt_no: number;
  score: number | null;
  max_score: number | null;
  needs_teacher_review: boolean;
  status: string;
  submitted_at: string;
}

interface InboxItem {
  id: string;
  eventKey: string;
  category: string;
  studentId: string | null;
  subjectType: string;
  title: string;
  body: string;
  actionLink: string | null;
  readAt: string | null;
  createdAt: string;
}

interface PrefRow {
  id: string;
  channel: "in_app" | "email" | "whatsapp" | "push";
  category: string;
  enabled: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  digest_enabled: boolean;
  preferred_locale: "en" | "hi" | null;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

/**
 * ONE Combined Family Experience shared by `/student` and `/parent`.
 * - Preserves strictly separate Student vs Guardian identities & server-verified scopes.
 * - Supports deep-links `/parent?tab=academics&child=<id>` & `/parent?tab=tasks&child=<id>`,
 *   validating `child` against the server-authorised list (never falling back to sibling 0!).
 * - Uses AbortController + requestToken guard so switching siblings, revocation, or logout
 *   aborts late requests and clears private state immediately.
 */
export default function FamilyPortal({ mode }: { mode: "student" | "guardian" }) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("home");
  const [locale, setLocale] = useState<"en" | "hi">("en");
  const [children, setChildren] = useState<ChildLink[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [childLinkError, setChildLinkError] = useState<string>("");
  const [urlInitialised, setUrlInitialised] = useState(false);

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [familyData, setFamilyData] = useState<{
    leaves: Array<{ id: string; starts_on: string; ends_on: string; reason: string; status: string }>;
    consents: Array<{ id: string; title: string; activity_details: string; deadline_at: string | null }>;
    consentResponses: Array<{ form_id: string; decision: string }>;
    ptmSlots: Array<{
      id: string;
      slot_date: string;
      starts_at: string;
      ends_at: string;
      room_label: string | null;
      status: string;
      booked_by_profile_id: string | null;
      booked_student_id?: string | null;
      profiles?: { display_name?: string };
    }>;
    cases: Array<{
      id: string;
      case_ref: string;
      category: string;
      subject: string;
      status: string;
      is_confidential: boolean;
      family_case_messages?: Array<{ id: string; body: string; created_at: string }>;
    }>;
  } | null>(null);

  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [inboxStatusFilter, setInboxStatusFilter] = useState<"all" | "unread" | "read">("all");
  const [inboxTopicFilter, setInboxTopicFilter] = useState<string>("all");
  const [prefs, setPrefs] = useState<PrefRow[]>([]);
  const [prefDraft, setPrefDraft] = useState({
    channel: "email" as "email" | "whatsapp",
    enabled: false,
    quietHoursStart: "21:00",
    quietHoursEnd: "07:00",
    digestEnabled: false,
    preferredLocale: "en" as "en" | "hi",
  });

  const [timetable, setTimetable] = useState<
    Array<{ id: string; day_of_week: number; subjects?: { name?: string }; period_slots?: { label?: string; starts_at?: string } }>
  >([]);
  const [learning, setLearning] = useState<{
    assignments: LearningAssignment[];
    submissions: LearningSubmission[];
    quizzes: LearningQuiz[];
    attempts: QuizAttempt[];
  } | null>(null);

  const [hwDrafts, setHwDrafts] = useState<
    Record<string, { text: string; file: File | null; idempotencyKey: string; busy: boolean }>
  >({});
  const [quizDrafts, setQuizDrafts] = useState<Record<string, Record<string, string>>>({});
  const [quizBusyId, setQuizBusyId] = useState<string>("");
  const [rescheduleSourceId, setRescheduleSourceId] = useState<string>("");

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

  const syncUrl = useCallback(
    (nextTab: TabId, nextChildId?: string) => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      params.set("tab", nextTab);
      if (mode === "guardian" && nextChildId) {
        params.set("child", nextChildId);
        params.delete("studentId");
      } else if (mode === "student") {
        params.delete("child");
        params.delete("studentId");
      }
      window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
    },
    [mode]
  );

  // Read URL deep-link (?tab=&child=) and strictly validate `child` against authorised list
  useEffect(() => {
    let active = true;
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const rawTab = params.get("tab") as TabId | null;
    if (rawTab && VALID_TABS.includes(rawTab)) setTab(rawTab);
    const requestedChild = params.get("child") || params.get("studentId") || "";

    (async () => {
      if (mode === "guardian") {
        const r = await fetch("/api/v1/me/children", { credentials: "same-origin", cache: "no-store" });
        const j = (await r.json().catch(() => null)) as { items?: ChildLink[]; message?: string } | null;
        if (!active) return;
        if (!r.ok) {
          setError(j?.message || t("Please sign in with your linked parent account.", "कृपया अपने जुड़े अभिभावक खाते से लॉगिन करें।"));
          setLoading(false);
          setUrlInitialised(true);
          return;
        }
        const items: ChildLink[] = j?.items ?? [];
        setChildren(items);
        if (requestedChild) {
          const match = items.find((c) => c.studentId === requestedChild);
          if (!match) {
            // Strict U5 invariant: NEVER fall back to sibling[0] for an inaccessible/invalid link!
            setSelectedChildId("");
            setChildLinkError(
              t(
                "You do not have active permission to view the requested child profile. Choose one of your linked children above or contact the school office.",
                "आपके पास इस छात्र विवरण को देखने की अनुमति नहीं है। ऊपर से अपना जुड़ा हुआ बच्चा चुनें या स्कूल कार्यालय से संपर्क करें।"
              )
            );
            setLoading(false);
          } else {
            setChildLinkError("");
            setSelectedChildId(match.studentId);
          }
        } else if (items.length > 0) {
          setSelectedChildId(items[0].studentId);
        } else {
          setLoading(false);
        }
      }
      setUrlInitialised(true);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const loadForTarget = useCallback(
    async (childId: string, statusF = inboxStatusFilter, topicF = inboxTopicFilter) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const token = ++reqTokenRef.current;

      // Immediately purge prior child's cached state so zero stale cross-child leakage!
      setOverview(null);
      setFamilyData(null);
      setTimetable([]);
      setLearning(null);
      setInboxItems([]);
      setError("");
      setLoading(true);

      try {
        const ovUrl =
          mode === "student"
            ? "/api/v1/me/student/overview"
            : `/api/v1/me/children/${encodeURIComponent(childId)}/overview`;
        const q = mode === "guardian" && childId ? `?studentId=${encodeURIComponent(childId)}` : "";
        const inboxQs = new URLSearchParams();
        if (mode === "guardian" && childId) inboxQs.set("studentId", childId);
        if (statusF !== "all") inboxQs.set("status", statusF);
        if (topicF !== "all") inboxQs.set("topic", topicF);

        const [ovR, famR, ttR, lrR, ibR] = await Promise.all([
          fetch(ovUrl, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
          fetch(`/api/v1/family${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
          fetch(`/api/v1/me/timetable${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
          fetch(`/api/v1/learning${q}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
          fetch(`/api/v1/me/inbox?${inboxQs.toString()}`, { credentials: "same-origin", cache: "no-store", signal: ctrl.signal }),
        ]);

        if (token !== reqTokenRef.current) return;

        const ov = (await ovR.json().catch(() => null)) as (OverviewPayload & { success?: boolean; message?: string }) | null;
        if (!ovR.ok || !ov?.success) {
          setError(ov?.message || t("Unable to load your family dashboard right now.", "डैशबोर्ड लोड नहीं हो सका।"));
          return;
        }
        setOverview(ov);

        const [fam, tt, lr, ib] = await Promise.all([
          famR.json().catch(() => null) as Promise<any>,
          ttR.json().catch(() => null) as Promise<any>,
          lrR.json().catch(() => null) as Promise<any>,
          ibR.json().catch(() => null) as Promise<{ success?: boolean; unreadCount?: number; items?: InboxItem[]; preferences?: PrefRow[] } | null>,
        ]);
        if (token !== reqTokenRef.current) return;
        if (fam?.success) setFamilyData(fam);
        if (tt?.success) setTimetable(tt.entries ?? []);
        if (lr?.success) setLearning(lr);
        if (ib?.success) {
          setInboxItems(ib.items ?? []);
          setUnreadCount(ib.unreadCount ?? 0);
          setPrefs(ib.preferences ?? []);
        }
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        if (token === reqTokenRef.current) setError(t("Could not load dashboard. Please retry.", "डैशबोर्ड लोड नहीं हो सका। पुनः प्रयास करें।"));
      } finally {
        if (token === reqTokenRef.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode]
  );

  useEffect(() => {
    if (!urlInitialised) return;
    if (mode === "student") loadForTarget("");
    else if (selectedChildId) loadForTarget(selectedChildId);
  }, [mode, selectedChildId, urlInitialised, loadForTarget]);

  const handleTabChange = (next: TabId) => {
    setTab(next);
    syncUrl(next, selectedChildId);
  };

  const handleChildChange = (nextId: string) => {
    setChildLinkError("");
    setRescheduleSourceId("");
    setSelectedChildId(nextId);
    syncUrl(tab, nextId);
  };

  const postFamily = async (payload: Record<string, unknown>, okMsg: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/family", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not save request.", "अनुरोध सहेजा नहीं जा सका।"));
      return;
    }
    setMsg(okMsg);
    setRescheduleSourceId("");
    await loadForTarget(mode === "guardian" ? selectedChildId : "");
  };

  const submitHomework = async (assignmentId: string) => {
    const current = hwDrafts[assignmentId] ?? {
      text: "",
      file: null,
      idempotencyKey: `hw-${assignmentId.slice(0, 8)}-${Date.now()}`,
      busy: false,
    };
    if (!current.text.trim() && !current.file) {
      setError(t("Write your answer or attach a PDF, JPEG, or PNG file (max 4 MB).", "उत्तर लिखें या PDF/JPEG/PNG फ़ाइल जोड़ें।"));
      return;
    }
    if (current.file && current.file.size > 4 * 1024 * 1024) {
      setError(t("Attachment must be 4 MB or smaller.", "फ़ाइल 4 MB से छोटी होनी चाहिए।"));
      return;
    }
    setHwDrafts((prev) => ({ ...prev, [assignmentId]: { ...current, busy: true } }));
    setError("");
    setMsg("");
    try {
      let fileBase64: string | undefined;
      let fileName: string | undefined;
      if (current.file) {
        fileBase64 = await fileToBase64(current.file);
        fileName = current.file.name;
      }
      const r = await fetch("/api/v1/learning", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_assignment",
          assignmentId,
          textBody: current.text.trim() || undefined,
          fileBase64,
          fileName,
          idempotencyKey: current.idempotencyKey,
        }),
      });
      const j = (await r.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        replayed?: boolean;
        submission?: { revision_no: number; submitted_at: string };
      } | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Upload could not complete. Retry safely using the same button.", "जमा नहीं हो सका। इसी बटन से पुनः प्रयास करें।"));
        setHwDrafts((prev) => ({ ...prev, [assignmentId]: { ...current, busy: false } }));
        return;
      }
      setMsg(
        j.replayed
          ? t("Submission already recorded safely (duplicate retry ignored).", "यह गृहकार्य पहले से सुरक्षित रूप से दर्ज है।")
          : t(`Homework submitted (Revision ${j.submission?.revision_no ?? 1}).`, `गृहकार्य जमा हो गया (संस्करण ${j.submission?.revision_no ?? 1})।`)
      );
      setHwDrafts((prev) => {
        const next = { ...prev };
        delete next[assignmentId];
        return next;
      });
      await loadForTarget("");
    } catch {
      setError(t("Connection interrupted. Retry to send safely without creating a duplicate.", "कनेक्शन टूट गया। बिना डुप्लिकेट बने पुनः प्रयास करें।"));
      setHwDrafts((prev) => ({ ...prev, [assignmentId]: { ...current, busy: false } }));
    }
  };

  const submitQuiz = async (quizId: string) => {
    setQuizBusyId(quizId);
    setError("");
    setMsg("");
    try {
      const r = await fetch("/api/v1/learning", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_quiz_attempt",
          quizId,
          answers: quizDrafts[quizId] ?? {},
        }),
      });
      const j = (await r.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        attempt?: { attempt_no: number; score: number; max_score: number; needs_teacher_review: boolean };
      } | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Could not submit quiz attempt.", "क्विज़ जमा नहीं हो सका।"));
        return;
      }
      setMsg(
        j.attempt?.needs_teacher_review
          ? t("Quiz submitted! Short answers are awaiting teacher review.", "क्विज़ जमा हुआ! संक्षिप्त उत्तर शिक्षक जाँच में हैं।")
          : t(`Quiz submitted! Auto score: ${j.attempt?.score ?? 0} / ${j.attempt?.max_score ?? 0}.`, `क्विज़ जमा हुआ! अंक: ${j.attempt?.score ?? 0} / ${j.attempt?.max_score ?? 0}`)
      );
      await loadForTarget("");
    } finally {
      setQuizBusyId("");
    }
  };

  const inboxAction = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/me/inbox", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string; markedCount?: number } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not update inbox.", "इनबॉक्स अपडेट नहीं हो सका।"));
      return;
    }
    setMsg(okText);
    await loadForTarget(mode === "guardian" ? selectedChildId : "");
  };

  const handleLogout = async () => {
    abortRef.current?.abort();
    setOverview(null);
    setFamilyData(null);
    setInboxItems([]);
    setUnreadCount(0);
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {}
    sessionStorage.clear();
    router.push("/login");
  };

  const activeChildParam = mode === "guardian" && selectedChildId ? `?studentId=${encodeURIComponent(selectedChildId)}` : "";

  const tabs: Array<{ id: TabId; label: string; icon: typeof Home; badge?: number }> = [
    { id: "home", label: t("Home", "होम"), icon: Home },
    { id: "academics", label: t("Academics", "पढ़ाई"), icon: BookOpen },
    { id: "tasks", label: t("Tasks", "अवकाश व PTM"), icon: CheckSquare },
    { id: "fees", label: t("Fees", "शुल्क"), icon: CreditCard },
    { id: "help", label: t("Inbox", "इनबॉक्स"), icon: HelpCircle, badge: unreadCount },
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
              <>
                <label className="sr-only" htmlFor="child-switcher">{t("Select child", "बच्चा चुनें")}</label>
                <select
                  id="child-switcher"
                  value={selectedChildId}
                  onChange={(e) => handleChildChange(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-white text-[#183451] text-sm font-semibold px-3"
                >
                  {!selectedChildId && <option value="">{t("Choose child…", "बच्चा चुनें…")}</option>}
                  {children.map((c) => (
                    <option key={c.studentId} value={c.studentId}>
                      {c.fullName} ({c.admissionNo})
                    </option>
                  ))}
                </select>
              </>
            )}

            <button
              type="button"
              onClick={() => setLocale((l) => (l === "en" ? "hi" : "en"))}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
            >
              <Globe size={14} aria-hidden="true" /> {locale === "en" ? "हिन्दी" : "EN"}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
            >
              <LogOut size={14} aria-hidden="true" /> {t("Sign out", "लॉग आउट")}
            </button>
          </div>
        </div>

        <nav aria-label="Family portal navigation" className="hidden sm:flex max-w-5xl mx-auto px-4 gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`min-h-[44px] px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition-colors ${
                  active ? "border-[#D4AF37] text-white" : "border-transparent text-white/75 hover:text-white"
                }`}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-[#183451] text-[10px] font-black">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {childLinkError && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm flex gap-2 items-start">
            <AlertCircle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{childLinkError}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex flex-wrap gap-2 items-center justify-between">
            <span className="flex gap-2 items-center"><AlertCircle size={18} aria-hidden="true" /> {error}</span>
            <button
              type="button"
              onClick={() => loadForTarget(mode === "guardian" ? selectedChildId : "")}
              className="min-h-[36px] px-3 rounded-lg bg-white border border-red-300 text-xs font-semibold inline-flex items-center gap-1"
            >
              <RefreshCcw size={13} /> {t("Retry", "पुनः प्रयास")}
            </button>
          </div>
        )}
        {msg && (
          <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2 items-center">
            <CheckCircle2 size={18} aria-hidden="true" /> {msg}
          </div>
        )}

        {loading ? (
          <div className="p-8 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">
            {t("Loading your records…", "जानकारी लोड हो रही है…")}
          </div>
        ) : !overview ? (
          <div className="p-8 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600 space-y-3">
            <p>
              {childLinkError
                ? t("Select one of your currently linked children using the selector above.", "ऊपर से अपना वर्तमान में जुड़ा हुआ बच्चा चुनें।")
                : mode === "guardian"
                ? t("No verified children are linked to this account yet. Contact the school office to link your child.", "इस खाते से अभी कोई सत्यापित छात्र जुड़ा नहीं है। स्कूल कार्यालय से संपर्क करें।")
                : t("No active student record found.", "कोई सक्रिय छात्र रिकॉर्ड नहीं मिला।")}
            </p>
          </div>
        ) : (
          <>
            {/* Active Student Identity Strip */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-heading font-bold text-[#183451] text-lg">{overview.student.fullName}</p>
                <p className="text-xs text-slate-500">
                  {t("Adm. No.", "प्रवेश सं.")} <span className="font-mono">{overview.student.admissionNo}</span>
                  {overview.student.className ? ` · ${overview.student.className} - ${overview.student.sectionName}` : ""}
                  {overview.student.rollNo != null ? ` · Roll ${overview.student.rollNo}` : ""}
                </p>
              </div>
              {overview.pendingFeePaise != null && overview.pendingFeePaise > 0 && (
                <button
                  type="button"
                  onClick={() => handleTabChange("fees")}
                  className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold"
                >
                  {t("Pending Dues", "बकाया शुल्क")}: ₹{(overview.pendingFeePaise / 100).toLocaleString("en-IN")}
                </button>
              )}
            </div>

            {tab === "home" && (
              <div className="space-y-4">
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
                    <button type="button" onClick={() => handleTabChange("academics")} className="text-xs font-bold text-[#183451] underline mt-1">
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

                {unreadCount > 0 && (
                  <div className="bg-[#E8EEF5] border border-[#183451]/15 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2 font-semibold text-[#183451]">
                      <Bell size={16} aria-hidden="true" />
                      {t(`You have ${unreadCount} unread school message(s).`, `आपके पास ${unreadCount} अपठित विद्यालय संदेश हैं।`)}
                    </span>
                    <button type="button" onClick={() => handleTabChange("help")} className="min-h-[38px] px-3.5 rounded-xl bg-[#183451] text-white text-xs font-semibold">
                      {t("Open Inbox", "इनबॉक्स खोलें")}
                    </button>
                  </div>
                )}

                <FamilyDepartmentsCard
                  childId={mode === "guardian" ? selectedChildId : null}
                  lang={locale}
                />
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
                            {rep.state === "superseded" && (
                              <span className="ml-2 text-xs font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                                {t("Superseded", "पुराना संस्करण")}
                              </span>
                            )}
                            <div className="text-xs text-slate-600">
                              {rep.snapshot.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "—"} {rep.snapshot.grade ? `· Grade ${rep.snapshot.grade}` : ""}
                            </div>
                          </div>
                          <a
                            href={`/api/v1/reports/${rep.id}/pdf`}
                            className="min-h-[40px] px-3.5 rounded-xl bg-[#183451] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <FileDown size={14} aria-hidden="true" /> {t("Download PDF", "PDF डाउनलोड")}
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* U3: Homework with Student submission / retry / receipt / feedback */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h2 className="font-bold text-[#183451]">{t("Homework & Assignments", "गृहकार्य")}</h2>
                  {(learning?.assignments ?? []).length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No active assignments.", "अभी कोई गृहकार्य नहीं है।")}</p>
                  ) : (
                    learning!.assignments.map((a) => {
                      const subs = (learning?.submissions ?? []).filter((s) => s.assignment_id === a.id);
                      const latest = subs[0];
                      const draft = hwDrafts[a.id] ?? {
                        text: "",
                        file: null,
                        idempotencyKey: `hw-${a.id.slice(0, 8)}-${Date.now()}`,
                        busy: false,
                      };
                      const closed = a.state === "closed";
                      return (
                        <div key={a.id} className="p-4 rounded-xl border border-slate-200 space-y-3 text-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-[#183451]">{a.title}</p>
                              <p className="text-xs text-slate-600 mt-0.5">{a.instructions}</p>
                            </div>
                            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize">
                              {closed ? t("Closed", "बंद") : t("Open", "खुला")}
                              {a.due_at ? ` · Due ${a.due_at.slice(0, 10)}` : ""}
                            </span>
                          </div>

                          {latest && (
                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                              <p className="font-semibold text-emerald-900">
                                {t(`Latest Receipt: Revision ${latest.revision_no}`, `नवीनतम रसीद: संस्करण ${latest.revision_no}`)} ·{" "}
                                {latest.status} {latest.is_late ? "(Late)" : ""}
                              </p>
                              {latest.file_name && (
                                <a
                                  href={`/api/v1/learning?downloadSubmissionId=${encodeURIComponent(latest.id)}`}
                                  className="text-[#183451] underline inline-flex items-center gap-1"
                                >
                                  <FileDown size={12} /> {latest.file_name}
                                </a>
                              )}
                              {latest.feedback_released_at ? (
                                <p className="text-slate-800 pt-1">
                                  <strong>{t("Teacher Feedback:", "शिक्षक टिप्पणी:")}</strong>{" "}
                                  {latest.score !== null ? `Score ${latest.score}${a.max_score ? ` / ${a.max_score}` : ""} — ` : ""}
                                  {latest.feedback || "Reviewed"}
                                </p>
                              ) : (
                                <p className="text-slate-500">{t("Feedback will appear once released by your teacher.", "शिक्षक द्वारा जारी होने पर टिप्पणी यहाँ दिखेगी।")}</p>
                              )}
                            </div>
                          )}

                          {mode === "student" && !closed && (
                            <div className="space-y-2 pt-1 border-t border-slate-100">
                              <textarea
                                rows={2}
                                className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
                                placeholder={t("Write your answer or notes…", "अपना उत्तर लिखें…")}
                                value={draft.text}
                                onChange={(e) =>
                                  setHwDrafts((prev) => ({
                                    ...prev,
                                    [a.id]: { ...draft, text: e.target.value },
                                  }))
                                }
                              />
                              <div className="flex flex-wrap items-center gap-2 justify-between">
                                <label className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                                  <Upload size={14} aria-hidden="true" />
                                  <span>{draft.file ? draft.file.name : t("Attach PDF / Image (max 4 MB)", "फ़ाइल जोड़ें (PDF/JPEG/PNG)")}</span>
                                  <input
                                    type="file"
                                    accept=".pdf,image/jpeg,image/png"
                                    className="sr-only"
                                    onChange={(e) =>
                                      setHwDrafts((prev) => ({
                                        ...prev,
                                        [a.id]: { ...draft, file: e.target.files?.[0] ?? null },
                                      }))
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  disabled={draft.busy}
                                  onClick={() => submitHomework(a.id)}
                                  className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold disabled:opacity-60"
                                >
                                  {draft.busy
                                    ? t("Submitting…", "जमा हो रहा है…")
                                    : latest
                                    ? t("Resubmit Homework", "दोबारा जमा करें")
                                    : t("Submit Homework", "गृहकार्य जमा करें")}
                                </button>
                              </div>
                            </div>
                          )}

                          {mode === "guardian" && !latest && (
                            <p className="text-xs text-slate-500">
                              {t("No student submission yet. Students submit homework from their own account.", "अभी तक छात्र ने गृहकार्य जमा नहीं किया है।")}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </section>

                {/* U3: Practice Quizzes */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h2 className="font-bold text-[#183451]">{t("Practice Quizzes", "अभ्यास क्विज़")}</h2>
                  {(learning?.quizzes ?? []).length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No active practice quizzes.", "अभी कोई अभ्यास क्विज़ नहीं है।")}</p>
                  ) : (
                    learning!.quizzes.map((qz) => {
                      const attempts = (learning?.attempts ?? []).filter((at) => at.quiz_id === qz.id);
                      const remaining = Math.max(0, qz.attempt_limit - attempts.length);
                      const answers = quizDrafts[qz.id] ?? {};
                      return (
                        <div key={qz.id} className="p-4 rounded-xl border border-slate-200 space-y-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold text-[#183451]">{qz.title}</p>
                            <span className="text-xs text-slate-600">
                              {t(`Attempts: ${attempts.length} / ${qz.attempt_limit}`, `प्रयास: ${attempts.length} / ${qz.attempt_limit}`)}
                            </span>
                          </div>
                          {attempts.length > 0 && (
                            <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 space-y-1">
                              {attempts.map((at) => (
                                <p key={at.id}>
                                  Attempt #{at.attempt_no}: <strong>{at.score ?? 0} / {at.max_score ?? 0}</strong>{" "}
                                  {at.needs_teacher_review ? `· ${t("Short answer review pending", "शिक्षक जाँच लंबित")}` : ""}
                                </p>
                              ))}
                            </div>
                          )}

                          {mode === "student" && remaining > 0 && (qz.questions ?? []).length > 0 && (
                            <div className="space-y-3 pt-2 border-t border-slate-100">
                              {(qz.questions ?? []).map((q, qi) => (
                                <div key={q.id} className="space-y-1.5">
                                  <p className="text-xs font-semibold text-[#183451]">
                                    {qi + 1}. {q.prompt} ({q.maxMarks} mark{q.maxMarks === 1 ? "" : "s"})
                                  </p>
                                  {q.questionType === "mcq" || q.questionType === "true_false" ? (
                                    <div className="flex flex-wrap gap-2">
                                      {(q.questionType === "true_false" ? ["true", "false"] : q.options).map((opt) => (
                                        <label key={opt} className="inline-flex items-center gap-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                                          <input
                                            type="radio"
                                            name={`q-${qz.id}-${q.id}`}
                                            checked={answers[q.id] === opt}
                                            onChange={() =>
                                              setQuizDrafts((prev) => ({
                                                ...prev,
                                                [qz.id]: { ...(prev[qz.id] ?? {}), [q.id]: opt },
                                              }))
                                            }
                                          />
                                          <span>{opt}</span>
                                        </label>
                                      ))}
                                    </div>
                                  ) : (
                                    <input
                                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                                      placeholder={t("Your short answer", "संक्षिप्त उत्तर")}
                                      value={answers[q.id] ?? ""}
                                      onChange={(e) =>
                                        setQuizDrafts((prev) => ({
                                          ...prev,
                                          [qz.id]: { ...(prev[qz.id] ?? {}), [q.id]: e.target.value },
                                        }))
                                      }
                                    />
                                  )}
                                  {qz.answersReleased && q.correctAnswer && (
                                    <p className="text-[11px] text-emerald-700">
                                      {t("Answer:", "उत्तर:")} {q.correctAnswer} {q.explanation ? `— ${q.explanation}` : ""}
                                    </p>
                                  )}
                                </div>
                              ))}
                              <button
                                type="button"
                                disabled={quizBusyId === qz.id}
                                onClick={() => submitQuiz(qz.id)}
                                className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold"
                              >
                                {quizBusyId === qz.id ? t("Submitting…", "जमा हो रहा है…") : t("Submit Practice Quiz", "अभ्यास क्विज़ जमा करें")}
                              </button>
                            </div>
                          )}

                          {qz.answersReleased && mode === "student" && remaining === 0 && (
                            <div className="space-y-1 pt-2 border-t border-slate-100 text-xs text-emerald-800">
                              {(qz.questions ?? []).map((q, qi) => (
                                <p key={q.id}>
                                  {qi + 1}. {q.prompt} — <strong>{q.correctAnswer || "—"}</strong> {q.explanation ? `(${q.explanation})` : ""}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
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
                    <input type="date" aria-label="Leave start date" className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" value={leaveForm.startsOn} onChange={(e) => setLeaveForm({ ...leaveForm, startsOn: e.target.value })} />
                    <input type="date" aria-label="Leave end date" className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" value={leaveForm.endsOn} onChange={(e) => setLeaveForm({ ...leaveForm, endsOn: e.target.value })} />
                  </div>
                  <input className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" placeholder={t("Reason for leave", "अवकाश का कारण")} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
                  <button
                    type="button"
                    onClick={() =>
                      postFamily(
                        { action: "submit_leave", studentId: overview.student.studentId, ...leaveForm },
                        t("Leave request submitted.", "अवकाश अनुरोध भेजा गया।")
                      )
                    }
                    className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold"
                  >
                    {t("Submit Leave Request", "अनुरोध भेजें")}
                  </button>
                  <div className="space-y-1 pt-2">
                    {(familyData?.leaves ?? []).map((l) => (
                      <p key={l.id} className="text-xs text-slate-600">
                        {l.starts_on} → {l.ends_on}: {l.reason} · <strong className="uppercase">{l.status}</strong>
                      </p>
                    ))}
                  </div>
                </section>

                {mode === "guardian" && (
                  <>
                    <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <h2 className="font-bold text-[#183451]">{t("Activity Consents", "सहमति प्रपत्र")}</h2>
                      {(familyData?.consents ?? []).length === 0 ? (
                        <p className="text-sm text-slate-500">{t("No open consent forms.", "कोई सहमति प्रपत्र नहीं है।")}</p>
                      ) : (
                        familyData!.consents.map((cf) => {
                          const existing = familyData!.consentResponses.find((r) => r.form_id === cf.id);
                          return (
                            <div key={cf.id} className="p-3 rounded-xl border border-slate-200 text-sm flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <strong>{cf.title}</strong>
                                <p className="text-xs text-slate-600">{cf.activity_details}</p>
                              </div>
                              {existing ? (
                                <span className="text-xs font-bold uppercase text-emerald-700">{existing.decision}</span>
                              ) : (
                                <div className="flex gap-2">
                                  <button type="button" onClick={() => postFamily({ action: "respond_consent", formId: cf.id, studentId: overview.student.studentId, decision: "approved" }, t("Consent approved.", "सहमति स्वीकृत हुई।"))} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                                    {t("Approve", "स्वीकृति")}
                                  </button>
                                  <button type="button" onClick={() => postFamily({ action: "respond_consent", formId: cf.id, studentId: overview.student.studentId, decision: "declined" }, t("Consent declined.", "सहमति अस्वीकार की गई।"))} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">
                                    {t("Decline", "अस्वीकार")}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </section>

                    <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <h2 className="font-bold text-[#183451]">{t("Book, Cancel, or Reschedule PTM Slot", "PTM समय बुक / बदलें / रद्द करें")}</h2>
                      {rescheduleSourceId && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                          <span>{t("Choose an open slot below to reschedule your booked PTM.", "नया खुला समय चुनकर अपनी PTM बदलें।")}</span>
                          <button type="button" onClick={() => setRescheduleSourceId("")} className="underline font-bold">
                            {t("Cancel", "रद्द करें")}
                          </button>
                        </div>
                      )}
                      {(familyData?.ptmSlots ?? []).length === 0 ? (
                        <p className="text-sm text-slate-500">{t("No open PTM slots published yet.", "अभी कोई PTM समय उपलब्ध नहीं है।")}</p>
                      ) : (
                        familyData!.ptmSlots.map((slot) => (
                          <div key={slot.id} className="p-3 rounded-xl border border-slate-200 text-sm flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {slot.slot_date} · {slot.starts_at.slice(0, 5)}–{slot.ends_at.slice(0, 5)} {slot.room_label ? `(${slot.room_label})` : ""}
                            </span>
                            {slot.status === "open" ? (
                              rescheduleSourceId ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    postFamily(
                                      { action: "reschedule_ptm_slot", oldSlotId: rescheduleSourceId, newSlotId: slot.id, studentId: overview.student.studentId },
                                      t("PTM slot rescheduled.", "PTM समय बदल गया।")
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                                >
                                  {t("Move Here", "यहाँ बदलें")}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    postFamily(
                                      { action: "book_ptm_slot", slotId: slot.id, studentId: overview.student.studentId },
                                      t("PTM slot confirmed.", "PTM समय पक्का हुआ।")
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold"
                                >
                                  {t("Book", "बुक करें")}
                                </button>
                              )
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-emerald-700 uppercase">{slot.status}</span>
                                <button
                                  type="button"
                                  onClick={() => setRescheduleSourceId(slot.id)}
                                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold"
                                >
                                  {t("Reschedule", "बदलें")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    postFamily(
                                      { action: "cancel_ptm_slot", slotId: slot.id, reason: "Cancelled by guardian" },
                                      t("PTM booking cancelled.", "PTM बुकिंग रद्द हुई।")
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 text-xs font-semibold"
                                >
                                  {t("Cancel", "रद्द करें")}
                                </button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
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
                {/* P6-D: Scoped Unified Inbox */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-bold text-[#183451] flex items-center gap-2">
                      {t("Scoped School Inbox", "विद्यालय इनबॉक्स")}
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
                          {unreadCount} {t("unread", "अपठित")}
                        </span>
                      )}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label="Filter messages by read status"
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        value={inboxStatusFilter}
                        onChange={(e) => {
                          const v = e.target.value as "all" | "unread" | "read";
                          setInboxStatusFilter(v);
                          loadForTarget(mode === "guardian" ? selectedChildId : "", v, inboxTopicFilter);
                        }}
                      >
                        <option value="all">{t("All", "सभी")}</option>
                        <option value="unread">{t("Unread", "अपठित")}</option>
                        <option value="read">{t("Read", "पढ़े हुए")}</option>
                      </select>
                      <select
                        aria-label="Filter messages by topic"
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        value={inboxTopicFilter}
                        onChange={(e) => {
                          setInboxTopicFilter(e.target.value);
                          loadForTarget(mode === "guardian" ? selectedChildId : "", inboxStatusFilter, e.target.value);
                        }}
                      >
                        <option value="all">{t("All topics", "सभी विषय")}</option>
                        <option value="service">{t("School notices", "स्कूल सूचनाएँ")}</option>
                        <option value="attendance">{t("Attendance", "उपस्थिति")}</option>
                        <option value="report">{t("Report cards", "रिपोर्ट कार्ड")}</option>
                        <option value="ptm">{t("PTM", "PTM")}</option>
                        <option value="leave">{t("Leave", "अवकाश")}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          inboxAction(
                            { action: "mark_all_read", ...(mode === "guardian" && selectedChildId ? { studentId: selectedChildId } : {}) },
                            t("Visible authorised messages marked as read.", "सभी अनुमत संदेश पढ़े हुए चिह्नित हो गए।")
                          )
                        }
                        className="min-h-[38px] px-3 rounded-lg border border-[#183451] text-[#183451] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCheck size={14} aria-hidden="true" /> {t("Mark all read", "सभी पढ़े हुए")}
                      </button>
                    </div>
                  </div>

                  {overview.classNotices.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold uppercase text-slate-500">{t("Class Notices", "कक्षा सूचनाएँ")}</p>
                      {overview.classNotices.map((n) => (
                        <div key={n.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-sm">
                          <p className="font-semibold text-[#183451]">{n.title}</p>
                          <p className="text-xs text-slate-600">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {inboxItems.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      {t("No authorised inbox messages match this filter yet.", "इस फ़िल्टर के लिए अभी कोई अनुमत संदेश नहीं है।")}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {inboxItems.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3.5 rounded-xl border text-sm flex flex-wrap items-start justify-between gap-2 ${
                            m.readAt ? "bg-white border-slate-200" : "bg-blue-50/40 border-[#183451]/30"
                          }`}
                        >
                          <div className="space-y-0.5 max-w-2xl">
                            <p className="font-semibold text-[#183451] flex items-center gap-2">
                              {!m.readAt && <span className="h-2 w-2 rounded-full bg-[#183451]" aria-label="Unread" />}
                              {m.title}
                            </p>
                            <p className="text-xs text-slate-700">{m.body}</p>
                            <p className="text-[11px] text-slate-500">{m.createdAt.slice(0, 16).replace("T", " ")}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            {m.actionLink && m.actionLink.startsWith("/") && (
                              <Link href={m.actionLink} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-[#183451]">
                                {t("Open", "खोलें")}
                              </Link>
                            )}
                            {!m.readAt && (
                              <button
                                type="button"
                                onClick={() => inboxAction({ action: "mark_read", messageId: m.id }, t("Marked as read.", "पढ़ा हुआ चिह्नित किया गया।"))}
                                className="px-2.5 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold"
                              >
                                {t("Mark read", "पढ़ा हुआ")}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Notification Preferences */}
                  <div className="border-t border-slate-100 pt-4 space-y-2">
                    <p className="text-xs font-bold uppercase text-slate-500">{t("Message Preferences (In-app alerts always stay on)", "संदेश प्राथमिकताएँ (इन-ऐप अलर्ट हमेशा चालू रहते हैं)")}</p>
                    {prefs.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {prefs.map((p) => (
                          <span key={p.id} className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                            {p.channel} ({p.category}): {p.enabled ? t("On", "चालू") : t("Off", "बंद")}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1">
                      <select
                        aria-label="Channel"
                        className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                        value={prefDraft.channel}
                        onChange={(e) => setPrefDraft({ ...prefDraft, channel: e.target.value as "email" | "whatsapp" })}
                      >
                        <option value="email">Email</option>
                        <option value="whatsapp">WhatsApp</option>
                      </select>
                      <select
                        aria-label="Preferred language"
                        className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                        value={prefDraft.preferredLocale}
                        onChange={(e) => setPrefDraft({ ...prefDraft, preferredLocale: e.target.value as "en" | "hi" })}
                      >
                        <option value="en">English</option>
                        <option value="hi">हिन्दी</option>
                      </select>
                      <input type="time" aria-label="Quiet hours start" className="min-h-[40px] rounded-xl border border-slate-300 px-2.5 text-xs" value={prefDraft.quietHoursStart} onChange={(e) => setPrefDraft({ ...prefDraft, quietHoursStart: e.target.value })} />
                      <input type="time" aria-label="Quiet hours end" className="min-h-[40px] rounded-xl border border-slate-300 px-2.5 text-xs" value={prefDraft.quietHoursEnd} onChange={(e) => setPrefDraft({ ...prefDraft, quietHoursEnd: e.target.value })} />
                      <button
                        type="button"
                        onClick={() =>
                          inboxAction(
                            {
                              action: "update_preferences",
                              channel: prefDraft.channel,
                              category: "service",
                              enabled: prefDraft.enabled,
                              quietHoursStart: prefDraft.quietHoursStart,
                              quietHoursEnd: prefDraft.quietHoursEnd,
                              digestEnabled: prefDraft.digestEnabled,
                              preferredLocale: prefDraft.preferredLocale,
                            },
                            t("Preference saved. Note: external channels stay off during testing.", "प्राथमिकता सहेजी गई।")
                          )
                        }
                        className="min-h-[40px] rounded-xl border border-[#183451] text-[#183451] text-xs font-semibold"
                      >
                        {t("Save Preference", "सहेजें")}
                      </button>
                    </div>
                  </div>
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-bold text-[#183451]">{t("Submit Feedback, Help Request, or Confidential Grievance", "सहायता या गोपनीय शिकायत भेजें")}</h2>
                  <select className="min-h-[44px] w-full max-w-xs rounded-xl border border-slate-300 px-3 text-sm" value={caseForm.category} onChange={(e) => setCaseForm({ ...caseForm, category: e.target.value })}>
                    <option value="help">{t("Help Request", "सहायता अनुरोध")}</option>
                    <option value="feedback">{t("Feedback", "सुझाव")}</option>
                    <option value="attendance_correction">{t("Attendance Correction Request", "उपस्थिति सुधार अनुरोध")}</option>
                    <option value="grievance">{t("Confidential Grievance (Principal only)", "गोपनीय शिकायत (केवल प्रधानाचार्य)")}</option>
                  </select>
                  <input className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" placeholder={t("Subject", "विषय")} value={caseForm.subject} onChange={(e) => setCaseForm({ ...caseForm, subject: e.target.value })} />
                  <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder={t("Details…", "विवरण…")} value={caseForm.body} onChange={(e) => setCaseForm({ ...caseForm, body: e.target.value })} />
                  <button
                    type="button"
                    onClick={() =>
                      postFamily(
                        { action: "open_case", ...caseForm, studentId: overview.student.studentId },
                        t("Submitted privately to the school.", "विद्यालय को निजी रूप से भेजा गया।")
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
              onClick={() => handleTabChange(item.id)}
              className={`min-h-[56px] relative flex-1 flex flex-col items-center justify-center text-[10px] font-bold ${
                active ? "text-[#183451]" : "text-slate-500"
              }`}
            >
              <Icon size={18} aria-hidden="true" />
              {item.badge && item.badge > 0 ? (
                <span className="absolute top-1.5 right-3 h-4 min-w-[16px] px-1 rounded-full bg-[#D4AF37] text-[#183451] text-[9px] font-black flex items-center justify-center">
                  {item.badge}
                </span>
              ) : null}
              <span className="mt-0.5 truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
