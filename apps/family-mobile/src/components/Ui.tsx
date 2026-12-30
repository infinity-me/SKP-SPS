import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, useWindowDimensions, View, type ViewStyle } from "react-native";
import { SKP_COLORS, SKP_RADIUS, SKP_SPACING, SKP_TYPE, statusBadgeTone } from "@skp/design";

/**
 * Shared accessible TextInput with explicit high-contrast placeholderTextColor (#516275 on #FFFFFF)
 * so FuntouchOS 13 / Android light-dark themes never render invisible hints (v0.1.4).
 */
export function SkpTextInput({ style, multiline, ...props }: TextInputProps) {
  return (
    <TextInput
      allowFontScaling
      placeholderTextColor={SKP_COLORS.muted}
      multiline={multiline}
      textAlignVertical={multiline ? "top" : "center"}
      style={[styles.input, multiline ? styles.multilineInput : null, style]}
      {...props}
    />
  );
}

/** Forces text re-measurement on Android/FuntouchOS when fontScale changes mid-Activity (Phase 8.1 N23). */
export function useFontScaleKey(): string {
  const { fontScale, width } = useWindowDimensions();
  return `${Math.round(fontScale * 100)}-${Math.round(width)}`;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  const fsKey = useFontScaleKey();
  return (
    <Text key={fsKey} allowFontScaling style={[styles.sectionTitle, { flexShrink: 1 }]} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function PrimaryButton({
  title,
  onPress,
  disabled,
  tone = "navy",
  testID,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "navy" | "gold" | "danger" | "ghost" | "inverse";
  testID?: string;
  accessibilityLabel?: string;
}) {
  const fsKey = useFontScaleKey();
  const bg =
    tone === "gold"
      ? SKP_COLORS.gold
      : tone === "danger"
        ? SKP_COLORS.dangerText
        : tone === "ghost" || tone === "inverse"
          ? "transparent"
          : SKP_COLORS.navy;
  const fg = tone === "gold" ? SKP_COLORS.navyDark : tone === "ghost" ? SKP_COLORS.navy : "#FFFFFF";
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={accessibilityLabel || title}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        tone === "ghost"
          ? { borderWidth: 1, borderColor: SKP_COLORS.border }
          : tone === "inverse"
            ? { borderWidth: 1, borderColor: "rgba(255,255,255,0.6)" }
            : null,
      ]}
    >
      <Text key={fsKey} allowFontScaling style={[styles.buttonText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Badge({ label, state }: { label: string; state: string }) {
  const fsKey = useFontScaleKey();
  const tone = statusBadgeTone(state);
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <Text key={fsKey} allowFontScaling style={[styles.badgeText, { color: tone.text }]}>{label}</Text>
    </View>
  );
}

export function Banner({ tone, text }: { tone: "info" | "warning" | "error" | "success"; text: string }) {
  const palette =
    tone === "error"
      ? { bg: SKP_COLORS.dangerBg, border: SKP_COLORS.dangerBorder, text: SKP_COLORS.dangerText }
      : tone === "warning"
        ? { bg: SKP_COLORS.warningBg, border: SKP_COLORS.warningBorder, text: SKP_COLORS.warningText }
        : tone === "success"
          ? { bg: SKP_COLORS.successBg, border: SKP_COLORS.successBorder, text: SKP_COLORS.successText }
          : { bg: SKP_COLORS.navySoft, border: SKP_COLORS.border, text: SKP_COLORS.navy };
  return (
    <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[styles.bannerText, { color: palette.text }]}>{text}</Text>
    </View>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={SKP_COLORS.navy} />
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <Card style={{ alignItems: "center", gap: SKP_SPACING.sm }}>
      <Text style={[styles.sectionTitle, { textAlign: "center" }]}>{title}</Text>
      <Text style={[styles.muted, { textAlign: "center" }]}>{body}</Text>
      {action}
    </Card>
  );
}

export const uiStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: SKP_COLORS.bg },
  content: { padding: SKP_SPACING.lg, gap: SKP_SPACING.md, paddingBottom: 32 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SKP_SPACING.sm },
  body: { fontSize: SKP_TYPE.label, color: SKP_COLORS.ink, lineHeight: 20 },
  muted: { fontSize: SKP_TYPE.caption + 1, color: SKP_COLORS.muted, lineHeight: 18 },
  h1: { fontSize: SKP_TYPE.h2, fontWeight: "800", color: SKP_COLORS.navy },
  h2: { fontSize: SKP_TYPE.h3 - 2, fontWeight: "700", color: SKP_COLORS.navy },
  mono: { fontFamily: "monospace", fontSize: 12, color: SKP_COLORS.ink },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: SKP_COLORS.surface,
    borderRadius: SKP_RADIUS.lg,
    borderWidth: 1,
    borderColor: SKP_COLORS.border,
    padding: SKP_SPACING.lg,
    gap: SKP_SPACING.sm,
  },
  sectionTitle: { fontSize: SKP_TYPE.base, fontWeight: "700", color: SKP_COLORS.navy },
  button: {
    minHeight: SKP_SPACING.touchMin,
    borderRadius: SKP_RADIUS.md,
    paddingHorizontal: SKP_SPACING.lg,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
    flexShrink: 1,
  },
  buttonText: { fontSize: SKP_TYPE.label, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: SKP_RADIUS.pill,
    borderWidth: 1,
    alignSelf: "flex-start",
    flexShrink: 1,
  },
  badgeText: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", flexShrink: 1 },
  banner: {
    borderWidth: 1,
    borderRadius: SKP_RADIUS.md,
    padding: SKP_SPACING.md,
  },
  bannerText: { fontSize: SKP_TYPE.label - 1, lineHeight: 19, fontWeight: "600" },
  center: { padding: 32, alignItems: "center", justifyContent: "center", gap: 12 },
  muted: { fontSize: SKP_TYPE.label - 1, color: SKP_COLORS.muted },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: SKP_COLORS.border,
    borderRadius: SKP_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: "#FFFFFF",
    color: SKP_COLORS.ink,
  },
  multilineInput: {
    minHeight: 64,
  },
});
