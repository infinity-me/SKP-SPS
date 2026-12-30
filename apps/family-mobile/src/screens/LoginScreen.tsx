import React, { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SCHOOL_IDENTITY_DEFAULT, SKP_COLORS, SKP_RADIUS, SKP_SPACING, tr } from "@skp/design";
import { APP_CONFIG } from "../config";
import { useFamily } from "../context/FamilyContext";
import { Badge, Banner, Card, PrimaryButton, uiStyles, useFontScaleKey } from "../components/Ui";

export function LoginScreen() {
  const { locale, toggleLocale, signIn, authError } = useFamily();
  const fsKey = useFontScaleKey();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [helpQ, setHelpQ] = useState("");
  const [helpAnswer, setHelpAnswer] = useState<string | null>(null);

  const handleLogin = async () => {
    setErr(null);
    if (!email.trim() || !password) {
      setErr(tr(locale, "Enter your school email and password.", "अपना ईमेल और पासवर्ड दर्ज करें।"));
      return;
    }
    setBusy(true);
    try {
      const res = await signIn(email, password);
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
      <ScrollView key={fsKey} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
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
          <Text style={uiStyles.h2}>{tr(locale, "Sign in", "साइन इन करें")}</Text>
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "One app for students and verified parents/guardians. Accounts are issued by the school office only.",
              "छात्रों और सत्यापित अभिभावकों के लिए एक ही ऐप। खाते केवल विद्यालय कार्यालय द्वारा जारी किए जाते हैं।"
            )}
          </Text>
          {(err || authError) && <Banner tone="error" text={err || authError || ""} />}

          <Text style={styles.label}>{tr(locale, "Email", "ईमेल")}</Text>
          <TextInput
            testID="family-login-email"
            accessibilityLabel={tr(locale, "Email address", "ईमेल पता")}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            style={styles.input}
          />
          <Text style={styles.label}>{tr(locale, "Password", "पासवर्ड")}</Text>
          <TextInput
            testID="family-login-password"
            accessibilityLabel={tr(locale, "Password", "पासवर्ड")}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            autoComplete="password"
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            style={styles.input}
          />
          <PrimaryButton
            testID="family-login-submit"
            title={busy ? tr(locale, "Signing in...", "साइन इन हो रहा है...") : tr(locale, "Sign in", "साइन इन")}
            onPress={() => void handleLogin()}
            disabled={busy}
          />
          <Text style={uiStyles.muted}>
            {tr(
              locale,
              "Need account activation or password reset? Contact Vill: Manihari, Salempur, Deoria office.",
              "खाता सक्रिय करने या पासवर्ड रीसेट के लिए विद्यालय कार्यालय (मनिहारी, सलेमपुर, देवरिया) से संपर्क करें।"
            )}
          </Text>
        </Card>

        <Card>
          <Text style={uiStyles.h2}>{tr(locale, "Public School Help", "सार्वजनिक सहायता")}</Text>
          <TextInput
            accessibilityLabel={tr(locale, "Ask a school question", "विद्यालय से जुड़ा प्रश्न पूछें")}
            value={helpQ}
            onChangeText={setHelpQ}
            placeholder={tr(locale, "Ask about school address, timings, admissions...", "पता, समय या प्रवेश के बारे में पूछें...")}
            style={styles.input}
          />
          <PrimaryButton tone="gold" title={tr(locale, "Ask help desk", "पूछें")} onPress={() => void askPublicBot()} />
          {helpAnswer && <Banner tone="info" text={helpAnswer} />}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: SKP_SPACING.lg, gap: SKP_SPACING.lg, paddingBottom: 40 },
  hero: { alignItems: "center", paddingTop: 20, gap: 6 },
  logo: { width: 88, height: 88, borderRadius: 44 },
  title: { fontSize: 22, fontWeight: "800", color: SKP_COLORS.navy, textAlign: "center" },
  subtitle: { fontSize: 14, color: SKP_COLORS.muted, textAlign: "center" },
  label: { fontSize: 13, fontWeight: "600", color: SKP_COLORS.navy, marginTop: 4 },
  input: {
    minHeight: SKP_SPACING.touchMin,
    borderWidth: 1,
    borderColor: SKP_COLORS.border,
    borderRadius: SKP_RADIUS.md,
    paddingHorizontal: 12,
    fontSize: 15,
    backgroundColor: "#FFFFFF",
    color: SKP_COLORS.ink,
  },
});
