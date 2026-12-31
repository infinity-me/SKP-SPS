import React from "react";
import { Text } from "react-native";
import { SKP_COLORS } from "@skp/design";
import { APP_CONFIG } from "../config";
import { useStaff } from "../context/StaffContext";
import { Card, useFontScaleKey } from "../components/Ui";

export function StaffHeader() {
  const { caps, activeRole, offlineMode } = useStaff();
  const fsKey = useFontScaleKey();
  const envBadge = APP_CONFIG.isIsolated ? " · ISOLATED" : APP_CONFIG.isStaging ? " · STAGING" : "";
  return (
    <Card style={{ backgroundColor: SKP_COLORS.navyDark, borderColor: SKP_COLORS.navyDark }}>
      <Text key={`r-${fsKey}`} allowFontScaling style={{ color: offlineMode ? "#FCD34D" : "#93C5FD", fontSize: 11, fontWeight: "700" }}>
        {(activeRole || "STAFF").toUpperCase()}
        {envBadge}
        {offlineMode ? " · OFFLINE" : ""}
      </Text>
      <Text testID="staff-display-name" key={`n-${fsKey}`} allowFontScaling style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800", flexShrink: 1 }}>
        {caps?.displayName}
      </Text>
      <Text testID="staff-mfa-badge" key={`m-${fsKey}`} allowFontScaling style={{ color: "#CBD5E1", fontSize: 12, flexShrink: 1 }}>
        {caps?.schoolName} · MFA: {offlineMode ? "reconnect required" : (caps?.mfaLevel || "aal1")}
      </Text>
    </Card>
  );
}
