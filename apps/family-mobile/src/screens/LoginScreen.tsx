import React, { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SCHOOL_IDENTITY_DEFAULT, SKP_COLORS, SKP_SPACING, tr } from "@skp/design";
import { APP_CONFIG } from "../config";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, PrimaryButton, SkpTextInput, uiStyles } from "../components/Ui";

export function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, signInStudent, signInGuardian, authError } = useFamily();
  // Present Student and Parent/Guardian entry choices BEFORE credential entry!
  const [entry, setEntry] = useState<"student" | "guardian" | null>(null);
  const [regNo, setRegNo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [helpQ, setHelpQ] = useState("");
  const [helpAnswer, setHelpAnswer] = useState<string | null>(null);

  const selectEntry = (next: "student" | "guardian" | null) => {
    setEntry(next);
    setRegNo("");
    setEmail("");
    setPassword("");
    setErr(null);
  };

  const handleLogin = async () => {
    setErr(null);
    if (!entry) return;
    if (entry === "student") {
      const clean = regNo.trim();
      if (!clean || !password) {
        setErr(tr(locale, "Enter your Registration Number and password.", "अपनी पंजीकरण संख्या और पासवर्ड दर्ज करें।"));
        return;
      }
      if (clean.includes("@")) {
        setErr(tr(locale, "Email is not accepted for students. Enter your Registration Number.", "छात्रों के लिए ईमेल मान्य नहीं है। अपनी पंजीकरण संख्या दर्ज करें।"));
        return;
      }
      setBusy(true);
      try {
        const res = await signInStudent(clean, password);
        if (!res.ok) setErr(res.message || tr(locale, "Invalid Registration Number or password.", "गलत पंजीकरण संख्या या पासवर्ड।"));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!email.trim().includes("@") || !password) {
      setErr(tr(locale, "Enter your verified guardian email and password.", "अपना सत्यापित अभिभावक ईमेल और पासवर्ड दर्ज करें।"));
      return;
    }
    setBusy(true);
    try {
      const res = await signInGuardian(email, password);
      if (!res.ok) setErr(res.message || tr(locale, "Sign in failed.", "साइन इन विफल रहा।"));
    } finally {
      setBusy(false);
    }
  };

  const askPublicBot = async () => {
    if (!helpQ.trim()) return;
    setHelpAnswer(null);
    try {
      const res = await fetch(`${APP_CONFIG.apiBaseUrl}/api/v1/bot/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: helpQ.trim(), locale }),
      });
      const json = (await res.json().catch(() => null)) as { reply?: string } | null;
      setHelpAnswer(json?.reply || tr(locale, "Contact the school office for details.", "जानकारी के लिए विद्यालय कार्यालय से संपर्क करें।"));
    } catch {
      setHelpAnswer(tr(locale, "Help desk is currently offline.", "सहायता सेवा अभी ऑफ़लाइन है।"));
    }
  };

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingTop: Math.max(insets.top, 12) + 12, paddingBottom: Math.max(insets.bottom, 24) + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <Image source={require("../../assets/splash-icon.png")} style={styles.logo} accessibilityLabel="SKP School crest" />
          <Text style={styles.title}>{SCHOOL_IDENTITY_DEFAULT.name}</Text>
          <Text style={styles.subtitle}>{tr(locale, "SKP Family — Student & Guardian App", "SKP परिवार — छात्र एवं अभिभावक ऐप")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 8 }}>
            {APP_CONFIG.isIsolated && <Badge label="ISOLATED BUILD" state="warning" />}
            {APP_CONFIG.isStaging && <Badge label="STAGING BUILD" state="pending" />}
            <PrimaryButton
              testID="family-locale-toggle"
              tone="ghost"
              title={locale === "en" ? "हिन्दी" : "EN"}
              onPress={toggleLocale}
            />
          </View>
        </View>

        <Card>
          <Text style={uiStyles.h2}>{tr(locale, "Choose how to sign in", "साइन इन का प्रकार चुनें")}</Text>
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "One app for students (Registration Number) and verified parents/guardians (email). A child's ID never authenticates a guardian.",
              "छात्र (पंजीकरण संख्या) और सत्यापित अभिभावकों (ईमेल) के लिए एक ही ऐप।"
            )}
          </Text>
          {(err || authError) && <Banner tone="error" text={err || authError || ""} />}

          {!entry ? (
            <View style={{ gap: 10 }}>
              <PrimaryButton
                testID="family-entry-student"
                title={tr(locale, "Student Sign In (Registration Number)", "छात्र साइन इन (पंजीकरण संख्या)")}
                onPress={() => selectEntry("student")}
              />
              <PrimaryButton
                testID="family-entry-guardian"
                tone="gold"
                title={tr(locale, "Parent / Guardian Sign In (Email)", "अभिभावक साइन इन (ईमेल)")}
                onPress={() => selectEntry("guardian")}
              />
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <PrimaryButton
                  testID="family-switch-student"
                  tone={entry === "student" ? "navy" : "ghost"}
                  title={tr(locale, "Student", "छात्र")}
                  onPress={() => selectEntry("student")}
                />
                <PrimaryButton
                  testID="family-switch-guardian"
                  tone={entry === "guardian" ? "gold" : "ghost"}
                  title={tr(locale, "Parent / Guardian", "अभिभावक")}
                  onPress={() => selectEntry("guardian")}
                />
              </View>

              {entry === "student" ? (
                <>
                  <Text style={styles.label}>{tr(locale, "Registration Number / पंजीकरण संख्या", "पंजीकरण संख्या / Registration Number")}</Text>
                  <SkpTextInput
                    key="student-reg-input"
                    testID="family-login-regno"
                    accessibilityLabel={tr(locale, "Registration Number", "पंजीकरण संख्या")}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    keyboardType="default"
                    textContentType="username"
                    autoComplete="username"
                    value={regNo}
                    onChangeText={setRegNo}
                    placeholder={tr(locale, "e.g. 000123 / REG-01", "जैसे 000123 / REG-01")}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.label}>{tr(locale, "Guardian Email", "अभिभावक ईमेल")}</Text>
                  <SkpTextInput
                    key="guardian-email-input"
                    testID="family-login-email"
                    accessibilityLabel={tr(locale, "Guardian email address", "अभिभावक ईमेल पता")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    textContentType="emailAddress"
                    autoComplete="email"
                    value={email}
                    onChangeText={setEmail}
                    placeholder="parent@example.com"
                  />
                </>
              )}

              <Text style={styles.label}>{tr(locale, "Password", "पासवर्ड")}</Text>
              <SkpTextInput
                key={`pw-${entry}`}
                testID="family-login-password"
                accessibilityLabel={tr(locale, "Password", "पासवर्ड")}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                textContentType="password"
                autoComplete="password"
                value={password}
                onChangeText={setPassword}
                placeholder={tr(locale, "Enter password", "पासवर्ड दर्ज करें")}
              />
              <PrimaryButton
                testID="family-login-submit"
                title={busy ? tr(locale, "Signing in...", "साइन इन हो रहा है...") : tr(locale, "Sign in", "साइन इन")}
                onPress={() => void handleLogin()}
                disabled={busy}
              />
            </View>
          )}

          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "Forgot password or no personal email? Visit Vill: Manihari, Salempur, Deoria school office for verified one-time recovery.",
              "पासवर्ड भूल गए या ईमेल नहीं है? एक बार के रिकवरी कोड के लिए विद्यालय कार्यालय (मनिहारी, सलेमपुर, देवरिया) जाएँ।"
            )}
          </Text>
        </Card>

        <Card>
          <Text style={uiStyles.h2}>{tr(locale, "Public School Help", "सार्वजनिक सहायता")}</Text>
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "Ask about the school address, timings, admissions, or holidays.",
              "विद्यालय का पता, समय, प्रवेश या अवकाश से जुड़ा प्रश्न पूछें।"
            )}
          </Text>
          <SkpTextInput
            testID="family-help-input"
            accessibilityLabel={tr(locale, "Ask a school question", "विद्यालय से जुड़ा प्रश्न पूछें")}
            multiline
            value={helpQ}
            onChangeText={setHelpQ}
            placeholder={tr(locale, "Type your question...", "अपना प्रश्न लिखें...")}
          />
          <PrimaryButton testID="family-help-submit" tone="gold" title={tr(locale, "Ask help desk", "पूछें")} onPress={() => void askPublicBot()} />
          {helpAnswer && <Banner tone="info" text={helpAnswer} />}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: SKP_SPACING.lg, gap: SKP_SPACING.lg },
  hero: { alignItems: "center", paddingTop: 12, gap: 6 },
  logo: { width: 88, height: 88, borderRadius: 44 },
  title: { fontSize: 22, fontWeight: "800", color: SKP_COLORS.navy, textAlign: "center" },
  subtitle: { fontSize: 14, color: SKP_COLORS.muted, textAlign: "center" },
  label: { fontSize: 13, fontWeight: "600", color: SKP_COLORS.navy, marginTop: 4 },
});
