import React, { useEffect, useState } from "react";
import { Image, Modal, NativeModules, ScrollView, Text, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { SKP_COLORS, tr } from "@skp/design";
import { SkpApiClient } from "@skp/mobile-core";
import { Badge, Banner, Card, LoadingState, PrimaryButton, SectionTitle, uiStyles } from "../components/Ui";
import { APP_CONFIG } from "../config";

const PRIVATE_PDF_DIR = `${FileSystem.cacheDirectory || ""}skp-private-pdfs/`;
const MAX_PRIVATE_PDF_BYTES = 25 * 1024 * 1024;

interface RenderedPageResult {
  pageCount: number;
  pageIndex: number;
  width: number;
  height: number;
  dataUri: string;
}

interface NativePdfRenderer {
  renderPdfPage(fileUri: string, pageIndex: number, maxWidth: number): Promise<RenderedPageResult>;
}

const nativePdfRenderer: NativePdfRenderer | undefined = (
  NativeModules as { SkpPdfRenderer?: NativePdfRenderer }
)?.SkpPdfRenderer;

export interface ReportSummaryRow {
  id: string;
  revision: number;
  state: string;
  revision_reason?: string | null;
  snapshot?: {
    examinationName?: string;
    percentage?: number;
    grade?: string;
    studentName?: string;
    subjects?: Array<{ name?: string; marks?: number; maxMarks?: number; grade?: string }>;
  } | null;
}

/**
 * Removes all downloaded private PDFs from app-private cache (called on startup after crash,
 * logout, child/account switch, and modal close — never stores PDFs in public Downloads/Gallery!).
 */
export async function purgePrivatePdfCache(): Promise<void> {
  if (!FileSystem.cacheDirectory) return;
  await FileSystem.deleteAsync(PRIVATE_PDF_DIR, { idempotent: true }).catch(() => undefined);
}

/**
 * Downloads an authorized private PDF into bounded app-private cache, verifies `%PDF-` header
 * magic bytes and nonzero size, and returns its private URI (never creates a public URL).
 */
async function downloadAuthorizedPrivatePdf(params: {
  urlPath: string;
  fileName: string;
  api: SkpApiClient;
  getToken: () => Promise<string | null>;
}): Promise<{ ok: true; uri: string; sizeBytes: number } | { ok: false; message: string }> {
  const token = await params.getToken();
  if (!token) return { ok: false, message: "Sign in required to open private PDFs." };
  if (!FileSystem.cacheDirectory) return { ok: false, message: "Private device storage is unavailable." };
  await FileSystem.makeDirectoryAsync(PRIVATE_PDF_DIR, { intermediates: true }).catch(() => undefined);
  const targetUri = `${PRIVATE_PDF_DIR}${params.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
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
    const info = await FileSystem.getInfoAsync(dl.uri);
    const sizeBytes = info.exists && typeof info.size === "number" ? info.size : 0;
    if (sizeBytes <= 0 || sizeBytes > MAX_PRIVATE_PDF_BYTES) {
      await FileSystem.deleteAsync(dl.uri, { idempotent: true }).catch(() => undefined);
      return { ok: false, message: "Downloaded PDF was empty or exceeded the safe size limit." };
    }
    const headB64 = await FileSystem.readAsStringAsync(dl.uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: 12,
    });
    if (!headB64.startsWith("JVBERi")) {
      await FileSystem.deleteAsync(dl.uri, { idempotent: true }).catch(() => undefined);
      return { ok: false, message: "Received file is not a valid PDF document." };
    }
    return { ok: true, uri: dl.uri, sizeBytes };
  } catch {
    await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
    return { ok: false, message: "Could not download PDF. Check your connection and retry." };
  }
}

async function openAuthorizedPrivatePdf(params: {
  urlPath: string;
  fileName: string;
  api: SkpApiClient;
  getToken: () => Promise<string | null>;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const dl = await downloadAuthorizedPrivatePdf(params);
  if (!dl.ok) return dl;
  try {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      await FileSystem.deleteAsync(dl.uri, { idempotent: true }).catch(() => undefined);
      return { ok: false, message: "No PDF viewer is available on this device." };
    }
    await Sharing.shareAsync(dl.uri, { mimeType: "application/pdf", dialogTitle: params.fileName });
    return { ok: true };
  } catch {
    return { ok: false, message: "Could not open PDF viewer on this device." };
  } finally {
    await FileSystem.deleteAsync(dl.uri, { idempotent: true }).catch(() => undefined);
  }
}

export function FamilyReportsSection({
  locale,
  reports,
  api,
  getToken,
  allowExternalShare = false,
}: {
  locale: "en" | "hi";
  reports: ReportSummaryRow[];
  api: SkpApiClient;
  getToken: () => Promise<string | null>;
  allowExternalShare?: boolean;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<ReportSummaryRow | null>(null);
  const [verifiedPdf, setVerifiedPdf] = useState<{ uri: string; sizeBytes: number; fileName: string } | null>(null);
  const [renderedPage, setRenderedPage] = useState<RenderedPageResult | null>(null);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderErr, setRenderErr] = useState<string | null>(null);

  useEffect(() => {
    void purgePrivatePdfCache();
    return () => {
      void purgePrivatePdfCache();
    };
  }, []);

  const closePreview = async () => {
    setRenderedPage(null);
    setRenderErr(null);
    if (verifiedPdf?.uri) {
      await FileSystem.deleteAsync(verifiedPdf.uri, { idempotent: true }).catch(() => undefined);
    }
    await purgePrivatePdfCache();
    setVerifiedPdf(null);
    setPreviewReport(null);
  };

  const renderPage = async (pdfUri: string, pageIndex: number) => {
    if (!nativePdfRenderer) {
      setRenderedPage(null);
      return;
    }
    setRenderBusy(true);
    setRenderErr(null);
    try {
      const res = await nativePdfRenderer.renderPdfPage(pdfUri, pageIndex, 1080);
      setRenderedPage(res);
    } catch {
      setRenderedPage(null);
      setRenderErr(tr(locale, "Could not render this PDF page privately on device.", "डिवाइस पर यह PDF पृष्ठ नहीं खुल सका।"));
    } finally {
      setRenderBusy(false);
    }
  };

  const openInAppPreview = async (rep: ReportSummaryRow) => {
    setBusyId(rep.id);
    setErr(null);
    setRenderErr(null);
    setRenderedPage(null);
    const fileName = `SKP_Report_Rev${rep.revision}_${rep.id.slice(0, 6)}.pdf`;
    try {
      const dl = await downloadAuthorizedPrivatePdf({
        urlPath: `/api/v1/reports/${encodeURIComponent(rep.id)}/pdf`,
        fileName,
        api,
        getToken,
      });
      if (!dl.ok) {
        setErr(dl.message);
        return;
      }
      setVerifiedPdf({ uri: dl.uri, sizeBytes: dl.sizeBytes, fileName });
      setPreviewReport(rep);
      if (nativePdfRenderer) {
        await renderPage(dl.uri, 0);
      }
    } finally {
      setBusyId(null);
    }
  };

  const shareVerifiedPdf = async () => {
    if (!allowExternalShare || !verifiedPdf) return;
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        setErr(tr(locale, "No external PDF viewer is available.", "कोई बाहरी PDF व्यूअर उपलब्ध नहीं है।"));
        return;
      }
      await Sharing.shareAsync(verifiedPdf.uri, { mimeType: "application/pdf", dialogTitle: verifiedPdf.fileName });
    } catch {
      setErr(tr(locale, "Could not open the device PDF viewer.", "डिवाइस PDF व्यूअर नहीं खुल सका।"));
    }
  };

  const pageAspect = renderedPage && renderedPage.height > 0 ? renderedPage.width / renderedPage.height : 0.707;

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
          <Text testID={`report-summary-${idx}-rev-${rep.revision}`} style={uiStyles.muted}>
            {rep.snapshot?.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "Unavailable"}
            {rep.snapshot?.grade ? ` · Grade ${rep.snapshot.grade}` : ""}
            {rep.revision_reason ? ` · ${rep.revision_reason}` : ""}
          </Text>
          <PrimaryButton
            testID={`report-pdf-${idx}-rev-${rep.revision}`}
            tone="ghost"
            disabled={busyId === rep.id}
            title={busyId === rep.id ? tr(locale, "Opening private PDF...", "निजी PDF खुल रही है...") : tr(locale, "View Private PDF Report", "निजी PDF रिपोर्ट देखें")}
            onPress={() => void openInAppPreview(rep)}
          />
        </View>
      ))}

      <Modal visible={Boolean(previewReport)} animationType="slide" onRequestClose={() => void closePreview()}>
        <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: 28 }]}>
          <Card style={{ backgroundColor: SKP_COLORS.navyDark, borderColor: SKP_COLORS.navyDark }}>
            <Text style={{ color: "#93C5FD", fontSize: 11, fontWeight: "700" }}>
              {tr(locale, "PRIVATE IN-APP PDF VIEWER", "निजी इन-ऐप PDF व्यूअर")}
            </Text>
            <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>
              {previewReport?.snapshot?.examinationName || "Report"} · Rev {previewReport?.revision}
            </Text>
            {verifiedPdf && (
              <Text testID="report-preview-pdf-verified" style={{ color: "#CBD5E1", fontSize: 12 }}>
                {(verifiedPdf.sizeBytes / 1024).toFixed(1)} KB ·{" "}
                {renderedPage
                  ? tr(locale, `Page ${renderedPage.pageIndex + 1} of ${renderedPage.pageCount}`, `पृष्ठ ${renderedPage.pageIndex + 1} / ${renderedPage.pageCount}`)
                  : tr(locale, "Verified private PDF", "सत्यापित निजी PDF")}
                {" · "}
                {tr(locale, "wiped on close", "बंद करने पर हटेगी")}
              </Text>
            )}
          </Card>

          <Card>
            <SectionTitle>{tr(locale, "Rendered Report Page", "रिपोर्ट पृष्ठ पूर्वावलोकन")}</SectionTitle>
            {renderBusy && <LoadingState label={tr(locale, "Rendering PDF page privately...", "PDF पृष्ठ तैयार हो रहा है...")} />}
            {renderErr && <Banner tone="error" text={renderErr} />}
            {renderedPage ? (
              <>
                <View style={{ backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 8, overflow: "hidden" }}>
                  <Image
                    testID="report-pdf-page-image"
                    accessibilityLabel={tr(
                      locale,
                      `Report card page ${renderedPage.pageIndex + 1} of ${renderedPage.pageCount}`,
                      `रिपोर्ट कार्ड पृष्ठ ${renderedPage.pageIndex + 1} / ${renderedPage.pageCount}`
                    )}
                    source={{ uri: renderedPage.dataUri }}
                    style={{ width: "100%", aspectRatio: pageAspect, backgroundColor: "#FFFFFF" }}
                    resizeMode="contain"
                  />
                </View>
                {renderedPage.pageCount > 1 && verifiedPdf && (
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                    <PrimaryButton
                      testID="report-pdf-prev-page"
                      tone="ghost"
                      disabled={renderBusy || renderedPage.pageIndex <= 0}
                      title={tr(locale, "Previous Page", "पिछला पृष्ठ")}
                      onPress={() => void renderPage(verifiedPdf.uri, renderedPage.pageIndex - 1)}
                    />
                    <PrimaryButton
                      testID="report-pdf-next-page"
                      tone="ghost"
                      disabled={renderBusy || renderedPage.pageIndex >= renderedPage.pageCount - 1}
                      title={tr(locale, "Next Page", "अगला पृष्ठ")}
                      onPress={() => void renderPage(verifiedPdf.uri, renderedPage.pageIndex + 1)}
                    />
                  </View>
                )}
              </>
            ) : !renderBusy && !renderErr ? (
              <Banner
                tone="info"
                text={tr(
                  locale,
                  "In-app PDF page rendering is enabled on Android builds. Result summary is shown below.",
                  "इन-ऐप PDF पृष्ठ रेंडरिंग Android बिल्ड में उपलब्ध है। नीचे सारांश दिया गया है।"
                )}
              />
            ) : null}
          </Card>

          <Card>
            <SectionTitle>{tr(locale, "Result Summary", "परिणाम सारांश")}</SectionTitle>
            {previewReport?.snapshot?.studentName && (
              <Text style={uiStyles.body}>{tr(locale, "Student:", "छात्र:")} {previewReport.snapshot.studentName}</Text>
            )}
            <Text testID="report-preview-percentage" style={uiStyles.h2}>
              {previewReport?.snapshot?.percentage != null ? `${Number(previewReport.snapshot.percentage).toFixed(2)}%` : tr(locale, "Unavailable", "उपलब्ध नहीं")}
              {previewReport?.snapshot?.grade ? ` · Grade ${previewReport.snapshot.grade}` : ""}
            </Text>
            {previewReport?.revision_reason && (
              <Banner tone="info" text={`${tr(locale, "Revision note:", "संशोधन विवरण:")} ${previewReport.revision_reason}`} />
            )}
            {allowExternalShare && (
              <PrimaryButton
                testID="report-preview-open-external"
                tone="ghost"
                title={tr(locale, "Share / Print PDF", "PDF साझा / प्रिंट करें")}
                onPress={() => void shareVerifiedPdf()}
              />
            )}
            {!allowExternalShare && (
              <Text testID="report-preview-share-disabled" style={uiStyles.muted}>
                {tr(
                  locale,
                  "External sharing is turned off by school privacy policy. Temporary PDF bytes stay inside this app and are wiped on close, logout, or account switch.",
                  "स्कूल गोपनीयता नीति के अनुसार बाहरी शेयरिंग बंद है। अस्थायी फ़ाइल बंद करते ही या लॉगआउट पर हट जाती है।"
                )}
              </Text>
            )}
            <PrimaryButton
              testID="report-preview-close"
              title={tr(locale, "Close & Wipe Temporary PDF", "बंद करें व अस्थायी फ़ाइल हटाएँ")}
              onPress={() => void closePreview()}
            />
          </Card>
        </ScrollView>
      </Modal>
    </Card>
  );
}

export { downloadAuthorizedPrivatePdf, openAuthorizedPrivatePdf };
