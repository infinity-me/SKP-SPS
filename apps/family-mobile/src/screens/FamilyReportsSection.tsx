import React, { useState } from "react";
import { Text, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { tr } from "@skp/design";
import { SkpApiClient } from "@skp/mobile-core";
import { Badge, Banner, Card, PrimaryButton, SectionTitle, uiStyles } from "../components/Ui";
import { APP_CONFIG } from "../config";

export interface ReportSummaryRow {
  id: string;
  revision: number;
  state: string;
  revision_reason?: string | null;
  snapshot?: { examinationName?: string; percentage?: number; grade?: string } | null;
}

/**
 * Streams an authorized private PDF into app-private cache (never shared Downloads/Gallery!)
 * and opens it with the OS PDF viewer via `expo-sharing`, cleaning up stale cache on error.
 */
async function openAuthorizedPrivatePdf(params: {
  urlPath: string;
  fileName: string;
  api: SkpApiClient;
  getToken: () => Promise<string | null>;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const token = await params.getToken();
  if (!token) return { ok: false, message: "Sign in required to open private PDFs." };
  const targetUri = `${FileSystem.cacheDirectory || ""}${params.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  try {
    const dl = await FileSystem.downloadAsync(`${APP_CONFIG.apiBaseUrl}${params.urlPath}`, targetUri, {
      headers: { Authorization: `Bearer ${token}`, "X-SKP-App-Version": APP_CONFIG.appVersion },
    });
    if (dl.status !== 200) {
      await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
      return {
        ok: false,
        message: dl.status === 403 ? "Access revoked or not authorised for this document." : "Document is not ready yet. Please retry later.",
      };
    }
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      return { ok: false, message: "No PDF viewer is available on this device." };
    }
    await Sharing.shareAsync(dl.uri, { mimeType: "application/pdf", dialogTitle: params.fileName });
    return { ok: true };
  } catch {
    await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
    return { ok: false, message: "Could not download PDF. Check your connection and retry." };
  }
}

export function FamilyReportsSection({
  locale,
  reports,
  api,
  getToken,
}: {
  locale: "en" | "hi";
  reports: ReportSummaryRow[];
  api: SkpApiClient;
  getToken: () => Promise<string | null>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const openPdf = async (rep: ReportSummaryRow) => {
    setBusyId(rep.id);
    setErr(null);
    try {
      const r = await openAuthorizedPrivatePdf({
        urlPath: `/api/v1/reports/${encodeURIComponent(rep.id)}/pdf`,
        fileName: `SKP_Report_Rev${rep.revision}_${rep.id.slice(0, 6)}.pdf`,
        api,
        getToken,
      });
      if (!r.ok) setErr(r.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <SectionTitle>{tr(locale, "Published Report Cards", "प्रकाशित रिपोर्ट कार्ड")}</SectionTitle>
      {err && <Banner tone="error" text={err} />}
      {reports.length === 0 ? (
        <Text style={uiStyles.muted}>{tr(locale, "No released reports yet.", "कोई रिपोर्ट प्रकाशित नहीं हुई है।")}</Text>
      ) : reports.map((rep, idx) => (
        <View key={rep.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E8EEF5", gap: 4 }}>
          <View style={uiStyles.row}>
            <Text style={[uiStyles.body, { flex: 1, fontWeight: "700" }]}>
              {rep.snapshot?.examinationName || "Report"} (Rev {rep.revision})
            </Text>
            <Badge label={rep.state} state={rep.state} />
          </View>
          <Text style={uiStyles.muted}>
            {rep.snapshot?.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "Unavailable"}
            {rep.snapshot?.grade ? ` · Grade ${rep.snapshot.grade}` : ""}
            {rep.revision_reason ? ` · ${rep.revision_reason}` : ""}
          </Text>
          <PrimaryButton
            testID={`report-pdf-${idx}-rev-${rep.revision}`}
            tone="ghost"
            disabled={busyId === rep.id}
            title={busyId === rep.id ? tr(locale, "Opening PDF...", "PDF खुल रही है...") : tr(locale, "Open Authorized PDF", "PDF खोलें")}
            onPress={() => void openPdf(rep)}
          />
        </View>
      ))}
    </Card>
  );
}

export { openAuthorizedPrivatePdf };
