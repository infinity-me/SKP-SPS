import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatInrFromPaise, formatIstDate, SKP_COLORS, SKP_RADIUS, tr } from "@skp/design";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, EmptyState, LoadingState, PrimaryButton, SectionTitle, uiStyles, useFontScaleKey } from "../components/Ui";
import { APP_CONFIG } from "../config";

interface OverviewAssignment {
  id: string;
  title: string;
  due_at: string | null;
  state: string;
  subjects?: { name?: string } | null;
}

interface OverviewReport {
  id: string;
  revision: number;
  state: string;
  is_current?: boolean;
  snapshot?: { examinationName?: string; percentage?: number; grade?: string } | null;
}

interface FamilyOverviewPayload {
  student?: { fullName?: string; admissionNo?: string; className?: string | null; sectionName?: string | null; rollNo?: number | null };
  attendance?: { ratePercent?: number | null; numerator?: number; denominator?: number } | null;
  upcomingAssignments?: OverviewAssignment[];
  reports?: OverviewReport[];
  classNotices?: Array<{ id: string; title: string; body: string; published_at: string }>;
  pendingFeePaise?: number | null;
  pendingFeeStatus?: string;
}

interface InboxMsgItem {
  id: string;
  eventKey: string;
  category: string;
  studentId: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string | null;
}

