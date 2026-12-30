import React, { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { formatIstDate, tr } from "@skp/design";
import type { SkpApiClient } from "@skp/mobile-core";
import { Badge, Banner, Card, PrimaryButton, SectionTitle, SkpTextInput, uiStyles } from "../components/Ui";

interface LeaveRow { id: string; starts_on: string; ends_on: string; reason: string; status: string }
interface ConsentRow { id: string; title: string; activity_details: string; deadline_at: string | null; status: string }
interface ConsentResp { form_id: string; decision: string }
interface PtmSlot { id: string; slot_date: string; starts_at: string; ends_at: string; room_label?: string | null; status: string; booked_by_profile_id?: string | null }

export function FamilyRequestsSection({
  locale,
  studentId,
  api,
  subjectGen,
}: {
  locale: "en" | "hi";
  studentId: string;
  api: SkpApiClient;
  subjectGen: number;
}) {
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [consents, setConsents] = useState<ConsentRow[]>([]);
  const [responses, setResponses] = useState<ConsentResp[]>([]);
  const [ptmSlots, setPtmSlots] = useState<PtmSlot[]>([]);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api.request<{
      leaves?: LeaveRow[];
      consents?: ConsentRow[];
      consentResponses?: ConsentResp[];
      ptmSlots?: PtmSlot[];
    }>(`/api/v1/family?studentId=${encodeURIComponent(studentId)}`);
    if (r.ok) {
      setLeaves(r.data.leaves ?? []);
      setConsents(r.data.consents ?? []);
      setResponses(r.data.consentResponses ?? []);
      setPtmSlots(r.data.ptmSlots ?? []);
    }
  }, [api, studentId]);

  useEffect(() => {
    void load();
  }, [load, subjectGen]);

  const act = async (body: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const r = await api.request("/api/v1/family", { method: "POST", body });
      if (!r.ok) setErr(r.message);
      else {
        setMsg(okText);
        setStartsOn("");
        setEndsOn("");
        setReason("");
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {msg && <Banner tone="success" text={msg} />}
      {err && <Banner tone="error" text={err} />}

      <Card>
        <SectionTitle>{tr(locale, "Student Leave Requests", "अवकाश अनुरोध")}</SectionTitle>
        <SkpTextInput
          testID="leave-start"
          accessibilityLabel="Leave start date YYYY-MM-DD"
          value={startsOn}
          onChangeText={setStartsOn}
          placeholder="YYYY-MM-DD (Start)"
        />
        <SkpTextInput
          testID="leave-end"
          accessibilityLabel="Leave end date YYYY-MM-DD"
          value={endsOn}
          onChangeText={setEndsOn}
          placeholder="YYYY-MM-DD (End)"
        />
        <SkpTextInput
          testID="leave-reason"
          accessibilityLabel="Leave reason"
          value={reason}
          onChangeText={setReason}
          placeholder={tr(locale, "Reason for leave...", "अवकाश का कारण...")}
        />
        <PrimaryButton
          testID="leave-submit"
          disabled={busy || !startsOn.trim() || !endsOn.trim() || reason.trim().length < 3}
          title={tr(locale, "Submit Leave Request", "अवकाश भेजें")}
          onPress={() => void act({ action: "submit_leave", studentId, startsOn: startsOn.trim(), endsOn: endsOn.trim(), reason: reason.trim() }, tr(locale, "Leave request submitted.", "अवकाश अनुरोध भेजा गया।"))}
        />
        {leaves.map((lv) => (
          <View key={lv.id} style={[uiStyles.row, { paddingTop: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }]}>
            <View style={{ flex: 1 }}>
              <Text style={uiStyles.body}>{lv.starts_on} → {lv.ends_on}</Text>
              <Text style={uiStyles.muted}>{lv.reason}</Text>
            </View>
            <Badge label={lv.status} state={lv.status} />
            {lv.status === "pending" && (
              <PrimaryButton tone="ghost" title={tr(locale, "Withdraw", "वापस लें")} onPress={() => void act({ action: "withdraw_leave", leaveId: lv.id }, tr(locale, "Leave withdrawn.", "अवकाश वापस लिया गया।"))} />
            )}
          </View>
        ))}
      </Card>

      <Card>
        <SectionTitle>{tr(locale, "Consent Forms", "सहमति प्रपत्र")}</SectionTitle>
        {consents.length === 0 ? (
          <Text style={uiStyles.muted}>{tr(locale, "No active consent forms.", "कोई सहमति प्रपत्र नहीं है।")}</Text>
        ) : consents.map((c) => {
          const resp = responses.find((x) => x.form_id === c.id);
          const expired = Boolean(c.deadline_at && new Date(c.deadline_at).getTime() < Date.now());
          return (
            <View key={c.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
              <View style={uiStyles.row}>
                <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>{c.title}</Text>
                <Badge label={resp ? resp.decision : expired ? "expired" : "open"} state={resp ? "active" : expired ? "revoked" : "pending"} />
              </View>
              <Text style={uiStyles.muted}>{c.activity_details}{c.deadline_at ? ` · Due ${formatIstDate(c.deadline_at)}` : ""}</Text>
              {!resp && !expired && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <PrimaryButton title={tr(locale, "Approve", "स्वीकृत करें")} disabled={busy} onPress={() => void act({ action: "respond_consent", formId: c.id, studentId, decision: "approved" }, tr(locale, "Consent approved.", "सहमति दर्ज हुई।"))} />
                  <PrimaryButton tone="ghost" title={tr(locale, "Decline", "अस्वीकृत")} disabled={busy} onPress={() => void act({ action: "respond_consent", formId: c.id, studentId, decision: "declined" }, tr(locale, "Consent declined.", "अस्वीकृति दर्ज हुई।"))} />
                </View>
              )}
            </View>
          );
        })}
      </Card>

      <Card>
        <SectionTitle>{tr(locale, "PTM Appointments", "अभिभावक-शिक्षक बैठक (PTM)")}</SectionTitle>
        {ptmSlots.length === 0 ? (
          <Text style={uiStyles.muted}>{tr(locale, "No open PTM slots published.", "कोई PTM स्लॉट उपलब्ध नहीं है।")}</Text>
        ) : ptmSlots.map((s) => (
          <View key={s.id} style={[uiStyles.row, { paddingTop: 6, borderTopWidth: 1, borderTopColor: "#E8EEF5" }]}>
            <View style={{ flex: 1 }}>
              <Text style={uiStyles.body}>{s.slot_date} · {s.starts_at.slice(0, 5)}–{s.ends_at.slice(0, 5)}</Text>
              <Text style={uiStyles.muted}>{s.room_label || "School Campus"}</Text>
            </View>
            {s.status === "open" ? (
              <PrimaryButton disabled={busy} title={tr(locale, "Book", "बुक करें")} onPress={() => void act({ action: "book_ptm_slot", slotId: s.id, studentId }, tr(locale, "PTM slot booked.", "PTM स्लॉट बुक हुआ।"))} />
            ) : (
              <Badge label={s.status} state={s.status} />
            )}
          </View>
        ))}
      </Card>
    </>
  );
}
