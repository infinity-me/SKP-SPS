import React from "react";
import { Text, View } from "react-native";
import { formatIstDate, SKP_COLORS, tr } from "@skp/design";
import { APP_CONFIG } from "../config";
import { useFamily } from "../context/FamilyContext";
import { Card, PrimaryButton, uiStyles, useFontScaleKey } from "../components/Ui";

export function SubjectHeader() {
  const { locale, caps, activeMode, childrenList, selectedStudentId, selectStudent, lastRefreshIso } = useFamily();
  const fsKey = useFontScaleKey();
  const selectedChild = childrenList.find((c) => c.studentId === selectedStudentId);
  const envBadge = APP_CONFIG.isIsolated ? " · ISOLATED" : APP_CONFIG.isStaging ? " · STAGING" : "";

  return (
    <Card style={{ backgroundColor: SKP_COLORS.navy, borderColor: SKP_COLORS.navy }}>
      <View style={uiStyles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text key={`m-${fsKey}`} allowFontScaling style={{ color: "#FDF6E1", fontSize: 11, fontWeight: "700" }}>
            {activeMode === "student" ? tr(locale, "STUDENT MODE", "छात्र मोड") : tr(locale, "GUARDIAN MODE", "अभिभावक मोड")}
            {envBadge}
          </Text>
          <Text
            testID="family-subject-name"
            key={`n-${fsKey}`}
            allowFontScaling
            style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800", flexShrink: 1 }}
          >
            {selectedChild ? selectedChild.fullName : caps?.displayName || "Family"}
          </Text>
          <Text key={`s-${fsKey}`} allowFontScaling style={{ color: "#D5DEE8", fontSize: 12, flexShrink: 1 }}>
            {caps?.schoolName}
            {selectedChild?.admissionNo ? ` · ${selectedChild.admissionNo}` : ""}
            {lastRefreshIso ? ` · ${formatIstDate(lastRefreshIso)}` : ""}
          </Text>
        </View>
      </View>
      {activeMode === "guardian" && childrenList.length > 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {[...childrenList]
            .sort((a, b) => a.fullName.localeCompare(b.fullName))
            .map((ch, idx) => (
              <PrimaryButton
                key={ch.studentId}
                testID={`family-child-chip-${idx}`}
                tone={selectedStudentId === ch.studentId ? "gold" : "inverse"}
                title={ch.fullName}
                onPress={() => selectStudent(ch.studentId)}
              />
            ))}
        </View>
      )}
    </Card>
  );
}