interface RegisteredDevice {
  id: string;
  app_kind: string;
  platform: string;
  device_label: string;
  push_opt_in: boolean;
  app_version: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

function SubjectHeader() {
  const { locale, caps, activeMode, childrenList, selectedStudentId, selectStudent, lastRefreshIso } = useFamily();
  const fsKey = useFontScaleKey();
  const selectedChild = childrenList.find((c) => c.studentId === selectedStudentId);
  return (
    <Card style={{ backgroundColor: SKP_COLORS.navy, borderColor: SKP_COLORS.navy }}>
      <View style={uiStyles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text key={`m-${fsKey}`} allowFontScaling style={{ color: "#FDF6E1", fontSize: 11, fontWeight: "700" }}>
            {activeMode === "student" ? tr(locale, "STUDENT MODE", "छात्र मोड") : tr(locale, "GUARDIAN MODE", "अभिभावक मोड")}
            {APP_CONFIG.isStaging ? " · STAGING" : APP_CONFIG.appEnv === "isolated" ? " · ISOLATED" : ""}
          </Text>
          <Text key={`n-${fsKey}`} allowFontScaling style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>
            {selectedChild ? selectedChild.fullName : caps?.displayName || "Family"}
          </Text>
          <Text key={`s-${fsKey}`} allowFontScaling style={{ color: "#D5DEE8", fontSize: 12 }}>
            {caps?.schoolName}
            {selectedChild?.admissionNo ? ` · ${selectedChild.admissionNo}` : ""}
            {lastRefreshIso ? ` · ${formatIstDate(lastRefreshIso)}` : ""}
          </Text>
        </View>
      </View>
      {activeMode === "guardian" && childrenList.length > 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {childrenList.map((ch) => (
            <PrimaryButton
              key={ch.studentId}
              tone={selectedStudentId === ch.studentId ? "gold" : "ghost"}
              title={ch.fullName}
              onPress={() => selectStudent(ch.studentId)}
            />
          ))}
        </View>
      )}
    </Card>
  );
}

export function HomeTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, caps, activeMode, childrenList, selectedStudentId, refreshIdentity, api, subjectGen } = useFamily();
  const [depts, setDepts] = useState<{ enabledModules?: Record<string, boolean> } | null>(null);
  const [overview, setOverview] = useState<FamilyOverviewPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const genRef = useRef(0);

  useEffect(() => {
    const reqGen = ++genRef.current;
    // Synchronously purge previous child state before async work (zero sibling bleed!)
    setDepts(null);
    setOverview(null);
    setErr(null);

    if (activeMode === "guardian" && !selectedStudentId) {
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    const qs = selectedStudentId ? `?studentId=${encodeURIComponent(selectedStudentId)}` : "";
    const ovPath = activeMode === "student"
      ? "/api/v1/me/student/overview"
      : `/api/v1/me/children/${encodeURIComponent(selectedStudentId!)}/overview`;

    void Promise.all([
      api.request<{ enabledModules?: Record<string, boolean> }>(`/api/v1/me/departments${qs}`, { signal: ctrl.signal }),
      api.request<FamilyOverviewPayload>(ovPath, { signal: ctrl.signal }),
    ]).then(([depR, ovR]) => {
      if (ctrl.signal.aborted || reqGen !== genRef.current) return;
      if (depR.ok) setDepts(depR.data);
      if (ovR.ok) setOverview(ovR.data);
      else setErr(ovR.message);
      setLoading(false);
    });

    return () => ctrl.abort();
  }, [activeMode, api, selectedStudentId, subjectGen]);

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {activeMode === "guardian" && childrenList.length === 0 && (
        <EmptyState
          title={tr(locale, "No linked children yet", "अभी कोई जुड़ा छात्र नहीं है")}
          body={tr(locale, "Ask the school office to verify your guardian link. No student records are guessed by phone or name.", "विद्यालय कार्यालय से अपना अभिभावक लिंक सत्यापित करवाएँ।")}
        />
      )}
      {activeMode === "guardian" && childrenList.length > 1 && !selectedStudentId && (
        <Banner tone="warning" text={tr(locale, "Select a child above to view their school updates. No sibling is picked automatically.", "अपडेट देखने के लिए ऊपर से बच्चा चुनें।")} />
      )}
      {loading && <LoadingState label={tr(locale, "Refreshing school updates...", "अपडेट लोड हो रहे हैं...")} />}
      {err && <Banner tone="error" text={err} />}
      {overview && (
        <Card>
          <SectionTitle>{tr(locale, "At a Glance", "त्वरित झलक")}</SectionTitle>
          <View style={uiStyles.row}>
            <Text style={uiStyles.muted}>{tr(locale, "Class", "कक्षा")}</Text>
            <Text style={uiStyles.body}>
              {overview.student?.className ? `${overview.student.className} - ${overview.student.sectionName ?? ""}` : tr(locale, "Not assigned", "निर्धारित नहीं")}
            </Text>
          </View>
          <View style={uiStyles.row}>
            <Text style={uiStyles.muted}>{tr(locale, "Attendance", "उपस्थिति")}</Text>
            <Text style={uiStyles.body}>
              {overview.attendance?.ratePercent != null
                ? `${Number(overview.attendance.ratePercent).toFixed(2)}%`
                : tr(locale, "Unavailable", "उपलब्ध नहीं")}
            </Text>
          </View>
          <View style={uiStyles.row}>
            <Text style={uiStyles.muted}>{tr(locale, "Fees due", "बकाया शुल्क")}</Text>
            <Text style={uiStyles.body}>
              {overview.pendingFeeStatus === "ok" || overview.pendingFeeStatus === "no_account"
                ? formatInrFromPaise(overview.pendingFeePaise)
                : tr(locale, "Unavailable / Restricted", "उपलब्ध नहीं / सीमित")}
            </Text>
          </View>
        </Card>
      )}
      {depts?.enabledModules && (
        <Card>
          <SectionTitle>{tr(locale, "Enabled Services", "सक्रिय सेवाएँ")}</SectionTitle>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {Object.entries(depts.enabledModules).filter(([, v]) => v).length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No extra department services are active for this selection.", "इस चयन के लिए कोई अतिरिक्त विभाग सेवा सक्रिय नहीं है।")}</Text>
            ) : (
              Object.entries(depts.enabledModules)
                .filter(([, v]) => v)
                .map(([k]) => <Badge key={k} label={k} state="active" />)
            )}
          </View>
        </Card>
      )}
      <Card>
        <SectionTitle>{tr(locale, "School Information", "विद्यालय जानकारी")}</SectionTitle>
        <Text style={uiStyles.body}>{caps?.schoolName}</Text>
        <Text style={uiStyles.muted}>{caps?.schoolAddress}</Text>
        <PrimaryButton tone="ghost" title={tr(locale, "Refresh", "ताज़ा करें")} onPress={() => void refreshIdentity()} />
      </Card>
    </ScrollView>
  );
}

