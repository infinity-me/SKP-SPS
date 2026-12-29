import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { formatInrFromPaise, formatIstDate, getIstTodayIso, tr } from "@skp/design";
import type { AttendanceStatus, OfflineAttendanceDraft } from "@skp/mobile-core";
import { APP_CONFIG } from "../config";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, uiStyles } from "../components/Ui";

function StaffHeader() {
  const { locale, caps, activeRole } = useStaff();
  return (
    <Card style={{ backgroundColor: "#102338", borderColor: "#102338" }}>
      <Text style={{ color: "#93C5FD", fontSize: 11, fontWeight: "700" }}>
        {(activeRole || "STAFF").toUpperCase()} {APP_CONFIG.isStaging ? "· STAGING" : ""}
      </Text>
      <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>{caps?.displayName}</Text>
      <Text style={{ color: "#CBD5E1", fontSize: 12 }}>
        {caps?.schoolName} · MFA: {caps?.mfaLevel || "aal1"}
      </Text>
    </Card>
  );
}

export function TodayTab() {
  const { locale, caps, hasPerm, api } = useStaff();
  const [mgmt, setMgmt] = useState<Record<string, any> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!hasPerm("reports.management") && !hasPerm("approvals.decide")) return;
    void api.request<Record<string, any>>("/api/v1/management/academics").then((r) => {
      if (r.ok) setMgmt(r.data);
      else setErr(r.message);
    });
  }, [api, hasPerm]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <StaffHeader />
      {caps?.mfaRequired && !caps.mfaSatisfied && (
        <Banner tone="warning" text={tr(locale, "Two-factor MFA (AAL2) is required on the web portal for privileged management & approval actions.", "प्रबंधन एवं स्वीकृति कार्यों के लिए वेब पोर्टल पर MFA (AAL2) आवश्यक है।")} />
      )}
      {err && <Banner tone="error" text={err} />}
      {mgmt && (
        <Card>
          <SectionTitle>{tr(locale, "Management Exceptions & Summary", "प्रबंधन सारांश")}</SectionTitle>
          <Text style={uiStyles.body}>{tr(locale, "Active pupils", "सक्रिय छात्र")}: {mgmt.activePupils ?? "Unavailable"}</Text>
          <Text style={uiStyles.body}>{tr(locale, "Net collections", "शुद्ध संग्रह")}: {formatInrFromPaise(mgmt.finance?.netReceiptsPaise)}</Text>
          <Text style={uiStyles.body}>{tr(locale, "Outstanding dues", "बकाया शुल्क")}: {formatInrFromPaise(mgmt.finance?.positiveDuesPaise)}</Text>
          <Text style={uiStyles.muted}>{tr(locale, "Pending approvals", "लंबित स्वीकृतियाँ")}: {(mgmt.approvals ?? []).length}</Text>
        </Card>
      )}
      <Card>
        <SectionTitle>{tr(locale, "Desktop-Only Controls", "डेस्कटॉप कार्य")}</SectionTitle>
        <Text style={uiStyles.muted}>
          {tr(
            locale,
            "Bulk imports, bank destination changes, full payroll calculations, health/counselling narratives, and security settings stay on the protected web portal.",
            "बल्क इम्पोर्ट, बैंक खाता बदलाव, पूरा पेरोल और गोपनीय स्वास्थ्य नोट्स केवल वेब पोर्टल पर उपलब्ध हैं।"
          )}
        </Text>
      </Card>
    </ScrollView>
  );
}

