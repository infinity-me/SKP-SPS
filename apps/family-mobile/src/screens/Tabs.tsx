import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatInrFromPaise, formatIstDate, tr } from "@skp/design";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, EmptyState, LoadingState, PrimaryButton, SectionTitle, uiStyles, useFontScaleKey } from "../components/Ui";
import { SubjectHeader } from "./SubjectHeader";
import { FamilyRequestsSection } from "./FamilyRequestsSection";
import { openAuthorizedPrivatePdf } from "./FamilyReportsSection";

export { AcademicsTab } from "./AcademicsTab";

interface FamilyOverviewPayload {
  student?: { fullName?: string; admissionNo?: string; className?: string | null; sectionName?: string | null; rollNo?: number | null };
  attendance?: { ratePercent?: number | null; numerator?: number; denominator?: number } | null;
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
            <Text testID="family-home-fees-due" style={uiStyles.body}>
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
        <PrimaryButton testID="family-refresh" tone="ghost" title={tr(locale, "Refresh", "ताज़ा करें")} onPress={() => void refreshIdentity()} />
      </Card>
    </ScrollView>
  );
}

interface FamilyLibraryLoan {
  id: string;
  issued_on?: string;
  due_on?: string;
  status?: string;
  library_copies?: { accession_no?: string; library_titles?: { title?: string } | null } | null;
}

interface FamilyTransportRow {
  id: string;
  direction?: string;
  effective_from?: string;
  transport_routes?: { name?: string; direction?: string } | null;
  transport_stops?: { name?: string; landmark?: string | null } | null;
}

interface FamilyClubRow {
  id: string;
  status?: string;
  participation_consent?: boolean;
  clubs?: { name?: string } | null;
}

interface FamilyCertRow {
  id: string;
  certificate_type?: string;
  serial_no?: string;
  issued_on?: string;
  pdf_status?: string;
  revoked_at?: string | null;
}