export function AcademicsTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, activeMode, selectedStudentId, api, subjectGen } = useFamily();
  const [data, setData] = useState<FamilyOverviewPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hwTextById, setHwTextById] = useState<Record<string, string>>({});
  const [hwMsg, setHwMsg] = useState<string | null>(null);
  const [hwBusyId, setHwBusyId] = useState<string | null>(null);
  const genRef = useRef(0);

  const load = useCallback(async () => {
    const reqGen = ++genRef.current;
    setData(null);
    setErr(null);
    if (activeMode === "guardian" && !selectedStudentId) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const path = activeMode === "student" ? "/api/v1/me/student/overview" : `/api/v1/me/children/${encodeURIComponent(selectedStudentId!)}/overview`;
    const res = await api.request<FamilyOverviewPayload>(path, { signal: ctrl.signal });
    if (ctrl.signal.aborted || reqGen !== genRef.current) return;
    if (!res.ok) setErr(res.message);
    else setData(res.data);
    setLoading(false);
  }, [activeMode, api, selectedStudentId, subjectGen]);

  useEffect(() => {
    setHwMsg(null);
    setHwTextById({});
    void load();
    return () => { genRef.current += 1; };
  }, [load]);

  const submitHomework = async (assignmentId: string) => {
    if (activeMode !== "student") return;
    const text = (hwTextById[assignmentId] || "").trim();
    if (!text) {
      setErr(tr(locale, "Write your answer before submitting.", "जमा करने से पहले अपना उत्तर लिखें।"));
      return;
    }
    setHwBusyId(assignmentId);
    setErr(null);
    setHwMsg(null);
    try {
      const r = await api.request<{ submission?: { revision_no?: number }; replayed?: boolean }>("/api/v1/learning", {
        method: "POST",
        body: {
          action: "submit_assignment",
          assignmentId,
          textBody: text,
          idempotencyKey: `mobhw-${assignmentId.slice(0, 8)}-${text.length}`,
        },
      });
      if (!r.ok) setErr(r.message);
      else {
        setHwMsg(tr(locale, `Homework submitted (Revision ${r.data.submission?.revision_no ?? 1}).`, `गृहकार्य जमा हो गया (संस्करण ${r.data.submission?.revision_no ?? 1})।`));
        setHwTextById((p) => ({ ...p, [assignmentId]: "" }));
        await load();
      }
    } finally {
      setHwBusyId(null);
    }
  };

  const assignments = data?.upcomingAssignments ?? [];

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {activeMode === "guardian" && !selectedStudentId && <Banner tone="warning" text={tr(locale, "Choose a child first to view attendance, timetable, homework and published reports.", "उपस्थिति और रिपोर्ट देखने के लिए पहले बच्चा चुनें।")} />}
      {loading && <LoadingState label={tr(locale, "Loading academics...", "पढ़ाई का विवरण लोड हो रहा है...")} />}
      {err && <Banner tone="error" text={err} />}
      {hwMsg && <Banner tone="success" text={hwMsg} />}
      {data && (
        <>
          <Card>
            <SectionTitle>{tr(locale, "Attendance Summary", "उपस्थिति सारांश")}</SectionTitle>
            <Text style={uiStyles.body}>
              {data.attendance?.ratePercent != null
                ? `${Number(data.attendance.ratePercent).toFixed(2)}% (${data.attendance.numerator}/${data.attendance.denominator})`
                : tr(locale, "Unavailable — no finalised sessions recorded yet.", "उपलब्ध नहीं — अभी कोई अंतिम उपस्थिति दर्ज नहीं हुई है।")}
            </Text>
          </Card>
          <Card>
            <SectionTitle>{tr(locale, "Assignments", "गृहकार्य")}</SectionTitle>
            {activeMode === "guardian" && <Text style={uiStyles.muted}>{tr(locale, "Read-only guardian view. Only students submit work.", "अभिभावक के लिए केवल देखने हेतु।")}</Text>}
            {assignments.length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No published assignments yet.", "कोई प्रकाशित गृहकार्य नहीं है।")}</Text>
            ) : assignments.map((a) => (
              <View key={a.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
                <View style={uiStyles.row}>
                  <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>{a.title}</Text>
                  <Badge label={a.state || "published"} state={a.state || "active"} />
                </View>
                <Text style={uiStyles.muted}>
                  {a.subjects?.name ? `${a.subjects.name} · ` : ""}
                  {tr(locale, "Due:", "अंतिम तिथि:")} {formatIstDate(a.due_at)}
                </Text>
                {activeMode === "student" && (
                  <View style={{ gap: 6 }}>
                    <TextInput
                      accessibilityLabel={`Homework answer for ${a.title}`}
                      value={hwTextById[a.id] ?? ""}
                      onChangeText={(t) => setHwTextById((p) => ({ ...p, [a.id]: t }))}
                      placeholder={tr(locale, "Type your answer...", "अपना उत्तर लिखें...")}
                      multiline
                      style={{ minHeight: 48, borderWidth: 1, borderColor: SKP_COLORS.border, borderRadius: SKP_RADIUS.md, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#FFFFFF", color: SKP_COLORS.ink }}
                    />
                    <PrimaryButton
                      title={hwBusyId === a.id ? tr(locale, "Submitting...", "जमा हो रहा है...") : tr(locale, "Submit Homework", "गृहकार्य जमा करें")}
                      disabled={hwBusyId === a.id}
                      onPress={() => void submitHomework(a.id)}
                    />
                  </View>
                )}
              </View>
            ))}
          </Card>
          <Card>
            <SectionTitle>{tr(locale, "Published Report Cards", "प्रकाशित रिपोर्ट कार्ड")}</SectionTitle>
            {(data.reports ?? []).length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No released reports yet.", "कोई रिपोर्ट प्रकाशित नहीं हुई है।")}</Text>
            ) : (data.reports ?? []).map((rep) => (
              <View key={rep.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
                <View style={uiStyles.row}>
                  <Text style={[uiStyles.body, { flex: 1 }]}>{rep.snapshot?.examinationName || "Report"} (Rev {rep.revision})</Text>
                  <Badge label={rep.state} state={rep.state} />
                </View>
                <Text style={uiStyles.muted}>{rep.snapshot?.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "Unavailable"}{rep.snapshot?.grade ? ` · Grade ${rep.snapshot.grade}` : ""}</Text>
              </View>
            ))}
          </Card>
        </>
      )}
    </ScrollView>
  );
}