export function ScheduleTab() {
  const { locale, api } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string; isSubstitute?: boolean }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void api.request<{ sections?: any[] }>("/api/v1/attendance/sessions").then((r) => {
      if (r.ok) setSections(r.data.sections ?? []);
      setLoading(false);
    });
  }, [api]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <StaffHeader />
      <Card>
        <SectionTitle>{tr(locale, "Assigned Classes & Cover Duties", "निर्धारित कक्षाएँ एवं स्थानापन्न कार्य")}</SectionTitle>
        {loading && <LoadingState label="Loading schedule..." />}
        {!loading && sections.length === 0 && (
          <Text style={uiStyles.muted}>{tr(locale, "No assigned sections found for today.", "आज के लिए कोई निर्धारित कक्षा नहीं मिली।")}</Text>
        )}
        {sections.map((s) => (
          <View key={s.sectionId} style={[uiStyles.row, { paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }]}>
            <Text style={uiStyles.body}>{s.label}</Text>
            {s.isSubstitute && <Badge label="COVER" state="pending" />}
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

export function WorkTab() {
  const { locale, caps, hasPerm, api, draftQueue } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [sectionId, setSectionId] = useState("");
  const [sessionInfo, setSessionInfo] = useState<{ id: string; state: string; version: number } | null>(null);
  const [rosterRev, setRosterRev] = useState<string | null>(null);
  const [roster, setRoster] = useState<Array<{ id: string; roll_no: number | null; students?: { full_name?: string; admission_no?: string } }>>([]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [savedDrafts, setSavedDrafts] = useState<OfflineAttendanceDraft[]>([]);
  const [manualBarcode, setManualBarcode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const today = getIstTodayIso();

  const loadDrafts = useCallback(async () => {
    if (draftQueue) setSavedDrafts(await draftQueue.list());
  }, [draftQueue]);

  const loadSection = useCallback(async (secId: string) => {
    setErr(null);
    const qs = secId ? `?sectionId=${encodeURIComponent(secId)}&date=${today}` : "";
    const r = await api.request<Record<string, any>>(`/api/v1/attendance/sessions${qs}`);
    if (!r.ok) { setErr(r.message); return; }
    setSections(r.data.sections ?? []);
    if (!secId && r.data.sections?.[0]?.sectionId) {
      setSectionId(r.data.sections[0].sectionId);
      return;
    }
    setSessionInfo(r.data.session ?? null);
    setRosterRev(r.data.rosterRevision ?? null);
    setRoster(r.data.roster ?? []);
    const m: Record<string, AttendanceStatus> = {};
    for (const e of r.data.entries ?? []) m[e.enrolment_id] = e.status;
    setMarks(m);
  }, [api, today]);

  useEffect(() => {
    void loadDrafts();
    if (hasPerm("attendance.read") || hasPerm("attendance.mark")) void loadSection(sectionId);
  }, [hasPerm, loadDrafts, loadSection, sectionId]);

  const saveDraftOrQueue = async () => {
    if (!sectionId || !caps?.schoolId || !caps.profileId || !draftQueue) return;
    setErr(null);
    setMsg(null);
    let sess = sessionInfo;
    let rev = rosterRev;
    if (!sess || !rev) {
      const op = await api.request<{ session: { id: string; state: string; version: number }; rosterRevision: string }>("/api/v1/attendance/sessions", {
        method: "POST",
        body: { action: "open_session", sectionId, sessionDate: today, attendanceMode: "daily" },
      });
      if (!op.ok) { setErr(op.message); return; }
      sess = op.data.session;
      rev = op.data.rosterRevision;
      setSessionInfo(sess);
      setRosterRev(rev);
    }

    const opId = `mob-${sectionId.slice(0, 8)}-${today}-${Date.now()}`;
    const draftObj: OfflineAttendanceDraft = {
      operationId: opId,
      actorProfileId: caps.profileId,
      schoolId: caps.schoolId,
      branchId: null,
      sectionId,
      sessionId: sess.id,
      sessionDate: today,
      period: null,
      baseVersion: sess.version,
      rosterRevision: rev,
      entries: { ...marks },
      state: "unsent",
      savedAtIso: new Date().toISOString(),
      expiresAtIso: new Date(Date.now() + 12 * 3600_000).toISOString(),
    };
    await draftQueue.upsert(draftObj);
    const synced = await draftQueue.syncDraft(api, opId);
    await loadDrafts();
    if (synced?.state === "committed") {
      setMsg(tr(locale, "Draft attendance saved safely to server.", "ड्राफ्ट उपस्थिति सर्वर पर सुरक्षित सहेजी गई।"));
      await loadSection(sectionId);
    } else if (synced?.state === "conflict") {
      setErr(tr(locale, "Conflict detected — another edit or roster change occurred. Refresh and review before saving.", "टकराव मिला — किसी अन्य शिक्षक का बदलाव या रोस्टर परिवर्तन हुआ है।"));
    } else {
      setMsg(tr(locale, "Offline draft stored securely on this device (UNSENT). Retry when connected.", "ऑफ़लाइन ड्राफ्ट इस डिवाइस पर सुरक्षित सहेजा गया (असेंपित)।"));
    }
  };

  const finaliseOnline = async () => {
    if (!sessionInfo || !rosterRev) return;
    const entries = roster.filter((r) => marks[r.id]).map((r) => ({ enrolmentId: r.id, status: marks[r.id] }));
    if (entries.length < roster.length) {
      setErr(tr(locale, "Mark every pupil before finalising. Untouched rows are never auto-marked absent.", "अंतिम करने से पहले हर छात्र को चिह्नित करें।"));
      return;
    }
    const r = await api.request("/api/v1/attendance/sessions", {
      method: "POST",
      body: {
        action: "finalise",
        sessionId: sessionInfo.id,
        expectedVersion: sessionInfo.version,
        expectedRosterRevision: rosterRev,
        operationId: `mobfin-${sectionId.slice(0, 8)}-${today}-${Date.now()}`,
        entries,
      },
    });
    if (!r.ok) setErr(r.message);
    else {
      setMsg(tr(locale, "Attendance finalised online. Single absence alert queued for guardians.", "उपस्थिति ऑनलाइन अंतिम की गई।"));
      await loadSection(sectionId);
    }
  };

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <StaffHeader />
      {err && <Banner tone="error" text={err} />}
      {msg && <Banner tone="success" text={msg} />}

      {(hasPerm("attendance.read") || hasPerm("attendance.mark")) && (
        <Card>
          <SectionTitle>{tr(locale, "Attendance Register (Versioned)", "उपस्थिति रजिस्टर")}</SectionTitle>
          <Text style={uiStyles.muted}>{today} · {sessionInfo ? `${sessionInfo.state.toUpperCase()} (v${sessionInfo.version})` : "Not opened"}</Text>
          {sections.length > 1 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {sections.map((s) => (
                <PrimaryButton key={s.sectionId} tone={sectionId === s.sectionId ? "gold" : "ghost"} title={s.label} onPress={() => setSectionId(s.sectionId)} />
              ))}
            </View>
          )}
          {roster.map((stu) => (
            <View key={stu.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
              <Text style={uiStyles.body}>{stu.roll_no ?? "—"}. {stu.students?.full_name}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(["present", "absent", "late", "leave"] as AttendanceStatus[]).map((st) => (
                  <PrimaryButton
                    key={st}
                    tone={marks[stu.id] === st ? (st === "absent" ? "danger" : "navy") : "ghost"}
                    title={st.toUpperCase()}
                    onPress={() => setMarks((p) => ({ ...p, [stu.id]: st }))}
                  />
                ))}
              </View>
            </View>
          ))}
          {roster.length > 0 && (
            <View style={{ gap: 8, marginTop: 8 }}>
              <PrimaryButton title={tr(locale, "Save draft (offline-safe)", "ड्राफ्ट सहेजें")} onPress={() => void saveDraftOrQueue()} />
              <PrimaryButton tone="success" title={tr(locale, "Finalise online only", "ऑनलाइन अंतिम करें")} onPress={() => void finaliseOnline()} />
            </View>
          )}
        </Card>
      )}

      {savedDrafts.length > 0 && (
        <Card>
          <SectionTitle>{tr(locale, "Local Draft Queue", "स्थानीय ड्राफ्ट कतार")}</SectionTitle>
          {savedDrafts.map((d) => (
            <View key={d.operationId} style={uiStyles.row}>
              <Text style={uiStyles.muted}>{d.sessionDate} (v{d.baseVersion})</Text>
              <Badge label={d.state} state={d.state} />
            </View>
          ))}
        </Card>
      )}

      {hasPerm("library.manage") && caps?.featureFlags.library_enabled && (
        <Card>
          <SectionTitle>{tr(locale, "Library Manual Barcode (Camera Fallback)", "पुस्तकालय बारकोड")}</SectionTitle>
          <TextInput
            value={manualBarcode}
            onChangeText={setManualBarcode}
            placeholder="000901 (preserves leading zeros)"
            style={{ minHeight: 44, borderWidth: 1, borderColor: "#D5DEE8", borderRadius: 12, paddingHorizontal: 12 }}
          />
          <Text style={uiStyles.muted}>{tr(locale, "Camera permission is optional; manual entry always preserves leading zeros.", "कैमरा वैकल्पिक है; मैनुअल प्रविष्टि में प्रारंभिक शून्य सुरक्षित रहते हैं।")}</Text>
        </Card>
      )}
    </ScrollView>
  );
}

export function InboxTab() {
  const { locale, api } = useStaff();
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    void api.request<{ items?: any[]; messages?: any[] }>("/api/v1/me/inbox").then((r) => {
      if (r.ok) setItems(r.data.items ?? r.data.messages ?? []);
    });
  }, [api]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <StaffHeader />
      <Banner tone="info" text={tr(locale, "External delivery is disabled. Internal notices appear here.", "बाहरी संदेश बंद हैं। आंतरिक सूचनाएँ यहाँ दिखती हैं।")} />
      {items.length === 0 ? (
        <Card><Text style={uiStyles.muted}>{tr(locale, "No inbox messages yet.", "कोई संदेश नहीं है।")}</Text></Card>
      ) : items.map((m) => (
        <Card key={m.id}>
          <Text style={uiStyles.h2}>{m.title || "Notice"}</Text>
          <Text style={uiStyles.body}>{m.body}</Text>
          <Text style={uiStyles.muted}>{formatIstDate(m.created_at)}</Text>
        </Card>
      ))}
    </ScrollView>
  );
}

export function MoreTab() {
  const { locale, toggleLocale, caps, activeRole, setActiveRole, signOut, api } = useStaff();
  const [slips, setSlips] = useState<any[]>([]);

  useEffect(() => {
    if (!caps?.featureFlags.payroll_enabled) return;
    void api.request<{ myPayslips?: any[] }>("/api/v1/staff/payroll").then((r) => {
      if (r.ok) setSlips(r.data.myPayslips ?? []);
    });
  }, [api, caps?.featureFlags.payroll_enabled]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={uiStyles.content}>
      <StaffHeader />
      <Card>
        <SectionTitle>{tr(locale, "My Account & Role Mode", "खाता और भूमिका")}</SectionTitle>
        <PrimaryButton tone="ghost" title={locale === "en" ? "Switch to हिन्दी" : "Switch to English"} onPress={toggleLocale} />
        {(caps?.staffRoles ?? []).length > 1 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {(caps?.staffRoles ?? []).map((r) => (
              <PrimaryButton key={r} tone={activeRole === r ? "gold" : "ghost"} title={r} onPress={() => setActiveRole(r)} />
            ))}
          </View>
        )}
      </Card>
      <Card>
        <SectionTitle>{tr(locale, "My Released Payslips", "मेरी जारी वेतन पर्चियाँ")}</SectionTitle>
        <Text style={uiStyles.muted}>
          {slips.length === 0
            ? tr(locale, "No released payslips available. Salary PDFs are never cached on this device.", "कोई जारी वेतन पर्ची नहीं है। वेतन PDF डिवाइस पर कैश नहीं होते।")
            : `${slips.length} released slip(s) available.`}
        </Text>
      </Card>
      <PrimaryButton tone="danger" title={tr(locale, "Sign out & wipe local drafts", "सुरक्षित साइन आउट")} onPress={() => void signOut()} />
    </ScrollView>
  );
}
