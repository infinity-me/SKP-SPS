import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getIstTodayIso, tr } from "@skp/design";
import {
  diffAttendanceDraftConflict,
  summarizeAttendanceMarks,
  type AttendanceStatus,
  type OfflineAttendanceDraft,
  validateResumeDraft,
} from "@skp/mobile-core";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, PrimaryButton, SectionTitle, SkpTextInput, uiStyles } from "../components/Ui";
import { StaffHeader } from "./StaffHeader";
import { HomeworkSection } from "./HomeworkSection";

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

/**
 * Staff Work Tab (v0.1.2):
 * - Attendance Register (versioned, fixes `resumeDraft` race via `pendingResumeRef`,
 *   preserves full draft identity across force-stop / section switch / reordered replies,
 *   uses durable `FinaliseOperationStore` operation ID across interrupted acknowledgements).
 * - Native Teacher Homework & Submission Review (`HomeworkSection`).
 * - Library Barcode Lookup (preserves leading zeros e.g. `000901`).
 */
export function WorkTab() {
  const insets = useSafeAreaInsets();
  const { locale, caps, offlineMode, activeRole, refreshIdentity, hasPerm, api, draftQueue, finaliseOpStore } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [sectionId, setSectionId] = useState("");
  const [activeDate, setActiveDate] = useState(getIstTodayIso());
  const [sessionInfo, setSessionInfo] = useState<{ id: string; state: string; version: number } | null>(null);
  const [rosterRev, setRosterRev] = useState<string | null>(null);
  const [roster, setRoster] = useState<Array<{ id: string; roll_no: number | null; students?: { full_name?: string; admission_no?: string } }>>([]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [activeDraftOpId, setActiveDraftOpId] = useState<string | null>(null);
  const [activeDraftBaseVersion, setActiveDraftBaseVersion] = useState<number | null>(null);
  const [activeDraftRosterRev, setActiveDraftRosterRev] = useState<string | null>(null);
  const [activeDraftNames, setActiveDraftNames] = useState<Record<string, string>>({});
  const [savedDrafts, setSavedDrafts] = useState<OfflineAttendanceDraft[]>([]);
  const [manualBarcode, setManualBarcode] = useState("");
  const [lookupCopy, setLookupCopy] = useState<LibraryLookupCopy | null>(null);
  const [lookupLoan, setLookupLoan] = useState<LibraryActiveLoan | null>(null);
  const [libMsg, setLibMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [attNotice, setAttNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [queueNotice, setQueueNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const sectionGenRef = useRef(0);
  const pendingResumeRef = useRef<OfflineAttendanceDraft | null>(null);

  const loadDrafts = useCallback(async () => {
    if (!draftQueue) return;
    const raw = await draftQueue.list();
    // Pending drafts (unsent/conflict/validation_failed/draft/syncing) always surface FIRST, newest first,
    // so committed history never buries an unfinished offline draft!
    const isPending = (st: OfflineAttendanceDraft["state"]) => st !== "committed" && st !== "cancelled" && st !== "expired";
    raw.sort((a, b) => {
      const pa = isPending(a.state) ? 0 : 1;
      const pb = isPending(b.state) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return String(b.savedAtIso || "").localeCompare(String(a.savedAtIso || ""));
    });
    setSavedDrafts(raw);
  }, [draftQueue]);

  const loadSection = useCallback(async (secId: string, dateIso: string, resumeDraftObj?: OfflineAttendanceDraft | null) => {
    const myGen = ++sectionGenRef.current;
    setErr(null);
    if (secId && !resumeDraftObj) {
      setSessionInfo(null);
      setRosterRev(null);
      setRoster([]);
      setMarks({});
      setActiveDraftOpId(null);
      setActiveDraftBaseVersion(null);
      setActiveDraftRosterRev(null);
      setActiveDraftNames({});
    }
    const qs = secId ? `?sectionId=${encodeURIComponent(secId)}&date=${encodeURIComponent(dateIso)}` : "";
    const r = await api.request<{
      sections?: Array<{ sectionId: string; label: string }>;
      session?: { id: string; state: string; version: number } | null;
      rosterRevision?: string | null;
      roster?: Array<{ id: string; roll_no: number | null; students?: { full_name?: string; admission_no?: string } }>;
      entries?: Array<{ enrolment_id: string; status: AttendanceStatus }>;
    }>(`/api/v1/attendance/sessions${qs}`);
    // Ignore stale/out-of-order responses strictly!
    if (myGen !== sectionGenRef.current) return;
    if (!r.ok) {
      setErr(r.message);
      return;
    }
    const sortedSections = [...(r.data.sections ?? [])].sort((a, b) => a.label.localeCompare(b.label));
    setSections(sortedSections);
    if (!secId && sortedSections[0]?.sectionId && !pendingResumeRef.current) {
      setSectionId(sortedSections[0].sectionId);
      return;
    }
    const serverEntries = r.data.entries ?? [];
    const serverRoster = r.data.roster ?? [];
    setRoster(serverRoster);
    if (resumeDraftObj) {
      // NEVER overwrite resumed local marks or identity markers with delayed server entries!
      setSessionInfo({
        id: resumeDraftObj.sessionId,
        state: r.data.session?.state || "draft",
        version: resumeDraftObj.baseVersion,
      });
      setRosterRev(resumeDraftObj.rosterRevision);
      setMarks({ ...resumeDraftObj.entries });
      setActiveDraftOpId(resumeDraftObj.operationId);
      setActiveDraftBaseVersion(resumeDraftObj.baseVersion);
      setActiveDraftRosterRev(resumeDraftObj.rosterRevision);
      if (resumeDraftObj.rosterNames) setActiveDraftNames(resumeDraftObj.rosterNames);
      if (r.data.rosterRevision && r.data.rosterRevision !== resumeDraftObj.rosterRevision) {
        setErr(tr(locale, "Roster changed since this draft was saved. Review affected students before syncing.", "इस ड्राफ्ट के बाद कक्षा सूची बदल गई है।"));
      } else if (r.data.session && r.data.session.version !== resumeDraftObj.baseVersion) {
        setErr(tr(locale, `Server version is now v${r.data.session.version} (draft was v${resumeDraftObj.baseVersion}). Resolve conflict before saving.`, `सर्वर संस्करण अब v${r.data.session.version} है।`));
      }
      return;
    }
    setSessionInfo(r.data.session ?? null);
    setRosterRev(r.data.rosterRevision ?? null);
    const m: Record<string, AttendanceStatus> = {};
    for (const e of serverEntries) m[e.enrolment_id] = e.status;
    setMarks(m);
  }, [api, locale]);

  useEffect(() => {
    void loadDrafts();
    if (!hasPerm("attendance.read") && !hasPerm("attendance.mark")) return;
    const resumed = pendingResumeRef.current;
    if (resumed && resumed.sectionId === sectionId && resumed.sessionDate === activeDate) {
      pendingResumeRef.current = null;
      void loadSection(resumed.sectionId, resumed.sessionDate, resumed);
      return;
    }
    void loadSection(sectionId, activeDate, null);
  }, [activeDate, hasPerm, loadDrafts, loadSection, sectionId]);

  const saveDraftOrQueue = async () => {
    if (!sectionId || !caps?.schoolId || !caps.profileId || !draftQueue) return;
    setErr(null);
    setMsg(null);
    setAttNotice(null);
    let sess = sessionInfo;
    let rev = activeDraftRosterRev || rosterRev;
    let baseVer = activeDraftBaseVersion ?? sess?.version;
    if (!sess || !rev || !baseVer) {
      const op = await api.request<{ session: { id: string; state: string; version: number }; rosterRevision: string }>("/api/v1/attendance/sessions", {
        method: "POST",
        body: { action: "open_session", sectionId, sessionDate: activeDate, attendanceMode: "daily" },
      });
      if (!op.ok) {
        setAttNotice({
          tone: "error",
          text: op.status === 0
            ? tr(locale, "Offline with no previously opened session — open this class once online before saving offline. Your selected marks remain on screen.", "ऑफ़लाइन मोड में बिना खुले सत्र के ड्राफ्ट सहेजा नहीं जा सकता। पहले कक्षा ऑनलाइन खोलें। आपके चयन सुरक्षित हैं।")
            : op.message,
        });
        return;
      }
      sess = op.data.session;
      rev = op.data.rosterRevision;
      baseVer = sess.version;
      setSessionInfo(sess);
      setRosterRev(rev);
    }

    const secLabel = sections.find((s) => s.sectionId === sectionId)?.label || "Class";
    const opId = activeDraftOpId || `mob-${sectionId.slice(0, 8)}-${activeDate}-${Date.now()}`;
    const rosterNames: Record<string, string> = {};
    for (const stu of roster) {
      if (marks[stu.id] && stu.students?.full_name) rosterNames[stu.id] = stu.students.full_name;
    }
    const draftObj: OfflineAttendanceDraft = {
      operationId: opId,
      actorProfileId: caps.profileId,
      schoolId: caps.schoolId,
      branchId: null,
      sectionId,
      sectionLabel: secLabel,
      sessionId: sess.id,
      sessionDate: activeDate,
      period: null,
      baseVersion: baseVer,
      rosterRevision: rev,
      entries: { ...marks },
      rosterNames: Object.keys(rosterNames).length > 0 ? rosterNames : activeDraftNames,
      state: "unsent",
      savedAtIso: new Date().toISOString(),
      expiresAtIso: new Date(Date.now() + 12 * 3600_000).toISOString(),
    };
    try {
      await draftQueue.upsert(draftObj);
    } catch {
      setAttNotice({ tone: "error", text: tr(locale, "Could not save draft to device storage. Keep this screen open and retry.", "डिवाइस स्टोरेज में ड्राफ्ट सहेजा नहीं जा सका।") });
      return;
    }
    const synced = await draftQueue.syncDraft(api, opId);
    await loadDrafts();
    if (synced?.state === "committed") {
      setActiveDraftOpId(null);
      setActiveDraftBaseVersion(null);
      setActiveDraftRosterRev(null);
      setActiveDraftNames({});
      setAttNotice({ tone: "success", text: tr(locale, `Draft attendance saved safely to server (v${synced.baseVersion}).`, `ड्राफ्ट उपस्थिति सर्वर पर सहेजी गई (v${synced.baseVersion})।`) });
      if (offlineMode) void refreshIdentity(activeRole);
      await loadSection(sectionId, activeDate, null);
    } else if (synced?.state === "conflict") {
      setAttNotice({ tone: "error", text: tr(locale, "Conflict detected — another edit or roster change occurred. Review differences below before saving.", "टकराव मिला — नीचे अंतर देखें।") });
    } else if (synced?.state === "cancelled") {
      setAttNotice({ tone: "error", text: synced.lastErrorMessage || tr(locale, "Assignment revoked or denied — draft cannot sync.", "असाइनमेंट समाप्त या अस्वीकृत।") });
    } else if (synced?.state === "validation_failed") {
      setAttNotice({ tone: "error", text: synced.lastErrorMessage || tr(locale, "Draft rejected by validation — review marks.", "ड्राफ्ट अमान्य है।") });
    } else if (synced?.state === "expired") {
      setAttNotice({ tone: "error", text: tr(locale, "Draft expired before syncing. Refresh the register online.", "ड्राफ्ट की समय-सीमा समाप्त।") });
    } else {
      setActiveDraftOpId(opId);
      setAttNotice({ tone: "success", text: tr(locale, "No connection — draft kept safely on device (UNSENT). Retry when online.", "कनेक्शन नहीं है — ड्राफ्ट डिवाइस पर सुरक्षित है।") });
    }
  };

  const retryDraft = async (d: OfflineAttendanceDraft) => {
    if (!draftQueue) return;
    setErr(null);
    setMsg(null);
    setQueueNotice(null);
    const synced = await draftQueue.syncDraft(api, d.operationId);
    await loadDrafts();
    if (synced?.state === "committed") {
      setActiveDraftOpId(null);
      setActiveDraftBaseVersion(null);
      setActiveDraftRosterRev(null);
      setActiveDraftNames({});
      setQueueNotice({ tone: "success", text: tr(locale, "Queued draft synced once safely.", "कतारबद्ध ड्राफ्ट सुरक्षित सिंक हुआ।") });
      if (offlineMode) void refreshIdentity(activeRole);
      if (d.sectionId === sectionId && d.sessionDate === activeDate) {
        await loadSection(sectionId, activeDate, null);
      }
    } else if (synced?.lastErrorMessage) {
      setQueueNotice({ tone: "error", text: synced.lastErrorMessage });
    }
  };

  const resumeDraft = (d: OfflineAttendanceDraft) => {
    const check = validateResumeDraft(d, { actorProfileId: caps?.profileId, schoolId: caps?.schoolId });
    if (!check.ok) {
      setQueueNotice({ tone: "error", text: check.message });
      return;
    }
    setErr(null);
    pendingResumeRef.current = d;
    setMarks({ ...d.entries });
    setActiveDraftOpId(d.operationId);
    setActiveDraftBaseVersion(d.baseVersion);
    setActiveDraftRosterRev(d.rosterRevision);
    setActiveDraftNames(d.rosterNames ?? {});
    setSessionInfo({ id: d.sessionId, state: "draft", version: d.baseVersion });
    setRosterRev(d.rosterRevision);
    setQueueNotice({ tone: "success", text: tr(locale, `Resumed draft for ${d.sectionLabel || d.sessionDate} (${Object.keys(d.entries).length} marks, v${d.baseVersion}). Review before saving.`, "ड्राफ्ट लोड हुआ। सहेजने से पहले जाँचें।") });
    if (d.sectionId === sectionId && d.sessionDate === activeDate) {
      pendingResumeRef.current = null;
      void loadSection(d.sectionId, d.sessionDate, d);
    } else {
      setActiveDate(d.sessionDate);
      setSectionId(d.sectionId);
    }
  };

  const discardDraft = async (operationId: string) => {
    if (!draftQueue) return;
    setQueueNotice(null);
    await draftQueue.remove(operationId);
    if (activeDraftOpId === operationId) {
      setActiveDraftOpId(null);
      setActiveDraftBaseVersion(null);
      setActiveDraftRosterRev(null);
      setActiveDraftNames({});
    }
    await loadDrafts();
  };

  const finaliseOnline = async () => {
    if (!sessionInfo || !rosterRev || !caps?.schoolId || !finaliseOpStore) return;
    setAttNotice(null);
    const entries = roster.filter((r) => marks[r.id]).map((r) => ({ enrolmentId: r.id, status: marks[r.id] }));
    if (entries.length < roster.length) {
      setAttNotice({ tone: "error", text: tr(locale, "Mark every pupil before finalising. Untouched rows are never auto-marked absent.", "अंतिम करने से पहले हर छात्र को चिह्नित करें।") });
      return;
    }
    const opId = await finaliseOpStore.getOrCreate({
      schoolId: caps.schoolId,
      sessionId: sessionInfo.id,
      expectedVersion: sessionInfo.version,
      rosterRevision: rosterRev,
      entries,
    });
    const r = await api.request<{ version?: number; replayed?: boolean }>("/api/v1/attendance/sessions", {
      method: "POST",
      body: {
        action: "finalise",
        sessionId: sessionInfo.id,
        expectedVersion: sessionInfo.version,
        expectedRosterRevision: rosterRev,
        operationId: opId,
        entries,
      },
    });
    if (!r.ok) {
      setAttNotice({ tone: "error", text: r.message });
      return;
    }
    await finaliseOpStore.clear(sessionInfo.id);
    setAttNotice({ tone: "success", text: tr(locale, `Attendance finalised online (v${r.data.version ?? sessionInfo.version + 1}). Server confirmed alert dispatch state.`, "उपस्थिति ऑनलाइन अंतिम की गई।") });
    if (offlineMode) void refreshIdentity(activeRole);
    await loadSection(sectionId, activeDate, null);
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      {err && <Banner tone="error" text={err} />}
      {msg && <Banner tone="success" text={msg} />}
      {offlineMode && (
        <Banner
          tone="warning"
          text={tr(locale, "Offline mode — showing saved local draft access only. Reconnect to refresh rosters or finalise attendance.", "ऑफ़लाइन मोड — केवल स्थानीय ड्राफ्ट उपलब्ध है। अंतिम करने के लिए इंटरनेट से जुड़ें।")}
        />
      )}
      {activeDraftOpId && Object.keys(marks).length > 0 && (() => {
        const c = summarizeAttendanceMarks(marks);
        return (
          <Card>
            <SectionTitle>{tr(locale, "Protected Local Draft Summary", "सुरक्षित स्थानीय ड्राफ्ट सारांश")}</SectionTitle>
            <Text testID="staff-draft-summary" style={uiStyles.body}>
              {`Present: ${c.present} · Absent: ${c.absent} · Late: ${c.late} · Leave: ${c.leave}`}
            </Text>
            {Object.entries(marks).map(([enrId, st]) => (
              <Text key={enrId} style={uiStyles.muted}>
                • {activeDraftNames[enrId] || `Pupil ${enrId.slice(0, 6)}`}: {st.toUpperCase()}
              </Text>
            ))}
          </Card>
        );
      })()}

      {(hasPerm("attendance.read") || hasPerm("attendance.mark")) && (
        <Card>
          <SectionTitle>{tr(locale, "Attendance Register (Versioned)", "उपस्थिति रजिस्टर")}</SectionTitle>
          <Text testID="staff-att-meta" style={uiStyles.muted}>
            {activeDate} · {sessionInfo ? `${sessionInfo.state.toUpperCase()} (v${sessionInfo.version})` : "Open online first"}
          </Text>
          {sections.length > 1 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {sections.map((s, idx) => (
                <PrimaryButton
                  key={s.sectionId}
                  testID={`staff-sec-chip-${idx}`}
                  tone={sectionId === s.sectionId ? "gold" : "ghost"}
                  title={s.label}
                  onPress={() => {
                    pendingResumeRef.current = null;
                    setActiveDate(getIstTodayIso());
                    setSectionId(s.sectionId);
                  }}
                />
              ))}
            </View>
          )}
          {roster.map((stu, idx) => (
            <View key={stu.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
              <Text style={uiStyles.body}>{stu.roll_no ?? "—"}. {stu.students?.full_name}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(["present", "absent", "late", "leave"] as AttendanceStatus[]).map((st) => (
                  <PrimaryButton
                    key={st}
                    testID={`staff-att-${idx}-${st}`}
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
              {attNotice && <Banner tone={attNotice.tone} text={attNotice.text} />}
              <PrimaryButton testID="staff-att-save-draft" title={tr(locale, "Save draft (offline-safe)", "ड्राफ्ट सहेजें")} onPress={() => void saveDraftOrQueue()} />
              <PrimaryButton testID="staff-att-finalise" tone="success" title={tr(locale, "Finalise online only", "ऑनलाइन अंतिम करें")} onPress={() => void finaliseOnline()} />
            </View>
          )}
        </Card>
      )}

      {savedDrafts.length > 0 && (
        <Card>
          <SectionTitle>{tr(locale, "Local Draft Queue", "स्थानीय ड्राफ्ट कतार")}</SectionTitle>
          {queueNotice && <Banner tone={queueNotice.tone} text={queueNotice.text} />}
          {savedDrafts.map((d, draftIdx) => {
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
                    <PrimaryButton testID={`staff-draft-resume-${draftIdx}`} tone="ghost" title={tr(locale, "Resume", "खोलें")} onPress={() => resumeDraft(d)} />
                  )}
                  {(d.state === "unsent" || d.state === "draft") && (
                    <PrimaryButton testID={`staff-draft-retry-${draftIdx}`} title={tr(locale, "Retry Sync", "पुनः सिंक करें")} onPress={() => void retryDraft(d)} />
                  )}
                  <PrimaryButton testID={`staff-draft-discard-${draftIdx}`} tone="danger" title={tr(locale, "Discard", "हटाएँ")} onPress={() => void discardDraft(d.operationId)} />
                </View>
              </View>
            );
          })}
        </Card>
      )}

      <HomeworkSection />

      {(hasPerm("library.circulate") || hasPerm("library.read")) && caps?.featureFlags.library_enabled && (
        <Card>
          <SectionTitle>{tr(locale, "Library Barcode Lookup", "पुस्तकालय बारकोड खोज")}</SectionTitle>
          <SkpTextInput
            testID="staff-lib-barcode"
            accessibilityLabel="Library barcode or accession number"
            value={manualBarcode}
            onChangeText={setManualBarcode}
            placeholder="000901"
          />
          <PrimaryButton testID="staff-lib-lookup" title={tr(locale, "Lookup copy", "पुस्तक खोजें")} onPress={() => void lookupBarcode()} />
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
