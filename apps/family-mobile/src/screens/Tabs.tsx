import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { formatInrFromPaise, formatIstDate, tr } from "@skp/design";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, EmptyState, LoadingState, PrimaryButton, SectionTitle, uiStyles } from "../components/Ui";
import { APP_CONFIG } from "../config";

function SubjectHeader() {
  const { locale, caps, activeMode, childrenList, selectedStudentId, selectStudent, lastRefreshIso } = useFamily();
  const selectedChild = childrenList.find((c) => c.studentId === selectedStudentId);
  return (
    <Card style={{ backgroundColor: "#183451", borderColor: "#183451" }}>
      <View style={uiStyles.row}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#FDF6E1", fontSize: 11, fontWeight: "700" }}>
            {activeMode === "student" ? tr(locale, "STUDENT MODE", "छात्र मोड") : tr(locale, "GUARDIAN MODE", "अभिभावक मोड")}
            {APP_CONFIG.isStaging ? " · STAGING" : ""}
          </Text>
          <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>
            {selectedChild ? selectedChild.fullName : caps?.displayName || "Family"}
          </Text>
          <Text style={{ color: "#D5DEE8", fontSize: 12 }}>
            {caps?.schoolName} · {lastRefreshIso ? formatIstDate(lastRefreshIso) : ""}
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
  const { locale, caps, activeMode, childrenList, selectedStudentId, refreshIdentity, api, subjectGen } = useFamily();
  const [depts, setDepts] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (activeMode === "guardian" && !selectedStudentId) { setDepts(null); return; }
    const ctrl = new AbortController();
    setLoading(true);
    setDepts(null);
    const qs = selectedStudentId ? `?studentId=${encodeURIComponent(selectedStudentId)}` : "";
    const res = await api.request<Record<string, any>>(`/api/v1/me/departments${qs}`, { signal: ctrl.signal });
    if (res.ok) setDepts(res.data);
    setLoading(false);
  }, [activeMode, api, selectedStudentId, subjectGen]);

  useEffect(() => { void load(); }, [load]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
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
      {depts?.enabledModules && (
        <Card>
          <SectionTitle>{tr(locale, "Enabled Services", "सक्रिय सेवाएँ")}</SectionTitle>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {Object.entries(depts.enabledModules as Record<string, boolean>).filter(([, v]) => v).length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No extra department services are active for this selection.", "इस चयन के लिए कोई अतिरिक्त विभाग सेवा सक्रिय नहीं है।")}</Text>
            ) : (
              Object.entries(depts.enabledModules as Record<string, boolean>)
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
        <PrimaryButton tone="ghost" title={tr(locale, "Refresh", "ताज़ा करें")} onPress={() => { void refreshIdentity(); void load(); }} />
      </Card>
    </ScrollView>
  );
}

export function AcademicsTab() {
  const { locale, activeMode, selectedStudentId, api, subjectGen } = useFamily();
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (activeMode === "guardian" && !selectedStudentId) { setData(null); setErr(null); return; }
    const ctrl = new AbortController();
    setLoading(true);
    setErr(null);
    setData(null);
    const path = activeMode === "student" ? "/api/v1/me/student/overview" : `/api/v1/me/children/${encodeURIComponent(selectedStudentId!)}/overview`;
    void api.request<Record<string, any>>(path, { signal: ctrl.signal }).then((res) => {
      if (ctrl.signal.aborted) return;
      if (!res.ok) setErr(res.message);
      else setData(res.data);
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [activeMode, api, selectedStudentId, subjectGen]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <SubjectHeader />
      {activeMode === "guardian" && !selectedStudentId && <Banner tone="warning" text={tr(locale, "Choose a child first to view attendance, timetable, homework and published reports.", "उपस्थिति और रिपोर्ट देखने के लिए पहले बच्चा चुनें।")} />}
      {loading && <LoadingState label={tr(locale, "Loading academics...", "पढ़ाई का विवरण लोड हो रहा है...")} />}
      {err && <Banner tone="error" text={err} />}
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
            {(data.assignments ?? []).length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No published assignments yet.", "कोई प्रकाशित गृहकार्य नहीं है।")}</Text>
            ) : (data.assignments ?? []).map((a: any) => (
              <View key={a.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }}>
                <Text style={uiStyles.body}>{a.title}</Text>
                <Text style={uiStyles.muted}>{formatIstDate(a.due_at)} · {a.status || "open"}</Text>
              </View>
            ))}
          </Card>
          <Card>
            <SectionTitle>{tr(locale, "Published Report Cards", "प्रकाशित रिपोर्ट कार्ड")}</SectionTitle>
            {(data.reports ?? []).length === 0 ? (
              <Text style={uiStyles.muted}>{tr(locale, "No released reports yet.", "कोई रिपोर्ट प्रकाशित नहीं हुई है।")}</Text>
            ) : (data.reports ?? []).map((rep: any) => (
              <View key={rep.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
                <View style={uiStyles.row}>
                  <Text style={uiStyles.body}>{rep.snapshot?.examinationName || "Report"} (Rev {rep.revision})</Text>
                  <Badge label={rep.state} state={rep.state} />
                </View>
                <Text style={uiStyles.muted}>{rep.snapshot?.percentage != null ? `${rep.snapshot.percentage}%` : "Unavailable"}</Text>
              </View>
            ))}
          </Card>
        </>
      )}
    </ScrollView>
  );
}

