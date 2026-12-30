import React, { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SCHOOL_IDENTITY_DEFAULT, SKP_COLORS, SKP_SPACING, tr } from "@skp/design";
import { APP_CONFIG } from "../config";
import { useStaff } from "../context/StaffContext";
import { Badge, Banner, Card, PrimaryButton, SkpTextInput, uiStyles } from "../components/Ui";

export function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, signInTeacherId, authError } = useStaff();
  const [teacherId, setTeacherId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleLogin = async () => {
    setErr(null);
    const clean = teacherId.trim();
    if (!clean || !password) {
      setErr(tr(locale, "Enter your Teacher ID and password.", "अपनी शिक्षक आईडी और पासवर्ड दर्ज करें।"));
      return;
    }
    if (clean.includes("@")) {
      setErr(tr(locale, "Email is not accepted here. Enter your Teacher ID.", "यहाँ ईमेल मान्य नहीं है। अपनी शिक्षक आईडी दर्ज करें।"));
      return;
    }
    setBusy(true);
    try {
      const res = await signInTeacherId(clean, password);
      if (!res.ok) setErr(res.message || tr(locale, "Invalid Teacher ID or password.", "गलत शिक्षक आईडी या पासवर्ड।"));
    } finally {
      setBusy(false);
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
          <Text style={styles.subtitle}>{tr(locale, "SKP Staff — Teachers, Management & Field", "SKP स्टाफ़ — शिक्षक, प्रबंधन एवं विभाग")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 8 }}>
            {APP_CONFIG.isIsolated && <Badge label="ISOLATED BUILD" state="warning" />}
            {APP_CONFIG.isStaging && <Badge label="STAGING BUILD" state="pending" />}
            <PrimaryButton testID="staff-locale-toggle" tone="ghost" title={locale === "en" ? "हिन्दी" : "EN"} onPress={toggleLocale} />
          </View>
        </View>

        <Card>
          <Text style={uiStyles.h2}>{tr(locale, "Staff Sign In", "स्टाफ़ साइन इन")}</Text>
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "Teachers and non-teaching staff sign in with their school-issued Teacher ID. Roles and MFA (AAL2) are verified strictly by the server.",
              "शिक्षक एवं स्टाफ़ अपनी शिक्षक आईडी से साइन इन करें। भूमिकाएँ और MFA (AAL2) सर्वर द्वारा सत्यापित होते हैं।"
            )}
          </Text>
          {(err || authError) && <Banner tone="error" text={err || authError || ""} />}

          <Text style={styles.label}>{tr(locale, "Teacher ID / शिक्षक आईडी", "शिक्षक आईडी / Teacher ID")}</Text>
          <SkpTextInput
            testID="staff-login-teacherid"
            accessibilityLabel={tr(locale, "Teacher ID", "शिक्षक आईडी")}
            autoCapitalize="characters"
            autoCorrect={false}
            keyboardType="default"
            textContentType="username"
            autoComplete="username"
            value={teacherId}
            onChangeText={setTeacherId}
            placeholder={tr(locale, "e.g. TCH-0042 / EMP007", "जैसे TCH-0042 / EMP007")}
          />
          <Text style={styles.label}>{tr(locale, "Password", "पासवर्ड")}</Text>
          <SkpTextInput
            testID="staff-login-password"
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
            testID="staff-login-submit"
            title={busy ? tr(locale, "Signing in...", "साइन इन हो रहा है...") : tr(locale, "Sign in", "साइन इन")}
            onPress={() => void handleLogin()}
            disabled={busy}
          />
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "No personal email? Request an in-person recovery code from the school administrator.",
              "ईमेल नहीं है? विद्यालय प्रशासक से एक बार का रिकवरी कोड प्राप्त करें।"
            )}
          </Text>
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
  label: { fontSize: 13, fontWeight: "600", color: SKP_COLORS.navy },
});