export function TasksTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, activeMode, selectedStudentId, api, subjectGen } = useFamily();
  const [invData, setInvData] = useState<{
    requiresChildSelection?: boolean;
    liveFinanceEnabled?: boolean;
    summary?: { dueNowPaise?: number; awaitingVerificationPaise?: number; confirmedPaidPaise?: number; creditAvailablePaise?: number } | null;
  } | null>(null);
  const [deptData, setDeptData] = useState<{ data?: { libraryLoans?: unknown[]; clubs?: unknown[]; certificates?: unknown[] } } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const genRef = useRef(0);

  useEffect(() => {
    const reqGen = ++genRef.current;
    // Synchronously purge previous child's fee & department state (zero stale flash!)
    setInvData(null);
    setDeptData(null);
    setErr(null);

    if (activeMode === "guardian" && !selectedStudentId) {
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    const qs = selectedStudentId ? `?studentId=${encodeURIComponent(selectedStudentId)}` : "";
    void Promise.all([
      api.request<NonNullable<typeof invData>>(`/api/v1/me/invoices${qs}`, { signal: ctrl.signal }),
      api.request<NonNullable<typeof deptData>>(`/api/v1/me/departments${qs}`, { signal: ctrl.signal }),
    ]).then(([invR, depR]) => {
      if (ctrl.signal.aborted || reqGen !== genRef.current) return;
      if (!invR.ok) {
        setInvData(null);
        setErr(invR.message);
      } else {
        setInvData(invR.data);
      }
      if (depR.ok) setDeptData(depR.data);
      else setDeptData(null);
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [activeMode, api, selectedStudentId, subjectGen]);

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {loading && <LoadingState label={tr(locale, "Loading fees & family tasks...", "शुल्क और कार्य लोड हो रहे हैं...")} />}
      {err && <Banner tone="error" text={err} />}
      {invData && (
        <Card>
          <SectionTitle>{tr(locale, "Fees & Receipts", "शुल्क व रसीदें")}</SectionTitle>
          {invData.requiresChildSelection ? (
            <Banner tone="warning" text={tr(locale, "Select a child above to view their fee account.", "शुल्क देखने के लिए बच्चा चुनें।")} />
          ) : !invData.summary ? (
            <Text style={uiStyles.muted}>{tr(locale, "Fee summary unavailable for this selection.", "इस चयन के लिए शुल्क सारांश उपलब्ध नहीं है।")}</Text>
          ) : (
            <>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Due now", "अभी देय")}</Text><Text style={uiStyles.h2}>{formatInrFromPaise(invData.summary.dueNowPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Awaiting verification", "सत्यापन प्रतीक्षित")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary.awaitingVerificationPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Confirmed paid", "पुष्ट भुगतान")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary.confirmedPaidPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Credit available", "उपलब्ध क्रेडिट")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary.creditAvailablePaise)}</Text></View>
              {!invData.liveFinanceEnabled && (
                <Banner tone="info" text={tr(locale, "Online bank transfer submission is turned off on this environment. Payments are verified at the school office.", "ऑनलाइन भुगतान सबमिशन अभी बंद है। भुगतान केवल विद्यालय कार्यालय में सत्यापित होता है।")} />
              )}
            </>
          )}
        </Card>
      )}
      {deptData?.data && (
        <Card>
          <SectionTitle>{tr(locale, "Library, Clubs & Certificates", "पुस्तकालय, क्लब व प्रमाणपत्र")}</SectionTitle>
          <Text style={uiStyles.muted}>{tr(locale, "Library loans", "पुस्तकालय किताबें")}: {(deptData.data.libraryLoans ?? []).length}</Text>
          <Text style={uiStyles.muted}>{tr(locale, "Clubs", "क्लब")}: {(deptData.data.clubs ?? []).length}</Text>
          <Text style={uiStyles.muted}>{tr(locale, "Certificates", "प्रमाणपत्र")}: {(deptData.data.certificates ?? []).length}</Text>
        </Card>
      )}
    </ScrollView>
  );
}

