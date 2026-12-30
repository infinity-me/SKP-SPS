import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatInrFromPaise, formatIstDate, getIstTodayIso, SKP_COLORS, SKP_RADIUS, tr } from "@skp/design";
import { diffAttendanceDraftConflict, type AttendanceStatus, type OfflineAttendanceDraft } from "@skp/mobile-core";
import { APP_CONFIG } from "../config";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, uiStyles, useFontScaleKey } from "../components/Ui";

interface MgmtAcademicsResponse {
  activePupils?: { status?: string; count?: number | null; truncated?: boolean };
  finance?: { status?: string; netReceiptsPaise?: number | null; positiveDuesPaise?: number | null };
  pendingQueues?: { approvals?: number | null; studentLeaves?: number | null; teacherLeaves?: number | null; reEvaluations?: number | null };
  approvals?: Array<{ id: string; entity_type?: string; status?: string }>;
  approvalsError?: string | null;
}

interface InboxMsgItem {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string | null;
}

interface PayslipRow {
  id: string;
  net_paise: number;
  gross_paise: number;
  deduction_total_paise: number;
  payroll_runs?: { period_month?: string; run_kind?: string; status?: string } | null;
}

interface LibraryLookupCopy {
  id: string;
  accession_no: string;
  barcode: string;
  availability: string;
  shelf_location?: string | null;
  library_titles?: { title?: string; authors?: string } | null;
}

interface LibraryActiveLoan {
  id: string;
  issued_on: string;
  due_on: string;
  status: string;
}

function StaffHeader() {
  const { caps, activeRole } = useStaff();
  const fsKey = useFontScaleKey();
  return (
    <Card style={{ backgroundColor: SKP_COLORS.navyDark, borderColor: SKP_COLORS.navyDark }}>
      <Text key={`r-${fsKey}`} allowFontScaling style={{ color: "#93C5FD", fontSize: 11, fontWeight: "700" }}>
        {(activeRole || "STAFF").toUpperCase()}
        {APP_CONFIG.isStaging ? " · STAGING" : APP_CONFIG.appEnv === "isolated" ? " · ISOLATED" : ""}
      </Text>
      <Text key={`n-${fsKey}`} allowFontScaling style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>
        {caps?.displayName}
      </Text>
      <Text key={`m-${fsKey}`} allowFontScaling style={{ color: "#CBD5E1", fontSize: 12 }}>
        {caps?.schoolName} · MFA: {caps?.mfaLevel || "aal1"}
      </Text>
    </Card>
  );
}