export function TasksTab() {
  const { locale, activeMode, selectedStudentId, api, subjectGen } = useFamily();
  const [invData, setInvData] = useState<Record<string, any> | null>(null);
  const [deptData, setDeptData] = useState<Record<string, any> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (activeMode === "guardian" && !selectedStudentId) { setInvData(null); setDeptData(null); setErr(null); return; }
    const ctrl = new AbortController();
    setLoading(true);
    setErr(null);
    const qs = selectedStudentId ? `?studentId=${encodeURIComponent(selectedStudentId)}` : "";
    void Promise.all([
      api.request<Record<string, any>>(`/api/v1/me/invoices${qs}`, { signal: ctrl.signal }),
      api.request<Record<string, any>>(`/api/v1/me/departments${qs}`, { signal: ctrl.signal }),
    ]).then(([invR, depR]) => {
      if (ctrl.signal.aborted) return;
      if (!invR.ok) setErr(invR.message);
      else setInvData(invR.data);
      if (depR.ok) setDeptData(depR.data);
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [activeMode, api, selectedStudentId, subjectGen]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <SubjectHeader />
      {loading && <LoadingState label={tr(locale, "Loading fees & family tasks...", "शुल्क और कार्य लोड हो रहे हैं...")} />}
      {err && <Banner tone="error" text={err} />}
      {invData && (
        <Card>
          <SectionTitle>{tr(locale, "Fees & Receipts", "शुल्क व रसीदें")}</SectionTitle>
          {invData.requiresChildSelection ? (
            <Banner tone="warning" text={tr(locale, "Select a child above to view their fee account.", "शुल्क देखने के लिए बच्चा चुनें।")} />
          ) : (
            <>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Due now", "अभी देय")}</Text><Text style={uiStyles.h2}>{formatInrFromPaise(invData.summary?.dueNowPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Awaiting verification", "सत्यापन प्रतीक्षित")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary?.awaitingVerificationPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Confirmed paid", "पुष्ट भुगतान")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary?.confirmedPaidPaise)}</Text></View>
              <View style={uiStyles.row}><Text style={uiStyles.muted}>{tr(locale, "Credit available", "उपलब्ध क्रेडिट")}</Text><Text style={uiStyles.body}>{formatInrFromPaise(invData.summary?.creditAvailablePaise)}</Text></View>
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
  const { locale, api, subjectGen } = useFamily();
  const [msgs, setMsgs] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const res = await api.request<{ items?: any[]; messages?: any[] }>("/api/v1/me/inbox");
    if (!res.ok) setErr(res.message);
    else setMsgs(res.data.items ?? res.data.messages ?? []);
    setLoading(false);
  }, [api, subjectGen]);

  useEffect(() => { void load(); }, [load]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <SubjectHeader />
      <Banner tone="info" text={tr(locale, "External SMS/WhatsApp/push are disabled. All verified alerts arrive in this inbox.", "बाहरी SMS/WhatsApp/पुश बंद हैं। सभी सत्यापित सूचनाएँ इस इनबॉक्स में मिलती हैं।")} />
      {loading && <LoadingState label={tr(locale, "Loading inbox...", "इनबॉक्स लोड हो रहा है...")} />}
      {err && <Banner tone="error" text={err} />}
      {!loading && msgs.length === 0 && (
        <EmptyState title={tr(locale, "Inbox is empty", "इनबॉक्स खाली है")} body={tr(locale, "School notices, attendance alerts, and replies will appear here.", "स्कूल सूचनाएँ और अपडेट यहाँ दिखाई देंगे।")} />
      )}
      {msgs.map((m) => (
        <Card key={m.id}>
          <View style={uiStyles.row}>
            <Text style={uiStyles.h2}>{m.title || m.subject || "Update"}</Text>
            <Badge label={m.read_at ? "read" : "new"} state={m.read_at ? "active" : "pending"} />
          </View>
          <Text style={uiStyles.body}>{m.body || ""}</Text>
          <Text style={uiStyles.muted}>{formatIstDate(m.created_at)}</Text>
        </Card>
      ))}
    </ScrollView>
  );
}

export function MoreTab() {
  const { locale, toggleLocale, caps, activeMode, setActiveMode, signOut, clearLocalCache, api } = useFamily();
  const [devices, setDevices] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    const res = await api.request<{ devices?: any[] }>("/api/v1/me/devices");
    if (res.ok) setDevices(res.data.devices ?? []);
  }, [api]);

  useEffect(() => { void loadDevices(); }, [loadDevices]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <SubjectHeader />
      {msg && <Banner tone="success" text={msg} />}
      <Card>
        <SectionTitle>{tr(locale, "Account & Language", "खाता और भाषा")}</SectionTitle>
        <Text style={uiStyles.body}>{caps?.displayName}</Text>
        <PrimaryButton tone="ghost" title={locale === "en" ? "Switch to हिन्दी" : "Switch to English"} onPress={toggleLocale} />
        {(caps?.familyModes ?? []).length > 1 && (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <PrimaryButton tone={activeMode === "student" ? "gold" : "ghost"} title="Student mode" onPress={() => setActiveMode("student")} />
            <PrimaryButton tone={activeMode === "guardian" ? "gold" : "ghost"} title="Guardian mode" onPress={() => setActiveMode("guardian")} />
          </View>
        )}
      </Card>
      <Card>
        <SectionTitle>{tr(locale, "Devices & Privacy", "डिवाइस और गोपनीयता")}</SectionTitle>
        <Text style={uiStyles.muted}>{tr(locale, "Push notifications are disabled on staging. Registered devices:", "स्टेजिंग पर पुश बंद हैं। पंजीकृत डिवाइस:")} {devices.length}</Text>
        <PrimaryButton tone="ghost" title={tr(locale, "Clear local cache", "स्थानीय कैश साफ करें")} onPress={() => { clearLocalCache(); setMsg(tr(locale, "Local cache cleared.", "कैश साफ कर दिया गया।")); }} />
        <PrimaryButton
          tone="danger"
          title={tr(locale, "Sign out securely", "सुरक्षित साइन आउट")}
          onPress={() => void signOut()}
        />
      </Card>
    </ScrollView>
  );
}