export function InboxTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, activeMode, selectedStudentId, api, subjectGen } = useFamily();
  const [msgs, setMsgs] = useState<InboxMsgItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [accountUnread, setAccountUnread] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const genRef = useRef(0);

  const load = useCallback(async () => {
    const reqGen = ++genRef.current;
    setMsgs([]);
    setUnreadCount(0);
    setErr(null);
    if (activeMode === "guardian" && !selectedStudentId) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const qs = activeMode === "guardian" && selectedStudentId
      ? `?studentId=${encodeURIComponent(selectedStudentId)}&includeAccountWide=true`
      : "";
    const res = await api.request<{ items?: InboxMsgItem[]; unreadCount?: number; accountUnreadCount?: number }>(`/api/v1/me/inbox${qs}`, { signal: ctrl.signal });
    if (ctrl.signal.aborted || reqGen !== genRef.current) return;
    if (!res.ok) setErr(res.message);
    else {
      setMsgs(res.data.items ?? []);
      setUnreadCount(res.data.unreadCount ?? 0);
      setAccountUnread(res.data.accountUnreadCount ?? 0);
    }
    setLoading(false);
  }, [activeMode, api, selectedStudentId, subjectGen]);

  useEffect(() => {
    void load();
    return () => { genRef.current += 1; };
  }, [load]);

  const markRead = async (messageId: string) => {
    const r = await api.request("/api/v1/me/inbox", { method: "POST", body: { action: "mark_read", messageId } });
    if (r.ok) void load();
    else setErr(r.message);
  };

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      <Banner tone="info" text={tr(locale, `External SMS/WhatsApp/push are disabled. Scoped unread: ${unreadCount} (account notices: ${accountUnread}).`, `बाहरी संदेश बंद हैं। अपठित: ${unreadCount} (सामान्य: ${accountUnread})।`)} />
      {activeMode === "guardian" && !selectedStudentId && <Banner tone="warning" text={tr(locale, "Select a child above to read child-specific updates.", "बच्चे से जुड़े संदेश देखने के लिए ऊपर से चयन करें।")} />}
      {loading && <LoadingState label={tr(locale, "Loading inbox...", "इनबॉक्स लोड हो रहा है...")} />}
      {err && <Banner tone="error" text={err} />}
      {!loading && msgs.length === 0 && !err && (
        <EmptyState title={tr(locale, "Inbox is empty", "इनबॉक्स खाली है")} body={tr(locale, "School notices, attendance alerts, and replies will appear here.", "स्कूल सूचनाएँ और अपडेट यहाँ दिखाई देंगे।")} />
      )}
      {msgs.map((m) => (
        <Card key={m.id}>
          <View style={uiStyles.row}>
            <Text style={[uiStyles.h2, { flex: 1 }]}>{m.title || "Update"}</Text>
            <Badge label={m.readAt ? "read" : "new"} state={m.readAt ? "active" : "pending"} />
          </View>
          <Text style={uiStyles.muted}>
            {m.studentId ? tr(locale, "Child update", "छात्र अपडेट") : tr(locale, "Account-wide notice", "सामान्य सूचना")} · {formatIstDate(m.createdAt)}
          </Text>
          <Text style={uiStyles.body}>{m.body || ""}</Text>
          {!m.readAt && (
            <PrimaryButton tone="ghost" title={tr(locale, "Mark as read", "पढ़ा चिह्नित करें")} onPress={() => void markRead(m.id)} />
          )}
        </Card>
      ))}
    </ScrollView>
  );
}