/** Native TOTP MFA Challenge / Verify inside SKP Staff (Phase 8.1 §4 — upgrades token to AAL2 in-app!). */
function NativeMfaCard() {
  const { locale, caps, listMfaFactors, enrollTotp, verifyTotp } = useStaff();
  const [factors, setFactors] = useState<Array<{ id: string; friendlyName: string; status: string }>>([]);
  const [activeFactorId, setActiveFactorId] = useState<string>("");
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const openPanel = async () => {
    setOpen(true);
    setErr(null);
    setMsg(null);
    const r = await listMfaFactors();
    if (!r.ok) { setErr(r.message || "Could not load authenticator status."); return; }
    setFactors(r.totp);
    const verified = r.totp.find((f) => f.status === "verified");
    if (verified) setActiveFactorId(verified.id);
  };

  const startEnroll = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await enrollTotp();
      if (!r.ok || !r.factorId) { setErr(r.message || "Setup failed."); return; }
      setActiveFactorId(r.factorId);
      setEnrollSecret(r.secret || null);
      setMsg(tr(locale, "Add the setup key below to your authenticator app, then enter the 6-digit code.", "नीचे दी गई कुंजी अपने ऑथेंटिकेटर ऐप में जोड़ें और 6 अंकों का कोड दर्ज करें।"));
    } finally {
      setBusy(false);
    }
  };

  const submitVerify = async () => {
    if (!activeFactorId) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const r = await verifyTotp(activeFactorId, code);
      if (!r.ok) { setErr(r.message || "Verification failed."); return; }
      setCode("");
      setEnrollSecret(null);
      setOpen(false);
      setMsg(tr(locale, "MFA verified — native session upgraded to AAL2.", "MFA सत्यापित — सत्र AAL2 पर अपडेट हुआ।"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <View style={uiStyles.row}>
        <SectionTitle>{tr(locale, "Two-Factor Verification (MFA)", "दो-चरणीय सत्यापन (MFA)")}</SectionTitle>
        <Badge label={(caps?.mfaLevel || "aal1").toUpperCase()} state={caps?.mfaLevel === "aal2" ? "active" : "pending"} />
      </View>
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}
      {!open ? (
        <PrimaryButton
          tone={caps?.mfaLevel === "aal2" ? "ghost" : "gold"}
          title={caps?.mfaLevel === "aal2" ? tr(locale, "Verified (AAL2) — Manage", "सत्यापित (AAL2)") : tr(locale, "Verify MFA in app", "ऐप में MFA सत्यापित करें")}
          onPress={() => void openPanel()}
        />
      ) : (
        <View style={{ gap: 8 }}>
          {factors.filter((f) => f.status === "verified").length === 0 && !enrollSecret && (
            <PrimaryButton tone="gold" disabled={busy} title={tr(locale, "Set up Authenticator App", "ऑथेंटिकेटर सेट करें")} onPress={() => void startEnroll()} />
          )}
          {enrollSecret && (
            <Banner tone="info" text={`Setup key (keep private): ${enrollSecret}`} />
          )}
          {activeFactorId ? (
            <>
              <TextInput
                accessibilityLabel="6-digit authenticator code"
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                placeholder="123456"
                style={{ minHeight: 44, borderWidth: 1, borderColor: SKP_COLORS.border, borderRadius: SKP_RADIUS.md, paddingHorizontal: 12, backgroundColor: "#FFFFFF", color: SKP_COLORS.ink }}
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <PrimaryButton disabled={busy || code.length !== 6} title={tr(locale, "Verify 6-digit code", "कोड सत्यापित करें")} onPress={() => void submitVerify()} />
                <PrimaryButton tone="ghost" title={tr(locale, "Cancel", "रद्द करें")} onPress={() => { setOpen(false); setCode(""); setEnrollSecret(null); }} />
              </View>
            </>
          ) : (
            <PrimaryButton tone="ghost" title={tr(locale, "Close", "बंद करें")} onPress={() => setOpen(false)} />
          )}
        </View>
      )}
    </Card>
  );
}

