import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatInrFromPaise, formatIstDate, tr } from "@skp/design";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, SkpTextInput, uiStyles } from "../components/Ui";
import { StaffHeader } from "./StaffHeader";

export { WorkTab } from "./WorkTab";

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

interface StaffTransportTrip {
  id: string;
  route_name?: string;
  vehicle_no?: string;
  trip_date: string;
  direction: string;
  status: string;
  roster_snapshot?: Array<{ studentId: string; name: string; stop: string }>;
  exception_note?: string | null;
}

interface StaffDeviceRow {
  id: string;
  app_kind: string;
  platform: string;
  device_label: string;
  push_opt_in: boolean;
  app_version: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

/** Native TOTP MFA Challenge / Verify inside SKP Staff (upgrades token to AAL2 in-app!). */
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
          testID="staff-mfa-open"
          tone={caps?.mfaLevel === "aal2" ? "ghost" : "gold"}
          title={caps?.mfaLevel === "aal2" ? tr(locale, "Verified (AAL2) — Manage", "सत्यापित (AAL2)") : tr(locale, "Verify MFA in app", "ऐप में MFA सत्यापित करें")}
          onPress={() => void openPanel()}
        />
      ) : (
        <View style={{ gap: 8 }}>
          {factors.filter((f) => f.status === "verified").length === 0 && !enrollSecret && (
            <PrimaryButton testID="staff-mfa-enroll" tone="gold" disabled={busy} title={tr(locale, "Set up Authenticator App", "ऑथेंटिकेटर सेट करें")} onPress={() => void startEnroll()} />
          )}
          {enrollSecret && (
            <Banner tone="info" text={`Setup key (keep private): ${enrollSecret}`} />
          )}
          {activeFactorId ? (
            <>
              <SkpTextInput
                testID="staff-mfa-code"
                accessibilityLabel="6-digit authenticator code"
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                placeholder="123456"
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <PrimaryButton testID="staff-mfa-submit" disabled={busy || code.length !== 6} title={tr(locale, "Verify 6-digit code", "कोड सत्यापित करें")} onPress={() => void submitVerify()} />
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
  const { locale, caps, hasPerm, api } = useStaff();
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string; isSubstitute?: boolean }>>([]);
  const [trips, setTrips] = useState<StaffTransportTrip[]>([]);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [tripMsg, setTripMsg] = useState<string | null>(null);
  const [tripErr, setTripErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const canTransport = Boolean(
    caps?.featureFlags.transport_enabled &&
      (hasPerm("transport.read_assigned") || hasPerm("transport.operate") || hasPerm("transport.read"))
  );

  const loadTrips = useCallback(async () => {
    if (!canTransport) { setTrips([]); return; }
    const trRes = await api.request<{ trips?: StaffTransportTrip[]; locationEnabled?: boolean }>("/api/v1/staff/transport");
    if (trRes.ok) {
      setTrips(trRes.data.trips ?? []);
      setLocationEnabled(Boolean(trRes.data.locationEnabled));
    }
  }, [api, canTransport]);

  useEffect(() => {
    const ctrl = new AbortController();
    void api.request<{ sections?: typeof sections }>("/api/v1/attendance/sessions", { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (r.ok) setSections(r.data.sections ?? []);
      setLoading(false);
    });
    void loadTrips();
    return () => ctrl.abort();
  }, [api, loadTrips]);

  const tripAct = async (body: Record<string, unknown>, okText: string) => {
    setTripMsg(null);
    setTripErr(null);
    const r = await api.request("/api/v1/staff/transport", { method: "POST", body });
    if (!r.ok) setTripErr(r.message);
    else {
      setTripMsg(okText);
      await loadTrips();
    }
  };

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
      {canTransport && (
        <Card>
          <SectionTitle>{tr(locale, "Assigned Transport Trips", "आवंटित परिवहन यात्राएँ")}</SectionTitle>
          <Banner
            tone="info"
            text={
              locationEnabled
                ? tr(locale, "GPS tracking is enabled by school policy.", "जीपीएस ट्रैकिंग स्कूल नीति के अनुसार सक्रिय है।")
                : tr(locale, "GPS location tracking is OFF. Only manual boarding/drop events are recorded.", "जीपीएस ट्रैकिंग बंद है। केवल मैन्युअल बोर्डिंग/ड्रॉप दर्ज होता है।")
            }
          />
          {tripMsg && <Banner tone="success" text={tripMsg} />}
          {tripErr && <Banner tone="error" text={tripErr} />}
          {trips.length === 0 ? (
            <Text style={uiStyles.muted}>{tr(locale, "No assigned transport trips.", "कोई आवंटित यात्रा नहीं है।")}</Text>
          ) : trips.map((t, tIdx) => (
            <View key={t.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 6 }}>
              <View style={uiStyles.row}>
                <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>
                  {t.route_name || "Route"} · {t.trip_date} ({t.direction})
                </Text>
                <Badge label={t.status} state={t.status === "closed" ? "active" : t.status === "breakdown" ? "revoked" : "pending"} />
              </View>
              {(t.roster_snapshot ?? []).slice(0, 12).map((rider, rIdx) => (
                <View key={rider.studentId} style={[uiStyles.row, { gap: 6 }]}>
                  <Text style={[uiStyles.muted, { flex: 1 }]}>{rider.name} · {rider.stop}</Text>
                  {t.status !== "closed" && (
                    <>
                      <PrimaryButton testID={`staff-trip-${tIdx}-board-${rIdx}`} tone="ghost" title={tr(locale, "Boarded", "चढ़े")} onPress={() => void tripAct({ action: "trip_event", tripId: t.id, studentId: rider.studentId, eventType: "boarded" }, tr(locale, "Boarding recorded.", "बोर्डिंग दर्ज हुई।"))} />
                      <PrimaryButton testID={`staff-trip-${tIdx}-drop-${rIdx}`} tone="ghost" title={tr(locale, "Dropped", "उतरे")} onPress={() => void tripAct({ action: "trip_event", tripId: t.id, studentId: rider.studentId, eventType: "dropped" }, tr(locale, "Drop recorded.", "ड्रॉप दर्ज हुआ।"))} />
                    </>
                  )}
                </View>
              ))}
              {t.status !== "closed" && (
                <PrimaryButton
                  testID={`staff-trip-close-${tIdx}`}
                  tone="gold"
                  title={tr(locale, "Close Trip", "यात्रा समाप्त करें")}
                  onPress={() => void tripAct({ action: "close_trip", tripId: t.id }, tr(locale, "Trip closed safely.", "यात्रा सुरक्षित रूप से समाप्त हुई।"))}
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
  const { locale, api } = useStaff();
  const [items, setItems] = useState<InboxMsgItem[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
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
  const { locale, toggleLocale, caps, activeRole, setActiveRole, hasPerm, signOut, api } = useStaff();
  const [slips, setSlips] = useState<PayslipRow[]>([]);
  const [slipState, setSlipState] = useState<"idle" | "disabled" | "denied" | "error" | "ok">("idle");
  const [devices, setDevices] = useState<StaffDeviceRow[]>([]);
  const [devMsg, setDevMsg] = useState<string | null>(null);
  const [devErr, setDevErr] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    const res = await api.request<{ devices?: StaffDeviceRow[] }>("/api/v1/me/devices");
    if (res.ok) setDevices(res.data.devices ?? []);
  }, [api]);

  useEffect(() => { void loadDevices(); }, [loadDevices]);

  const togglePushOptIn = async (d: StaffDeviceRow) => {
    setDevMsg(null);
    setDevErr(null);
    const r = await api.request("/api/v1/me/devices", {
      method: "PATCH",
      body: { deviceId: d.id, pushOptIn: !d.push_opt_in },
    });
    if (!r.ok) setDevErr(r.message);
    else {
      setDevMsg(tr(locale, "Preference saved. External push delivery remains OFF on this environment.", "प्राथमिकता सहेजी गई। पुश डिलीवरी अभी बंद है।"));
      void loadDevices();
    }
  };

  const removeDevice = async (deviceId: string) => {
    setDevMsg(null);
    setDevErr(null);
    const r = await api.request(`/api/v1/me/devices?deviceId=${encodeURIComponent(deviceId)}`, { method: "DELETE" });
    if (!r.ok) setDevErr(r.message);
    else {
      setDevMsg(tr(locale, "Push device registration removed. Use Sign out all devices to revoke active sessions.", "डिवाइस पंजीकरण हटाया गया। सक्रिय सत्र समाप्त करने के लिए सभी डिवाइस से साइन आउट करें।"));
      void loadDevices();
    }
  };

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
    <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <StaffHeader />
      <NativeMfaCard />
      <Card>
        <SectionTitle>{tr(locale, "My Account & Role Mode", "खाता और भूमिका")}</SectionTitle>
        <PrimaryButton testID="staff-more-locale" tone="ghost" title={locale === "en" ? "Switch to हिन्दी" : "Switch to English"} onPress={toggleLocale} />
        {(caps?.staffRoles ?? []).length > 1 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {(caps?.staffRoles ?? []).map((r) => (
              <PrimaryButton key={r} tone={activeRole === r ? "gold" : "ghost"} title={r} onPress={() => setActiveRole(r)} />
            ))}
          </View>
        )}
      </Card>
      <Card>
        <SectionTitle>{tr(locale, "Registered Devices & Push Preference", "पंजीकृत डिवाइस एवं पुश विकल्प")}</SectionTitle>
        <Text style={uiStyles.muted}>
          {tr(
            locale,
            "Push delivery is disabled. Removing a device clears push registration only — use Sign out all devices to revoke active sessions elsewhere.",
            "पुश बंद है। डिवाइस हटाने से केवल पंजीकरण हटता है; सभी सत्र बंद करने हेतु सभी डिवाइस से साइन आउट करें।"
          )}
        </Text>
        {devMsg && <Banner tone="success" text={devMsg} />}
        {devErr && <Banner tone="error" text={devErr} />}
        {devices.length === 0 ? (
          <Text style={uiStyles.muted}>{tr(locale, "No registered devices.", "कोई पंजीकृत डिवाइस नहीं है।")}</Text>
        ) : devices.map((d, dIdx) => (
          <View key={d.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
            <View style={uiStyles.row}>
              <Text style={[uiStyles.body, { flex: 1 }]}>{d.device_label} ({d.platform})</Text>
              <Badge label={d.revoked_at ? "removed" : d.push_opt_in ? "opt-in (off)" : "opt-out"} state={d.revoked_at ? "revoked" : "active"} />
            </View>
            <Text style={uiStyles.muted}>{tr(locale, "Last seen:", "अंतिम सक्रिय:")} {formatIstDate(d.last_seen_at)} · v{d.app_version}</Text>
            {!d.revoked_at && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <PrimaryButton testID={`staff-dev-toggle-${dIdx}`} tone="ghost" title={d.push_opt_in ? tr(locale, "Turn off opt-in", "पुश बंद रखें") : tr(locale, "Opt in (disabled)", "पुश चुनें (बंद)")} onPress={() => void togglePushOptIn(d)} />
                <PrimaryButton testID={`staff-dev-remove-${dIdx}`} tone="ghost" title={tr(locale, "Remove device", "डिवाइस हटाएँ")} onPress={() => void removeDevice(d.id)} />
              </View>
            )}
          </View>
        ))}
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
      <PrimaryButton testID="staff-sign-out" tone="danger" title={tr(locale, "Sign out & wipe local drafts", "सुरक्षित साइन आउट")} onPress={() => void signOut("local")} />
      <PrimaryButton testID="staff-sign-out-all" tone="ghost" title={tr(locale, "Sign out all devices", "सभी डिवाइस से साइन आउट")} onPress={() => void signOut("global")} />
    </ScrollView>
  );
}
