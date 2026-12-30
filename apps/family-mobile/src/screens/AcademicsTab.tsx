import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatIstDate, SKP_COLORS, SKP_RADIUS, tr } from "@skp/design";
import { buildHomeworkScopeKey, type HomeworkQueueEntry } from "@skp/mobile-core";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, uiStyles, useFontScaleKey } from "../components/Ui";
import { SubjectHeader } from "./SubjectHeader";

interface FamilyAssignment {
  id: string;
  title: string;
  instructions?: string;
  due_at: string | null;
  state: string;
  max_score?: number | null;
  allow_late?: boolean;
  subjects?: { name?: string } | null;
}

interface FamilySubmission {
  id: string;
  assignment_id: string;
  revision_no: number;
  text_body: string | null;
  file_name: string | null;
  status: string;
  is_late: boolean;
  score: number | null;
  feedback: string | null;
  feedback_released_at: string | null;
  submitted_at: string;
}

interface OverviewPayload {
  student?: { fullName?: string; studentId?: string };
  attendance?: { ratePercent?: number | null; numerator?: number; denominator?: number } | null;
  reports?: Array<{
    id: string;
    revision: number;
    state: string;
    snapshot?: { examinationName?: string; percentage?: number; grade?: string } | null;
  }>;
}

interface LearningPayload {
  studentId?: string;
  assignments?: FamilyAssignment[];
  submissions?: FamilySubmission[];
}