export function MoreTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, toggleLocale, caps, activeMode, setActiveMode, signOut, clearLocalCache, api } = useFamily();
  const [devices, setDevices] = useState<RegisteredDevice[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    const res = await api.request<{ devices?: RegisteredDevice[] }>("/api/v1/me/devices");
    if (res.ok) setDevices(res.data.devices ?? []);
  }, [api]);

  useEffect(() => { void loadDevices(); }, [loadDevices]);

  const removeDevice = async (deviceId: string) => {
    setErr(null);
    setMsg(null);
    const res = await api.request(`/api/v1/me/devices?deviceId=${encodeURIComponent(deviceId)}`, { method: "DELETE" });
    if (!res.ok) setErr(res.message);
    else {
      setMsg(tr(locale, "Push device registration removed. Use Sign out all devices to end active sessions elsewhere.", "डिवाइस पंजीकरण हटा दिया गया।"));
      void loadDevices();
    }
  };

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}
      <Card>
        <SectionTitle>{tr(locale, "Account & Language", "खाता और भाषा")}</SectionTitle>
        <Text style={uiStyles.body}>{caps?.displayName}</Text>
        <PrimaryButton tone="ghost" title={locale === "en" ? "Switch to हिन्दी" : "Switch to English"} onPress={toggleLocale} />
        {(caps?.familyModes ?? []).length > 1 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <PrimaryButton tone={activeMode === "student" ? "gold" : "ghost"} title={tr(locale, "Student mode", "छात्र मोड")} onPress={() => setActiveMode("student")} />
            <PrimaryButton tone={activeMode === "guardian" ? "gold" : "ghost"} title={tr(locale, "Guardian mode", "अभिभावक मोड")} onPress={() => setActiveMode("guardian")} />
          </View>
        )}
      </Card>
      <Card>
        <SectionTitle>{tr(locale, "Registered Devices & Privacy", "डिवाइस और गोपनीयता")}</SectionTitle>
        <Text style={uiStyles.muted}>{tr(locale, "Push delivery is disabled. Removing a device clears push registration only; Sign out all devices revokes active sessions.", "पुश बंद है। सभी डिवाइस से साइन आउट करने से सक्रिय सत्र समाप्त होते हैं।")}</Text>
        {devices.length === 0 ? (
          <Text style={uiStyles.muted}>{tr(locale, "No registered push devices.", "कोई पंजीकृत डिवाइस नहीं है।")}</Text>
        ) : devices.map((d) => (
          <View key={d.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
            <View style={uiStyles.row}>
              <Text style={[uiStyles.body, { flex: 1 }]}>{d.device_label} ({d.platform})</Text>
              <Badge label={d.revoked_at ? "removed" : "active"} state={d.revoked_at ? "revoked" : "active"} />
            </View>
            <Text style={uiStyles.muted}>{tr(locale, "Last seen:", "अंतिम सक्रिय:")} {formatIstDate(d.last_seen_at)} · v{d.app_version}</Text>
            {!d.revoked_at && (
              <PrimaryButton tone="ghost" title={tr(locale, "Remove device", "डिवाइस हटाएँ")} onPress={() => void removeDevice(d.id)} />
            )}
          </View>
        ))}
        <PrimaryButton tone="ghost" title={tr(locale, "Clear local cache", "स्थानीय कैश साफ करें")} onPress={() => { clearLocalCache(); setMsg(tr(locale, "Local cache cleared.", "कैश साफ कर दिया गया।")); }} />
        <PrimaryButton tone="danger" title={tr(locale, "Sign out securely", "सुरक्षित साइन आउट")} onPress={() => void signOut()} />
      </Card>
    </ScrollView>
  );
}