export function TodayTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, caps, hasPerm, api } = useStaff();
  const [mgmt, setMgmt] = useState<MgmtAcademicsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!hasPerm("reports.management") && !hasPerm("approvals.decide")) {
      setMgmt(null);
      return;
    }
    const ctrl = new AbortController();
    void api.request<MgmtAcademicsResponse>("/api/v1/management/academics", { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (r.ok) setMgmt(r.data);
      else setErr(r.message);
    });
    return () => ctrl.abort();
  }, [api, hasPerm]);

  const pupilLabel =
    mgmt?.activePupils?.status === "ok" || mgmt?.activePupils?.status === "measured_zero"
      ? `${mgmt.activePupils.count ?? 0}${mgmt.activePupils.truncated ? " (truncated)" : ""}`
      : tr(locale, "Unavailable", "उपलब्ध नहीं");

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      {caps?.mfaRequired && !caps.mfaSatisfied && <NativeMfaCard />}
      {err && <Banner tone="error" text={err} />}
      {mgmt && (
        <Card>
          <SectionTitle>{tr(locale, "Management Exceptions & Summary", "प्रबंधन सारांश")}</SectionTitle>
          <Text style={uiStyles.body}>{tr(locale, "Active pupils", "सक्रिय छात्र")}: {pupilLabel}</Text>
          <Text style={uiStyles.body}>{tr(locale, "Net collections", "शुद्ध संग्रह")}: {mgmt.finance?.status === "ok" ? formatInrFromPaise(mgmt.finance.netReceiptsPaise) : tr(locale, "Unavailable", "उपलब्ध नहीं")}</Text>
          <Text style={uiStyles.body}>{tr(locale, "Outstanding dues", "बकाया शुल्क")}: {mgmt.finance?.status === "ok" ? formatInrFromPaise(mgmt.finance.positiveDuesPaise) : tr(locale, "Unavailable", "उपलब्ध नहीं")}</Text>
          <Text style={uiStyles.muted}>
            {tr(locale, "Pending approvals", "लंबित स्वीकृतियाँ")}: {mgmt.approvalsError ? tr(locale, "Unavailable", "उपलब्ध नहीं") : (mgmt.pendingQueues?.approvals ?? (mgmt.approvals ?? []).length)}
          </Text>
          {mgmt.approvalsError && <Banner tone="warning" text={mgmt.approvalsError} />}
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
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, api } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string; isSubstitute?: boolean }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    void api.request<{ sections?: typeof sections }>("/api/v1/attendance/sessions", { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (r.ok) setSections(r.data.sections ?? []);
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [api]);

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      <Card>
        <SectionTitle>{tr(locale, "Assigned Classes & Cover Duties", "निर्धारित कक्षाएँ एवं स्थानापन्न कार्य")}</SectionTitle>
        {loading && <LoadingState label="Loading schedule..." />}
        {!loading && sections.length === 0 && (
          <Text style={uiStyles.muted}>{tr(locale, "No assigned sections found for today.", "आज के लिए कोई निर्धारित कक्षा नहीं मिली।")}</Text>
        )}
        {sections.map((s) => (
          <View key={s.sectionId} style={[uiStyles.row, { paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }]}>
            <Text style={[uiStyles.body, { flex: 1 }]}>{s.label}</Text>
            {s.isSubstitute && <Badge label="COVER" state="pending" />}
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

export function WorkTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, caps, hasPerm, api, draftQueue } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [sectionId, setSectionId] = useState("");
  const [sessionInfo, setSessionInfo] = useState<{ id: string; state: string; version: number } | null>(null);
  const [rosterRev, setRosterRev] = useState<string | null>(null);
  const [roster, setRoster] = useState<Array<{ id: string; roll_no: number | null; students?: { full_name?: string; admission_no?: string } }>>([]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [savedDrafts, setSavedDrafts] = useState<OfflineAttendanceDraft[]>([]);
  const [manualBarcode, setManualBarcode] = useState("");
  const [lookupCopy, setLookupCopy] = useState<LibraryLookupCopy | null>(null);
  const [lookupLoan, setLookupLoan] = useState<LibraryActiveLoan | null>(null);
  const [libMsg, setLibMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sectionGenRef = useRef(0);
  const today = getIstTodayIso();

  const loadDrafts = useCallback(async () => {
    if (draftQueue) setSavedDrafts(await draftQueue.list());
  }, [draftQueue]);

  const loadSection = useCallback(async (secId: string) => {
    const myGen = ++sectionGenRef.current;
    setErr(null);
    if (secId) {
      setSessionInfo(null);
      setRosterRev(null);
      setRoster([]);
      setMarks({});
    }
    const qs = secId ? `?sectionId=${encodeURIComponent(secId)}&date=${today}` : "";
    const r = await api.request<{
      sections?: Array<{ sectionId: string; label: string }>;
      session?: { id: string; state: string; version: number } | null;
      rosterRevision?: string | null;
      roster?: Array<{ id: string; roll_no: number | null; students?: { full_name?: string; admission_no?: string } }>;
      entries?: Array<{ enrolment_id: string; status: AttendanceStatus }>;
    }>(`/api/v1/attendance/sessions${qs}`);
    if (myGen !== sectionGenRef.current) return;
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

    const secLabel = sections.find((s) => s.sectionId === sectionId)?.label || "Class";
    const opId = `mob-${sectionId.slice(0, 8)}-${today}-${Date.now()}`;
    const draftObj: OfflineAttendanceDraft = {
      operationId: opId,
      actorProfileId: caps.profileId,
      schoolId: caps.schoolId,
      branchId: null,
      sectionId,
      sectionLabel: secLabel,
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
      setErr(tr(locale, "Conflict detected — another edit or roster change occurred. Review differences below before saving.", "टकराव मिला — नीचे अंतर देखें।"));
    } else if (synced?.state === "cancelled") {
      setErr(synced.lastErrorMessage || tr(locale, "Assignment revoked or denied — draft cannot sync.", "असाइनमेंट समाप्त या अस्वीकृत।"));
    } else if (synced?.state === "validation_failed") {
      setErr(synced.lastErrorMessage || tr(locale, "Draft rejected by validation — review marks.", "ड्राफ्ट अमान्य है।"));
    } else if (synced?.state === "expired") {
      setErr(tr(locale, "Draft expired before syncing. Refresh the register online.", "ड्राफ्ट की समय-सीमा समाप्त।"));
    } else {
      setMsg(tr(locale, "No connection — draft kept safely on device (UNSENT). Retry when online.", "कनेक्शन नहीं है — ड्राफ्ट डिवाइस पर सुरक्षित है।"));
    }
  };

  const retryDraft = async (d: OfflineAttendanceDraft) => {
    if (!draftQueue) return;
    setErr(null);
    setMsg(null);
    // Retries exact SAME operationId and payload!
    const synced = await draftQueue.syncDraft(api, d.operationId);
    await loadDrafts();
    if (synced?.state === "committed") {
      setMsg(tr(locale, "Queued draft synced once safely.", "कतारबद्ध ड्राफ्ट सुरक्षित सिंक हुआ।"));
      if (d.sectionId === sectionId) await loadSection(sectionId);
    } else if (synced?.lastErrorMessage) {
      setErr(synced.lastErrorMessage);
    }
  };

  const resumeDraft = (d: OfflineAttendanceDraft) => {
    setSectionId(d.sectionId);
    setMarks({ ...d.entries });
    setMsg(tr(locale, `Loaded draft for ${d.sectionLabel || d.sessionDate} (${Object.keys(d.entries).length} marks). Review before saving.`, "ड्राफ्ट लोड हुआ। सहेजने से पहले जाँचें।"));
  };

  const discardDraft = async (operationId: string) => {
    if (!draftQueue) return;
    await draftQueue.remove(operationId);
    await loadDrafts();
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
      setMsg(tr(locale, "Attendance finalised online. Server confirmed alert dispatch state.", "उपस्थिति ऑनलाइन अंतिम की गई।"));
      await loadSection(sectionId);
    }
  };

  const lookupBarcode = async () => {
    const clean = manualBarcode.trim();
    if (!clean) return;
    setLibMsg(null);
    setLookupCopy(null);
    setLookupLoan(null);
    const r = await api.request<{ lookupCopy?: LibraryLookupCopy; activeLoan?: LibraryActiveLoan | null }>(`/api/v1/staff/library?lookupBarcode=${encodeURIComponent(clean)}`);
    if (!r.ok) setLibMsg(r.message);
    else {
      setLookupCopy(r.data.lookupCopy ?? null);
      setLookupLoan(r.data.activeLoan ?? null);
    }
  };

  const returnCopy = async () => {
    if (!lookupLoan) return;
    const r = await api.request("/api/v1/staff/library", { method: "POST", body: { action: "return", loanId: lookupLoan.id } });
    if (!r.ok) setLibMsg(r.message);
    else {
      setLibMsg(tr(locale, "Copy returned cleanly.", "पुस्तक वापसी दर्ज हो गई।"));
      await lookupBarcode();
    }
  };

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      {err && <Banner tone="error" text={err} />}
      {msg && <Banner tone="success" text={msg} />}

      {(hasPerm("attendance.read") || hasPerm("attendance.mark")) && (
        <Card>
          <SectionTitle>{tr(locale, "Attendance Register (Versioned)", "उपस्थिति रजिस्टर")}</SectionTitle>
          <Text style={uiStyles.muted}>{today} · {sessionInfo ? `${sessionInfo.state.toUpperCase()} (v${sessionInfo.version})` : "Open online first"}</Text>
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
          {savedDrafts.map((d) => {
            const diffs = d.state === "conflict" && d.conflictDetail?.serverEntries
              ? diffAttendanceDraftConflict(d.entries, d.conflictDetail.serverEntries)
              : [];
            return (
              <View key={d.operationId} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
                <View style={uiStyles.row}>
                  <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>
                    {d.sectionLabel || "Class"} · {d.sessionDate} (v{d.baseVersion})
                  </Text>
                  <Badge label={d.state} state={d.state} />
                </View>
                <Text style={uiStyles.muted}>
                  {Object.keys(d.entries).length} mark(s) · Attempts: {d.attemptCount ?? 0}
                  {d.lastErrorMessage ? ` · ${d.lastErrorMessage}` : ""}
                </Text>
                {diffs.length > 0 && (
                  <Banner tone="warning" text={`${diffs.length} student(s) differ from server (server v${d.conflictDetail?.serverVersion ?? "?"}). Resume to review before saving.`} />
                )}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {d.state !== "committed" && (
                    <PrimaryButton tone="ghost" title={tr(locale, "Resume", "खोलें")} onPress={() => resumeDraft(d)} />
                  )}
                  {(d.state === "unsent" || d.state === "draft") && (
                    <PrimaryButton title={tr(locale, "Retry Sync", "पुनः सिंक करें")} onPress={() => void retryDraft(d)} />
                  )}
                  <PrimaryButton tone="danger" title={tr(locale, "Discard", "हटाएँ")} onPress={() => void discardDraft(d.operationId)} />
                </View>
              </View>
            );
          })}
        </Card>
      )}

      {(hasPerm("library.circulate") || hasPerm("library.read")) && caps?.featureFlags.library_enabled && (
        <Card>
          <SectionTitle>{tr(locale, "Library Barcode Lookup", "पुस्तकालय बारकोड खोज")}</SectionTitle>
          <TextInput
            value={manualBarcode}
            onChangeText={setManualBarcode}
            placeholder="000901 (preserves leading zeros)"
            style={{ minHeight: 44, borderWidth: 1, borderColor: SKP_COLORS.border, borderRadius: SKP_RADIUS.md, paddingHorizontal: 12, backgroundColor: "#FFFFFF", color: SKP_COLORS.ink }}
          />
          <PrimaryButton title={tr(locale, "Lookup copy", "पुस्तक खोजें")} onPress={() => void lookupBarcode()} />
          {libMsg && <Banner tone="info" text={libMsg} />}
          {lookupCopy && (
            <View style={{ gap: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }}>
              <View style={uiStyles.row}>
                <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>{lookupCopy.library_titles?.title || "Book"}</Text>
                <Badge label={lookupCopy.availability} state={lookupCopy.availability === "available" ? "active" : "pending"} />
              </View>
              <Text style={uiStyles.muted}>Barcode: {lookupCopy.barcode} · Acc: {lookupCopy.accession_no} {lookupCopy.shelf_location ? `· Shelf ${lookupCopy.shelf_location}` : ""}</Text>
              {lookupLoan && (
                <>
                  <Text style={uiStyles.muted}>Active loan due: {lookupLoan.due_on} ({lookupLoan.status})</Text>
                  <PrimaryButton tone="success" title={tr(locale, "Return copy", "वापसी दर्ज करें")} onPress={() => void returnCopy()} />
                </>
              )}
            </View>
          )}
          <Text style={uiStyles.muted}>{tr(locale, "Camera scanning is optional; manual entry always preserves leading zeros.", "कैमरा वैकल्पिक है; मैनुअल प्रविष्टि में शून्य सुरक्षित रहते हैं।")}</Text>
        </Card>
      )}
    </ScrollView>
  );
}

export function InboxTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, api } = useStaff();
  const [items, setItems] = useState<InboxMsgItem[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    // Strict staff scope: never mixes child-scoped Family records into a staff inbox!
    const r = await api.request<{ items?: InboxMsgItem[] }>("/api/v1/me/inbox?scope=staff");
    if (r.ok) setItems(r.data.items ?? []);
    else setErr(r.message);
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const markRead = async (messageId: string) => {
    const r = await api.request("/api/v1/me/inbox", { method: "POST", body: { action: "mark_read", messageId } });
    if (r.ok) void load();
  };

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      <Banner tone="info" text={tr(locale, "External delivery is disabled. Staff notices appear here (Family records stay separate).", "बाहरी संदेश बंद हैं। स्टाफ़ सूचनाएँ यहाँ दिखती हैं।")} />
      {err && <Banner tone="error" text={err} />}
      {items.length === 0 && !err ? (
        <Card><Text style={uiStyles.muted}>{tr(locale, "No staff inbox messages yet.", "कोई स्टाफ़ संदेश नहीं है।")}</Text></Card>
      ) : items.map((m) => (
        <Card key={m.id}>
          <View style={uiStyles.row}>
            <Text style={[uiStyles.h2, { flex: 1 }]}>{m.title || "Notice"}</Text>
            <Badge label={m.readAt ? "read" : "new"} state={m.readAt ? "active" : "pending"} />
          </View>
          <Text style={uiStyles.body}>{m.body}</Text>
          <Text style={uiStyles.muted}>{formatIstDate(m.createdAt)}</Text>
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
  const { locale, toggleLocale, caps, activeRole, setActiveRole, hasPerm, signOut, api } = useStaff();
  const [slips, setSlips] = useState<PayslipRow[]>([]);
  const [slipState, setSlipState] = useState<"idle" | "disabled" | "denied" | "error" | "ok">("idle");

  useEffect(() => {
    if (!caps?.featureFlags.payroll_enabled) {
      setSlipState("disabled");
      return;
    }
    if (!hasPerm("payroll.read_self")) {
      setSlipState("denied");
      return;
    }
    const ctrl = new AbortController();
    void api.request<{ slips?: PayslipRow[] }>("/api/v1/staff/payroll?scope=self", { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (!r.ok) { setSlipState(r.status === 403 ? "denied" : "error"); return; }
      setSlips(r.data.slips ?? []);
      setSlipState("ok");
    });
    return () => ctrl.abort();
  }, [api, caps?.featureFlags.payroll_enabled, hasPerm]);

  return (
    <ScrollView key={fsKey} style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      <NativeMfaCard />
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
        {slipState === "disabled" ? (
          <Text style={uiStyles.muted}>{tr(locale, "Payroll module is currently disabled.", "पेरोल मॉड्यूल अभी बंद है।")}</Text>
        ) : slipState === "denied" ? (
          <Text style={uiStyles.muted}>{tr(locale, "Personal payslip access is not granted for this role.", "इस भूमिका के लिए वेतन पर्ची पहुँच नहीं है।")}</Text>
        ) : slipState === "error" ? (
          <Banner tone="error" text={tr(locale, "Could not load personal payslips right now.", "वेतन पर्चियाँ लोड नहीं हो सकीं।")} />
        ) : slips.length === 0 ? (
          <Text style={uiStyles.muted}>{tr(locale, "No released payslips yet. Salary PDFs are never cached on this device.", "कोई जारी वेतन पर्ची नहीं है। वेतन PDF डिवाइस पर कैश नहीं होते।")}</Text>
        ) : slips.map((s) => (
          <View key={s.id} style={[uiStyles.row, { paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }]}>
            <Text style={uiStyles.body}>{s.payroll_runs?.period_month || "Month"} ({s.payroll_runs?.run_kind || "regular"})</Text>
            <Text style={[uiStyles.body, { fontWeight: "700" }]}>{formatInrFromPaise(s.net_paise)}</Text>
          </View>
        ))}
      </Card>
      <PrimaryButton tone="danger" title={tr(locale, "Sign out & wipe local drafts", "सुरक्षित साइन आउट")} onPress={() => void signOut("local")} />
      <PrimaryButton tone="ghost" title={tr(locale, "Sign out all devices", "सभी डिवाइस से साइन आउट")} onPress={() => void signOut("global")} />
    </ScrollView>
  );
}