export function TasksTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, activeMode, selectedStudentId, api, getAccessToken, subjectGen } = useFamily();
  const [invData, setInvData] = useState<{
    requiresChildSelection?: boolean;
    liveFinanceEnabled?: boolean;
    summary?: { dueNowPaise?: number; awaitingVerificationPaise?: number; confirmedPaidPaise?: number; creditAvailablePaise?: number } | null;
  } | null>(null);
  const [deptData, setDeptData] = useState<{
    studentId?: string | null;
    enabledModules?: Record<string, boolean>;
    moduleErrors?: Record<string, string>;
    data?: {
      libraryLoans?: FamilyLibraryLoan[] | null;
      transport?: FamilyTransportRow[] | null;
      clubs?: FamilyClubRow[] | null;
      certificates?: FamilyCertRow[] | null;
      healthSummaries?: Array<{ id: string; visit_date?: string; family_summary_safe?: string }> | null;
    } | null;
  } | null>(null);
  const [certBusyId, setCertBusyId] = useState<string | null>(null);
  const [certErr, setCertErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const genRef = useRef(0);

  useEffect(() => {
    const reqGen = ++genRef.current;
    setInvData(null);
    setDeptData(null);
    setErr(null);
    setCertErr(null);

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

  const activeSubjectId = selectedStudentId || deptData?.studentId || null;

  const openCertPdf = async (cert: FamilyCertRow) => {
    setCertBusyId(cert.id);
    setCertErr(null);
    try {
      const r = await openAuthorizedPrivatePdf({
        urlPath: `/api/v1/staff/certificates/${encodeURIComponent(cert.id)}/pdf`,
        fileName: `SKP_Cert_${cert.serial_no || cert.id.slice(0, 6)}.pdf`,
        api,
        getToken: getAccessToken,
      });
      if (!r.ok) setCertErr(r.message);
    } finally {
      setCertBusyId(null);
    }
  };

  return (
    <ScrollView key={`tasks-${fsKey}`} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Due now", "अभी देय")}</Text><Text testID="family-tasks-due-now" style={uiStyles.h2}>{formatInrFromPaise(invData.summary.dueNowPaise)}</Text></View>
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
      {activeSubjectId && (
        <FamilyRequestsSection
          locale={locale}
          studentId={activeSubjectId}
          api={api}
          subjectGen={subjectGen}
        />
      )}
      {deptData?.data && (
        <Card>
          <SectionTitle>{tr(locale, "Library, Transport, Clubs & Certificates", "पुस्तकालय, परिवहन, क्लब व प्रमाणपत्र")}</SectionTitle>
          {certErr && <Banner tone="error" text={certErr} />}
          <Text style={[uiStyles.body, { fontWeight: "700" }]}>
            {tr(locale, "Library loans", "पुस्तकालय किताबें")}: {(deptData.data.libraryLoans ?? []).length}
          </Text>
          {deptData.moduleErrors?.library ? (
            <Text style={uiStyles.muted}>{tr(locale, "Library service unavailable.", "पुस्तकालय सेवा उपलब्ध नहीं।")}</Text>
          ) : !deptData.enabledModules?.library ? (
            <Text style={uiStyles.muted}>{tr(locale, "Library module is off or not shared for this account.", "पुस्तकालय अभी बंद या सीमित है।")}</Text>
          ) : (deptData.data.libraryLoans ?? []).length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No active or past library loans.", "कोई पुस्तकालय किताब दर्ज नहीं।")}</Text>
          ) : (deptData.data.libraryLoans ?? []).map((loan) => (
            <View key={loan.id} style={{ paddingVertical: 4, borderTopWidth: 1, borderTopColor: "#E8EEF5" }}>
              <Text style={uiStyles.body}>
                {loan.library_copies?.library_titles?.title || "Book"} (#{loan.library_copies?.accession_no || "-"})
              </Text>
              <Text style={uiStyles.muted}>
                {tr(locale, "Due:", "देय तिथि:")} {loan.due_on || "-"} · {loan.status || ""}
              </Text>
            </View>
          ))}

          <Text style={[uiStyles.body, { fontWeight: "700", marginTop: 8 }]}>
            {tr(locale, "Transport", "परिवहन")}: {(deptData.data.transport ?? []).length}
          </Text>
          {!deptData.enabledModules?.transport ? (
            <Text style={uiStyles.muted}>{tr(locale, "Transport details are off or not shared.", "परिवहन विवरण बंद या सीमित है।")}</Text>
          ) : (deptData.data.transport ?? []).length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No active transport route assigned.", "कोई परिवहन मार्ग आवंटित नहीं।")}</Text>
          ) : (deptData.data.transport ?? []).map((trRow) => (
            <View key={trRow.id} style={{ paddingVertical: 4, borderTopWidth: 1, borderTopColor: "#E8EEF5" }}>
              <Text style={uiStyles.body}>{trRow.transport_routes?.name || "Route"} ({trRow.direction || "morning"})</Text>
              <Text style={uiStyles.muted}>{tr(locale, "Stop:", "स्टॉप:")} {trRow.transport_stops?.name || "-"}{trRow.transport_stops?.landmark ? ` · ${trRow.transport_stops.landmark}` : ""}</Text>
            </View>
          ))}

          <Text style={[uiStyles.body, { fontWeight: "700", marginTop: 8 }]}>
            {tr(locale, "Clubs", "क्लब")}: {(deptData.data.clubs ?? []).length}
          </Text>
          {(deptData.data.clubs ?? []).map((cl) => (
            <Text key={cl.id} style={uiStyles.muted}>
              • {cl.clubs?.name || "Club"} ({cl.status || "active"})
            </Text>
          ))}

          <Text style={[uiStyles.body, { fontWeight: "700", marginTop: 8 }]}>
            {tr(locale, "Certificates", "प्रमाणपत्र")}: {(deptData.data.certificates ?? []).length}
          </Text>
          {!deptData.enabledModules?.certificates ? (
            <Text style={uiStyles.muted}>{tr(locale, "Certificates are off or restricted for this selection.", "प्रमाणपत्र अभी बंद या सीमित हैं।")}</Text>
          ) : (deptData.data.certificates ?? []).length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No issued certificates yet.", "कोई प्रमाणपत्र जारी नहीं हुआ।")}</Text>
          ) : (deptData.data.certificates ?? []).map((cert, idx) => (
            <View key={cert.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
              <View style={uiStyles.row}>
                <Text style={[uiStyles.body, { flex: 1 }]}>
                  {cert.certificate_type || "Certificate"} · {cert.serial_no || "-"}
                </Text>
                <Badge label={cert.revoked_at ? "revoked" : cert.pdf_status || "issued"} state={cert.revoked_at ? "revoked" : cert.pdf_status === "ready" ? "active" : "pending"} />
              </View>
              <Text style={uiStyles.muted}>{tr(locale, "Issued:", "जारी तिथि:")} {cert.issued_on || "-"}</Text>
              {cert.pdf_status === "ready" && (
                <PrimaryButton
                  testID={`cert-pdf-${idx}`}
                  tone="ghost"
                  disabled={certBusyId === cert.id}
                  title={certBusyId === cert.id ? tr(locale, "Opening PDF...", "PDF खुल रही है...") : tr(locale, "Open Authorized PDF", "प्रमाणपत्र PDF खोलें")}
                  onPress={() => void openCertPdf(cert)}
                />
              )}
            </View>
          ))}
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}
      <Card>
        <SectionTitle>{tr(locale, "Account & Language", "खाता और भाषा")}</SectionTitle>
        <Text style={uiStyles.body}>{caps?.displayName}</Text>
        <PrimaryButton testID="family-more-locale" tone="ghost" title={locale === "en" ? "Switch to हिन्दी" : "Switch to English"} onPress={toggleLocale} />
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
        ) : devices.map((d, dIdx) => (
          <View key={d.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
            <View style={uiStyles.row}>
              <Text style={[uiStyles.body, { flex: 1 }]}>{d.device_label} ({d.platform})</Text>
              <Badge label={d.revoked_at ? "removed" : "active"} state={d.revoked_at ? "revoked" : "active"} />
            </View>
            <Text style={uiStyles.muted}>{tr(locale, "Last seen:", "अंतिम सक्रिय:")} {formatIstDate(d.last_seen_at)} · v{d.app_version}</Text>
            {!d.revoked_at && (
              <PrimaryButton testID={`family-dev-remove-${dIdx}`} tone="ghost" title={tr(locale, "Remove device", "डिवाइस हटाएँ")} onPress={() => void removeDevice(d.id)} />
            )}
          </View>
        ))}
        <PrimaryButton tone="ghost" title={tr(locale, "Clear local cache", "स्थानीय कैश साफ करें")} onPress={() => { clearLocalCache(); setMsg(tr(locale, "Local cache cleared.", "कैश साफ कर दिया गया।")); }} />
        <PrimaryButton testID="family-sign-out" tone="danger" title={tr(locale, "Sign out securely", "सुरक्षित साइन आउट")} onPress={() => void signOut("local")} />
        <PrimaryButton testID="family-sign-out-all" tone="ghost" title={tr(locale, "Sign out all devices", "सभी डिवाइस से साइन आउट")} onPress={() => void signOut("global")} />
      </Card>
    </ScrollView>
  );
}