export function AcademicsTab() {
  const insets = useSafeAreaInsets();
  const fsKey = useFontScaleKey();
  const { locale, caps, activeMode, selectedStudentId, api, homeworkQueue, subjectGen } = useFamily();
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [learning, setLearning] = useState<LearningPayload | null>(null);
  const [queueMap, setQueueMap] = useState<Record<string, HomeworkQueueEntry>>({});
  const [hwTextById, setHwTextById] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [hwMsg, setHwMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hwBusyId, setHwBusyId] = useState<string | null>(null);
  const genRef = useRef(0);

  const effectiveStudentId = learning?.studentId || overview?.student?.studentId || selectedStudentId || "";

  const loadQueue = useCallback(async () => {
    if (!homeworkQueue) {
      setQueueMap({});
      return;
    }
    await homeworkQueue.recoverInFlight();
    const rows = await homeworkQueue.list();
    const map: Record<string, HomeworkQueueEntry> = {};
    const draftSeed: Record<string, string> = {};
    for (const r of rows) {
      map[r.assignmentId] = r;
      if (r.draftText) draftSeed[r.assignmentId] = r.draftText;
    }
    setQueueMap(map);
    setHwTextById((prev) => ({ ...draftSeed, ...prev }));
  }, [homeworkQueue]);

  const load = useCallback(async () => {
    const reqGen = ++genRef.current;
    setOverview(null);
    setLearning(null);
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

    const [ovRes, lrRes] = await Promise.all([
      api.request<OverviewPayload>(ovPath, { signal: ctrl.signal }),
      api.request<LearningPayload>(`/api/v1/learning${qs}`, { signal: ctrl.signal }),
    ]);
    if (ctrl.signal.aborted || reqGen !== genRef.current) return;

    if (!ovRes.ok) setErr(ovRes.message);
    else setOverview(ovRes.data);

    if (!lrRes.ok) setErr((p) => p || lrRes.message);
    else setLearning(lrRes.data);

    await loadQueue();
    setLoading(false);
  }, [activeMode, api, loadQueue, selectedStudentId, subjectGen]);

  useEffect(() => {
    setHwMsg(null);
    setHwTextById({});
    void load();
    return () => {
      genRef.current += 1;
    };
  }, [load]);

  const handleDraftChange = (assignmentId: string, nextText: string) => {
    setHwTextById((p) => ({ ...p, [assignmentId]: nextText }));
    if (activeMode === "student" && homeworkQueue && caps?.schoolId && effectiveStudentId) {
      void homeworkQueue.saveDraft({
        schoolId: caps.schoolId,
        studentId: effectiveStudentId,
        assignmentId,
        text: nextText,
      });
    }
  };

  const submitHomework = async (assignmentId: string, retryText?: string) => {
    if (activeMode !== "student" || !homeworkQueue || !caps?.schoolId || !effectiveStudentId) return;
    const text = (retryText !== undefined ? retryText : hwTextById[assignmentId] || "").trim();
    if (!text) {
      setErr(tr(locale, "Write your answer before submitting.", "जमा करने से पहले अपना उत्तर लिखें।"));
      return;
    }
    setHwBusyId(assignmentId);
    setErr(null);
    setHwMsg(null);
    try {
      const entry = await homeworkQueue.submit(api, {
        schoolId: caps.schoolId,
        studentId: effectiveStudentId,
        assignmentId,
        text,
      });
      await loadQueue();
      if (entry.state === "confirmed" || (entry.state === "draft" && entry.lastConfirmedRevisionNo)) {
        const revLabel = entry.lastConfirmedRevisionNo ?? 1;
        setHwMsg(
          entry.replayed
            ? tr(locale, `Submission confirmed safely (Revision ${revLabel}, no duplicate created).`, `जमा पुष्टि हुई (संस्करण ${revLabel}, कोई डुप्लीकेट नहीं)।`)
            : tr(locale, `Homework submitted (Revision ${revLabel}).`, `गृहकार्य जमा हो गया (संस्करण ${revLabel})।`)
        );
        if (entry.state === "confirmed") {
          setHwTextById((p) => ({ ...p, [assignmentId]: "" }));
        }
        await load();
      } else if (entry.state === "unsent") {
        setErr(entry.lastErrorMessage || tr(locale, "Connection interrupted. Your draft is saved — tap Retry to confirm receipt.", "कनेक्शन टूट गया। ड्राफ्ट सुरक्षित है — पुनः प्रयास करें।"));
      } else if (entry.state === "conflict") {
        setErr(entry.lastErrorMessage || tr(locale, "Conflict with an earlier submission key. Edit or submit again as a new revision.", "पिछले जमा से टकराव मिला। नए संस्करण के रूप में जमा करें।"));
      } else {
        setErr(entry.lastErrorMessage || tr(locale, "Homework could not be submitted.", "गृहकार्य जमा नहीं हो सका।"));
      }
    } finally {
      setHwBusyId(null);
    }
  };

  const assignments = learning?.assignments ?? [];
  const subsByAsg = new Map<string, FamilySubmission[]>();
  for (const s of learning?.submissions ?? []) {
    const arr = subsByAsg.get(s.assignment_id) ?? [];
    arr.push(s);
    subsByAsg.set(s.assignment_id, arr);
  }

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <SubjectHeader />
      {activeMode === "guardian" && !selectedStudentId && (
        <Banner tone="warning" text={tr(locale, "Choose a child first to view attendance, homework and published reports.", "उपस्थिति और रिपोर्ट देखने के लिए पहले बच्चा चुनें।")} />
      )}
      {loading && <LoadingState label={tr(locale, "Loading academics...", "पढ़ाई का विवरण लोड हो रहा है...")} />}
      {err && <Banner tone="error" text={err} />}
      {hwMsg && <Banner tone="success" text={hwMsg} />}
      {overview && (
        <Card>
          <SectionTitle>{tr(locale, "Attendance Summary", "उपस्थिति सारांश")}</SectionTitle>
          <Text testID="family-attendance-summary" style={uiStyles.body}>
            {overview.attendance?.ratePercent != null
              ? `${Number(overview.attendance.ratePercent).toFixed(2)}% (${overview.attendance.numerator}/${overview.attendance.denominator})`
              : tr(locale, "Unavailable — no finalised sessions recorded yet.", "उपलब्ध नहीं — अभी कोई अंतिम उपस्थिति दर्ज नहीं हुई है।")}
          </Text>
        </Card>
      )}
      {learning && (
        <Card>
          <View style={uiStyles.row}>
            <SectionTitle>{tr(locale, "Assignments & Feedback", "गृहकार्य और प्रतिक्रिया")}</SectionTitle>
            <PrimaryButton testID="family-academics-refresh" tone="ghost" title={tr(locale, "Refresh", "ताज़ा")} onPress={() => void load()} />
          </View>
          {activeMode === "guardian" && (
            <Text style={uiStyles.muted}>{tr(locale, "Read-only guardian view. Only students submit work.", "अभिभावक के लिए केवल देखने हेतु।")}</Text>
          )}
          {assignments.length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No published assignments yet.", "कोई प्रकाशित गृहकार्य नहीं है।")}</Text>
          ) : assignments.map((a, asgIdx) => {
            const subs = (subsByAsg.get(a.id) ?? []).sort((x, y) => y.revision_no - x.revision_no);
            const qEntry = queueMap[a.id];
            const scopeCheck = caps?.schoolId && effectiveStudentId ? buildHomeworkScopeKey(caps.schoolId, effectiveStudentId, a.id) : null;
            const activeQ = qEntry && (!scopeCheck || qEntry.scopeKey === scopeCheck) ? qEntry : null;

            return (
              <View key={a.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
                <View style={uiStyles.row}>
                  <Text style={[uiStyles.body, { flex: 1, fontWeight: "700", flexShrink: 1 }]}>{a.title}</Text>
                  <Badge label={a.state || "published"} state={a.state || "active"} />
                </View>
                <Text style={uiStyles.muted}>
                  {a.subjects?.name ? `${a.subjects.name} · ` : ""}
                  {tr(locale, "Due:", "अंतिम तिथि:")} {formatIstDate(a.due_at)}
                </Text>
                {Boolean(a.instructions) && <Text style={uiStyles.muted}>{a.instructions}</Text>}

                {subs.map((sub) => (
                  <View key={sub.id} style={{ backgroundColor: SKP_COLORS.bg, borderRadius: SKP_RADIUS.md, padding: 8, gap: 4 }}>
                    <View style={uiStyles.row}>
                      <Text testID={`hw-receipt-${asgIdx}-rev-${sub.revision_no}`} style={[uiStyles.muted, { fontWeight: "700", color: SKP_COLORS.navy }]}>
                        Rev {sub.revision_no} · {sub.status.toUpperCase()}
                      </Text>
                      <Text style={uiStyles.muted}>{formatIstDate(sub.submitted_at)}</Text>
                    </View>
                    {sub.text_body && <Text style={uiStyles.body}>{sub.text_body}</Text>}
                    {sub.file_name && <Text style={uiStyles.muted}>Attachment: {sub.file_name}</Text>}
                    {sub.feedback_released_at && (sub.feedback || sub.score != null) ? (
                      <Banner
                        tone={sub.status === "returned" ? "warning" : "success"}
                        text={`${sub.score != null ? `Score: ${sub.score} · ` : ""}${sub.feedback || "Reviewed"}`}
                      />
                    ) : (
                      <Text style={uiStyles.muted}>{tr(locale, "Feedback pending teacher release.", "शिक्षक की प्रतिक्रिया अभी लंबित है।")}</Text>
                    )}
                  </View>
                ))}

                {activeQ && activeQ.state === "unsent" && (
                  <Banner
                    tone="warning"
                    text={tr(locale, "Saved on device (UNSENT). Retry to confirm server receipt without creating duplicates.", "डिवाइस पर सुरक्षित है। पुष्टि के लिए पुनः प्रयास करें।")}
                  />
                )}
                {activeQ && activeQ.state === "conflict" && (
                  <Banner tone="error" text={activeQ.lastErrorMessage || "Conflict detected. Submit as a new revision."} />
                )}

                {activeMode === "student" && a.state === "published" && (
                  <View style={{ gap: 6 }}>
                    <TextInput
                      testID={`hw-input-${asgIdx}`}
                      accessibilityLabel={`Homework answer for ${a.title}`}
                      value={hwTextById[a.id] ?? ""}
                      onChangeText={(t) => handleDraftChange(a.id, t)}
                      placeholder={subs.length > 0 ? tr(locale, "Write revised answer...", "संशोधित उत्तर लिखें...") : tr(locale, "Type your answer...", "अपना उत्तर लिखें...")}
                      multiline
                      style={{ minHeight: 48, borderWidth: 1, borderColor: SKP_COLORS.border, borderRadius: SKP_RADIUS.md, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#FFFFFF", color: SKP_COLORS.ink }}
                    />
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      <PrimaryButton
                        testID={`hw-submit-${asgIdx}`}
                        title={
                          hwBusyId === a.id
                            ? tr(locale, "Submitting...", "जमा हो रहा है...")
                            : subs.length > 0
                              ? tr(locale, "Submit Revision", "नया संस्करण जमा करें")
                              : tr(locale, "Submit Homework", "गृहकार्य जमा करें")
                        }
                        disabled={hwBusyId === a.id}
                        onPress={() => void submitHomework(a.id)}
                      />
                      {activeQ?.state === "unsent" && activeQ.inFlightText && (
                        <PrimaryButton
                          testID={`hw-retry-${asgIdx}`}
                          tone="gold"
                          title={tr(locale, "Retry Pending", "पुनः भेजें")}
                          disabled={hwBusyId === a.id}
                          onPress={() => void submitHomework(a.id, activeQ.inFlightText ?? undefined)}
                        />
                      )}
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </Card>
      )}
      {overview && (
        <Card>
          <SectionTitle>{tr(locale, "Published Report Cards", "प्रकाशित रिपोर्ट कार्ड")}</SectionTitle>
          {(overview.reports ?? []).length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No released reports yet.", "कोई रिपोर्ट प्रकाशित नहीं हुई है।")}</Text>
          ) : (overview.reports ?? []).map((rep) => (
            <View key={rep.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
              <View style={uiStyles.row}>
                <Text style={[uiStyles.body, { flex: 1 }]}>{rep.snapshot?.examinationName || "Report"} (Rev {rep.revision})</Text>
                <Badge label={rep.state} state={rep.state} />
              </View>
              <Text style={uiStyles.muted}>{rep.snapshot?.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "Unavailable"}{rep.snapshot?.grade ? ` · Grade ${rep.snapshot.grade}` : ""}</Text>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
