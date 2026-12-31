import React, { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { formatIstDate, SKP_COLORS, SKP_RADIUS, tr } from "@skp/design";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, SkpTextInput, uiStyles } from "../components/Ui";

interface TeachingOption {
  sectionId: string;
  sectionLabel: string;
  subjectId: string;
  subjectName: string;
  isSubstitute: boolean;
}

interface StaffAssignment {
  id: string;
  section_id: string;
  subject_id: string;
  title: string;
  instructions: string;
  state: string;
  due_at: string | null;
  sections?: { name?: string; classes?: { name?: string } } | null;
  subjects?: { name?: string } | null;
}

interface StaffSubmission {
  id: string;
  assignment_id: string;
  student_id: string;
  revision_no: number;
  text_body: string | null;
  file_name: string | null;
  status: string;
  score: number | null;
  feedback: string | null;
  feedback_released_at: string | null;
  submitted_at: string;
  students?: { full_name?: string; admission_no?: string } | null;
}

/**
 * Native Teacher Homework & Submission Review UI (`WorkTab`, v0.1.2).
 * Reuses `/api/v1/learning` (`create_assignment`, `set_assignment_state`, `review_submission`).
 * Strictly scoped to assigned classes/subjects on the server.
 */
export function HomeworkSection() {
  const { locale, hasPerm, api } = useStaff();
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<TeachingOption[]>([]);
  const [selectedOptIdx, setSelectedOptIdx] = useState(0);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [submissions, setSubmissions] = useState<StaffSubmission[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [newInstr, setNewInstr] = useState("");
  const [feedbackById, setFeedbackById] = useState<Record<string, string>>({});
  const [scoreById, setScoreById] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [subNoticeById, setSubNoticeById] = useState<Record<string, { tone: "success" | "error"; text: string }>>({});
  const [busy, setBusy] = useState(false);

  const canManage = hasPerm("learning.manage");

  const load = useCallback(async (clearSubNotices = false) => {
    if (!canManage) return;
    setLoading(true);
    setErr(null);
    if (clearSubNotices) setSubNoticeById({});
    const r = await api.request<{
      teachingOptions?: TeachingOption[];
      assignments?: StaffAssignment[];
      submissions?: StaffSubmission[];
    }>("/api/v1/learning?scope=teacher");
    if (!r.ok) {
      setErr(r.message);
    } else {
      const sortedOpts = [...(r.data.teachingOptions ?? [])].sort((a, b) =>
        `${a.sectionLabel} · ${a.subjectName}`.localeCompare(`${b.sectionLabel} · ${b.subjectName}`)
      );
      setOptions(sortedOpts);
      setAssignments(r.data.assignments ?? []);
      setSubmissions(r.data.submissions ?? []);
    }
    setLoading(false);
  }, [api, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canManage) return null;

  const createAssignment = async (state: "draft" | "published") => {
    const opt = options[selectedOptIdx];
    if (!opt) {
      setErr(tr(locale, "No assigned class/subject available.", "कोई निर्धारित कक्षा/विषय उपलब्ध नहीं है।"));
      return;
    }
    if (newTitle.trim().length < 2) {
      setErr(tr(locale, "Enter a homework title.", "गृहकार्य का शीर्षक लिखें।"));
      return;
    }
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const r = await api.request<{ assignment?: { id?: string; title?: string } }>("/api/v1/learning", {
        method: "POST",
        body: {
          action: "create_assignment",
          sectionId: opt.sectionId,
          subjectId: opt.subjectId,
          title: newTitle.trim(),
          instructions: newInstr.trim(),
          allowLate: true,
          state,
        },
      });
      if (!r.ok) setErr(r.message);
      else {
        setNewTitle("");
        setNewInstr("");
        setMsg(
          state === "published"
            ? tr(locale, "Homework published to the class.", "गृहकार्य कक्षा के लिए प्रकाशित हो गया।")
            : tr(locale, "Homework saved as draft.", "गृहकार्य ड्राफ्ट के रूप में सहेजा गया।")
        );
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const setAssignmentState = async (assignmentId: string, state: "published" | "closed") => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const r = await api.request("/api/v1/learning", {
        method: "POST",
        body: { action: "set_assignment_state", assignmentId, state },
      });
      if (!r.ok) setErr(r.message);
      else {
        setMsg(state === "published" ? tr(locale, "Homework published.", "गृहकार्य प्रकाशित।") : tr(locale, "Homework closed.", "गृहकार्य बंद।"));
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const reviewSub = async (sub: StaffSubmission, status: "returned" | "reviewed", releaseNow: boolean) => {
    const feedback = (feedbackById[sub.id] ?? sub.feedback ?? "").trim();
    if (!feedback) {
      setSubNoticeById((p) => ({
        ...p,
        [sub.id]: { tone: "error", text: tr(locale, "Write feedback before returning or reviewing.", "प्रतिक्रिया लिखें।") },
      }));
      return;
    }
    const rawScore = (scoreById[sub.id] ?? "").trim();
    const score = rawScore ? Number(rawScore) : null;
    if (score !== null && (!Number.isFinite(score) || score < 0)) {
      setSubNoticeById((p) => ({
        ...p,
        [sub.id]: { tone: "error", text: tr(locale, "Score must be a valid number.", "अंक सही संख्या होनी चाहिए।") },
      }));
      return;
    }
    setBusy(true);
    setErr(null);
    setMsg(null);
    setSubNoticeById((p) => {
      const next = { ...p };
      delete next[sub.id];
      return next;
    });
    try {
      const r = await api.request("/api/v1/learning", {
        method: "POST",
        body: {
          action: "review_submission",
          submissionId: sub.id,
          score,
          feedback,
          status,
          releaseNow,
        },
      });
      if (!r.ok) {
        setSubNoticeById((p) => ({ ...p, [sub.id]: { tone: "error", text: r.message } }));
      } else {
        setSubNoticeById((p) => ({
          ...p,
          [sub.id]: {
            tone: "success",
            text: releaseNow
              ? tr(locale, `Submission Rev ${sub.revision_no} ${status} & feedback released.`, `संस्करण ${sub.revision_no} की प्रतिक्रिया जारी की गई।`)
              : tr(locale, `Private review note saved (not released to family yet).`, "निजी टिप्पणी सहेजी गई (अभी परिवार को नहीं दिखेगी)।"),
          },
        }));
        await load(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const subsByAsg = new Map<string, StaffSubmission[]>();
  for (const s of submissions) {
    const arr = subsByAsg.get(s.assignment_id) ?? [];
    arr.push(s);
    subsByAsg.set(s.assignment_id, arr);
  }

  return (
    <Card>
      <View style={uiStyles.row}>
        <SectionTitle>{tr(locale, "Homework & Review", "गृहकार्य व समीक्षा")}</SectionTitle>
        <PrimaryButton testID="staff-hw-refresh" tone="ghost" title={tr(locale, "Refresh", "ताज़ा")} onPress={() => void load(true)} />
      </View>
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}
      {loading && <LoadingState label={tr(locale, "Loading homework...", "गृहकार्य लोड हो रहा है...")} />}

      {options.length > 0 && (
        <View style={{ gap: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#E8EEF5" }}>
          <Text style={[uiStyles.muted, { fontWeight: "700" }]}>{tr(locale, "Create Homework", "नया गृहकार्य बनाएँ")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {options.map((opt, idx) => (
              <PrimaryButton
                key={`${opt.sectionId}-${opt.subjectId}`}
                testID={`staff-hw-opt-${idx}`}
                tone={selectedOptIdx === idx ? "gold" : "ghost"}
                title={`${opt.sectionLabel} · ${opt.subjectName}`}
                onPress={() => setSelectedOptIdx(idx)}
              />
            ))}
          </View>
          <SkpTextInput
            testID="staff-hw-title"
            accessibilityLabel="Homework title"
            value={newTitle}
            onChangeText={setNewTitle}
            placeholder={tr(locale, "Homework title (e.g. Compass)", "शीर्षक...")}
          />
          <SkpTextInput
            testID="staff-hw-instructions"
            accessibilityLabel="Homework instructions"
            value={newInstr}
            onChangeText={setNewInstr}
            placeholder={tr(locale, "Instructions for students...", "निर्देश...")}
            multiline
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <PrimaryButton
              testID="staff-hw-publish"
              disabled={busy}
              title={tr(locale, "Publish Homework", "प्रकाशित करें")}
              onPress={() => void createAssignment("published")}
            />
            <PrimaryButton
              testID="staff-hw-save-draft"
              tone="ghost"
              disabled={busy}
              title={tr(locale, "Save Draft", "ड्राफ्ट सहेजें")}
              onPress={() => void createAssignment("draft")}
            />
          </View>
        </View>
      )}

      {assignments.length === 0 && !loading ? (
        <Text style={uiStyles.muted}>{tr(locale, "No homework assigned to your classes yet.", "अभी आपकी कक्षाओं के लिए कोई गृहकार्य नहीं है।")}</Text>
      ) : assignments.map((a, asgIdx) => {
        const subs = (subsByAsg.get(a.id) ?? []).sort((x, y) => y.revision_no - x.revision_no);
        return (
          <View key={a.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
            <View style={uiStyles.row}>
              <Text style={[uiStyles.body, { flex: 1, fontWeight: "700", flexShrink: 1 }]}>{a.title}</Text>
              <Badge label={a.state} state={a.state} />
            </View>
            <Text style={uiStyles.muted}>
              {a.sections?.classes?.name ? `${a.sections.classes.name} - ${a.sections.name ?? ""} · ` : ""}
              {a.subjects?.name ?? ""} · {subs.length} submission(s)
            </Text>
            {a.state === "draft" && (
              <PrimaryButton tone="gold" disabled={busy} title={tr(locale, "Publish now", "अभी प्रकाशित करें")} onPress={() => void setAssignmentState(a.id, "published")} />
            )}
            {subs.map((sub, subIdx) => (
              <View key={sub.id} style={{ backgroundColor: SKP_COLORS.bg, borderRadius: SKP_RADIUS.md, padding: 10, gap: 6 }}>
                <View style={uiStyles.row}>
                  <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>
                    {sub.students?.full_name || "Student"} ({sub.students?.admission_no || "—"}) · Rev {sub.revision_no}
                  </Text>
                  <Badge label={sub.status} state={sub.status} />
                </View>
                <Text style={uiStyles.muted}>{formatIstDate(sub.submitted_at)}{sub.file_name ? ` · File: ${sub.file_name}` : ""}</Text>
                {sub.text_body && <Text testID={`staff-hw-sub-${asgIdx}-${subIdx}-rev-${sub.revision_no}`} style={uiStyles.body}>{sub.text_body}</Text>}
                {sub.feedback_released_at ? (
                  <Text style={uiStyles.muted}>{tr(locale, "Released feedback:", "जारी प्रतिक्रिया:")} {sub.feedback}</Text>
                ) : sub.feedback ? (
                  <Text style={uiStyles.muted}>{tr(locale, "Private draft note (hidden from family):", "निजी नोट:")} {sub.feedback}</Text>
                ) : null}
                <SkpTextInput
                  testID={`staff-hw-feedback-${asgIdx}-${subIdx}-rev-${sub.revision_no}`}
                  accessibilityLabel={`Feedback for ${sub.students?.full_name || "student"} revision ${sub.revision_no}`}
                  value={feedbackById[sub.id] ?? ""}
                  onChangeText={(t) => setFeedbackById((p) => ({ ...p, [sub.id]: t }))}
                  placeholder={tr(locale, "Write feedback...", "प्रतिक्रिया लिखें...")}
                />
                <SkpTextInput
                  testID={`staff-hw-score-${asgIdx}-${subIdx}-rev-${sub.revision_no}`}
                  accessibilityLabel={`Optional score for ${sub.students?.full_name || "student"} revision ${sub.revision_no}`}
                  value={scoreById[sub.id] ?? ""}
                  onChangeText={(t) => setScoreById((p) => ({ ...p, [sub.id]: t }))}
                  keyboardType="numeric"
                  placeholder={tr(locale, "Optional score", "वैकल्पिक अंक")}
                />
                {subNoticeById[sub.id] && (
                  <Banner tone={subNoticeById[sub.id].tone} text={subNoticeById[sub.id].text} />
                )}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <PrimaryButton
                    testID={`staff-hw-return-${asgIdx}-${subIdx}-rev-${sub.revision_no}`}
                    tone="danger"
                    disabled={busy}
                    title={tr(locale, "Return & Release", "वापस भेजें")}
                    onPress={() => void reviewSub(sub, "returned", true)}
                  />
                  <PrimaryButton
                    testID={`staff-hw-review-release-${asgIdx}-${subIdx}-rev-${sub.revision_no}`}
                    tone="success"
                    disabled={busy}
                    title={tr(locale, "Review & Release", "स्वीकृत व जारी")}
                    onPress={() => void reviewSub(sub, "reviewed", true)}
                  />
                  {!sub.feedback_released_at && (
                    <PrimaryButton
                      testID={`staff-hw-private-note-${asgIdx}-${subIdx}-rev-${sub.revision_no}`}
                      tone="ghost"
                      disabled={busy}
                      title={tr(locale, "Save Private Note", "निजी नोट")}
                      onPress={() => void reviewSub(sub, "reviewed", false)}
                    />
                  )}
                </View>
              </View>
            ))}
          </View>
        );
      })}
    </Card>
  );
}
