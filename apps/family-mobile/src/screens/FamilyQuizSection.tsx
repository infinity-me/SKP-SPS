import React, { useState } from "react";
import { Text, View } from "react-native";
import { formatIstDate, SKP_COLORS, SKP_RADIUS, tr } from "@skp/design";
import type { SkpApiClient } from "@skp/mobile-core";
import { Badge, Banner, Card, PrimaryButton, SectionTitle, SkpTextInput, uiStyles } from "../components/Ui";

export interface FamilyQuizQuestion {
  id: string;
  questionType: "mcq" | "true_false" | "short";
  prompt: string;
  options: string[];
  maxMarks: number;
  correctAnswer?: string;
  explanation?: string;
}

export interface FamilyQuiz {
  id: string;
  title: string;
  instructions?: string;
  attempt_limit: number;
  available_until?: string | null;
  release_answers_at?: string | null;
  answersReleased?: boolean;
  questions?: FamilyQuizQuestion[];
}

export interface FamilyQuizAttempt {
  id: string;
  quiz_id: string;
  attempt_no: number;
  score: number | null;
  max_score: number | null;
  needs_teacher_review: boolean;
  status: string;
  submitted_at: string;
}

export function FamilyQuizSection({
  locale,
  activeMode,
  studentId,
  api,
  quizzes,
  attempts,
  onSubmitted,
}: {
  locale: "en" | "hi";
  activeMode: "student" | "guardian" | null;
  studentId: string;
  api: SkpApiClient;
  quizzes: FamilyQuiz[];
  attempts: FamilyQuizAttempt[];
  onSubmitted: () => Promise<void>;
}) {
  const [answersByQuiz, setAnswersByQuiz] = useState<Record<string, Record<string, string>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submitQuiz = async (quiz: FamilyQuiz) => {
    const answers = answersByQuiz[quiz.id] ?? {};
    setBusyId(quiz.id);
    setMsg(null);
    setErr(null);
    try {
      const r = await api.request<{ attempt?: { attempt_no?: number; score?: number; max_score?: number } }>("/api/v1/learning", {
        method: "POST",
        body: { action: "submit_quiz_attempt", quizId: quiz.id, studentId, answers },
      });
      if (!r.ok) setErr(r.message);
      else {
        setMsg(
          tr(
            locale,
            `Quiz submitted (Attempt ${r.data.attempt?.attempt_no ?? 1}${r.data.attempt?.max_score != null ? ` · Auto score ${r.data.attempt?.score ?? 0}/${r.data.attempt.max_score}` : ""}).`,
            `क्विज़ जमा हो गया (प्रयास ${r.data.attempt?.attempt_no ?? 1})।`
          )
        );
        setAnswersByQuiz((p) => ({ ...p, [quiz.id]: {} }));
        await onSubmitted();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <SectionTitle>{tr(locale, "Practice Quizzes", "अभ्यास क्विज़")}</SectionTitle>
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}
      {quizzes.length === 0 ? (
        <Text style={uiStyles.muted}>{tr(locale, "No published quizzes yet.", "अभी कोई क्विज़ प्रकाशित नहीं है।")}</Text>
      ) : quizzes.map((qz, qi) => {
        const myAttempts = attempts.filter((a) => a.quiz_id === qz.id).sort((a, b) => b.attempt_no - a.attempt_no);
        const remaining = Math.max(0, (qz.attempt_limit ?? 1) - myAttempts.length);
        const curAnswers = answersByQuiz[qz.id] ?? {};
        return (
          <View key={qz.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
            <View style={uiStyles.row}>
              <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>{qz.title}</Text>
              <Badge label={`${myAttempts.length}/${qz.attempt_limit}`} state={remaining > 0 ? "active" : "closed"} />
            </View>
            {Boolean(qz.instructions) && <Text style={uiStyles.muted}>{qz.instructions}</Text>}
            <Text style={uiStyles.muted}>
              {qz.answersReleased
                ? tr(locale, "Solutions released by teacher.", "शिक्षक द्वारा उत्तर जारी किए गए।")
                : tr(locale, "Solutions stay hidden until teacher release date.", "उत्तर शिक्षक की निर्धारित तिथि तक छिपे रहते हैं।")}
            </Text>

            {(qz.questions ?? []).map((q, qIdx) => (
              <View key={q.id} style={{ backgroundColor: SKP_COLORS.bg, borderRadius: SKP_RADIUS.md, padding: 8, gap: 6 }}>
                <Text style={[uiStyles.body, { fontWeight: "600" }]}>{qIdx + 1}. {q.prompt} ({q.maxMarks})</Text>
                {activeMode === "student" && remaining > 0 && (
                  q.questionType === "mcq" || q.questionType === "true_false" ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {(q.questionType === "true_false" ? ["true", "false"] : (q.options ?? [])).map((opt) => (
                        <PrimaryButton
                          key={opt}
                          testID={`quiz-${qi}-q-${qIdx}-opt-${opt}`}
                          tone={curAnswers[q.id] === opt ? "gold" : "ghost"}
                          title={opt}
                          onPress={() => setAnswersByQuiz((p) => ({ ...p, [qz.id]: { ...curAnswers, [q.id]: opt } }))}
                        />
                      ))}
                    </View>
                  ) : (
                    <SkpTextInput
                      testID={`quiz-${qi}-q-${qIdx}-short`}
                      accessibilityLabel={`Answer for question ${qIdx + 1}`}
                      value={curAnswers[q.id] ?? ""}
                      onChangeText={(t) => setAnswersByQuiz((p) => ({ ...p, [qz.id]: { ...curAnswers, [q.id]: t } }))}
                      placeholder={tr(locale, "Type short answer...", "संक्षिप्त उत्तर लिखें...")}
                    />
                  )
                )}
                {qz.answersReleased && q.correctAnswer && (
                  <Text style={[uiStyles.muted, { color: SKP_COLORS.successText }]}>
                    {tr(locale, "Answer:", "उत्तर:")} {q.correctAnswer}{q.explanation ? ` — ${q.explanation}` : ""}
                  </Text>
                )}
              </View>
            ))}

            {myAttempts.map((a) => (
              <Text key={a.id} style={uiStyles.muted}>
                {tr(locale, "Attempt", "प्रयास")} {a.attempt_no}: {a.score ?? 0}/{a.max_score ?? 0} · {a.status} · {formatIstDate(a.submitted_at)}
              </Text>
            ))}

            {activeMode === "student" && remaining > 0 && (
              <PrimaryButton
                testID={`quiz-submit-${qi}`}
                disabled={busyId === qz.id}
                title={busyId === qz.id ? tr(locale, "Submitting...", "जमा हो रहा है...") : tr(locale, "Submit Quiz Attempt", "क्विज़ जमा करें")}
                onPress={() => void submitQuiz(qz)}
              />
            )}
            {activeMode === "student" && remaining === 0 && (
              <Text style={uiStyles.muted}>{tr(locale, "Attempt limit reached.", "सभी अनुमत प्रयास पूरे हो चुके हैं।")}</Text>
            )}
            {activeMode === "guardian" && (
              <Text style={uiStyles.muted}>{tr(locale, "Only students can submit practice quizzes.", "अभ्यास क्विज़ केवल छात्र अपने खाते से जमा कर सकते हैं।")}</Text>
            )}
          </View>
        );
      })}
    </Card>
  );
}
