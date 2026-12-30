import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Crypto from "expo-crypto";
import { validateHomeworkAttachment, type PendingAttachmentMeta } from "@skp/mobile-core";

const PENDING_DIR = `${FileSystem.documentDirectory || ""}skp-pending-hw/`;

async function ensureDir() {
  if (!FileSystem.documentDirectory) throw new Error("PRIVATE_STORAGE_UNAVAILABLE");
  const info = await FileSystem.getInfoAsync(PENDING_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(PENDING_DIR, { intermediates: true });
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Picks a PDF, JPEG, or PNG via the Android Document Picker (zero broad storage/media permissions!),
 * validates MIME & 4 MiB limit, copies bytes into app-private document storage scoped to this assignment,
 * and computes SHA-256 of the actual bytes for immutable idempotency binding!
 */
export async function pickAndStageHomeworkAttachment(scopeKey: string): Promise<
  | { cancelled: true }
  | { cancelled: false; ok: true; file: PendingAttachmentMeta }
  | { cancelled: false; ok: false; message: string }
> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets || res.assets.length === 0) {
    return { cancelled: true };
  }
  const asset = res.assets[0];
  const fileName = String(asset.name || "attachment").trim().slice(0, 120);
  const rawMime = String(asset.mimeType || "").toLowerCase();
  const inferredMime = rawMime || (fileName.toLowerCase().endsWith(".pdf") ? "application/pdf" : fileName.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
  const fileSize = Number(asset.size ?? 0);

  const check = validateHomeworkAttachment({
    fileName,
    fileMime: inferredMime,
    fileSize: fileSize > 0 ? fileSize : 1,
  });
  if (!check.ok) {
    return { cancelled: false, ok: false, message: check.message };
  }

  await ensureDir();
  const safeScope = scopeKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  const ext = inferredMime === "application/pdf" ? "pdf" : inferredMime === "image/png" ? "png" : "jpg";
  const destUri = `${PENDING_DIR}${safeScope}-${Date.now()}.${ext}`;
  await FileSystem.copyAsync({ from: asset.uri, to: destUri });

  const info = await FileSystem.getInfoAsync(destUri);
  const actualSize = info.exists && typeof info.size === "number" ? info.size : fileSize;
  const checkActual = validateHomeworkAttachment({ fileName, fileMime: inferredMime, fileSize: actualSize });
  if (!checkActual.ok) {
    await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => undefined);
    return { cancelled: false, ok: false, message: checkActual.message };
  }

  const b64 = await FileSystem.readAsStringAsync(destUri, { encoding: FileSystem.EncodingType.Base64 });
  const bytes = base64ToBytes(b64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, copy);
  const fileSha256 = bytesToHex(digest);

  return {
    cancelled: false,
    ok: true,
    file: { localUri: destUri, fileName, fileMime: inferredMime, fileSize: actualSize, fileSha256 },
  };
}

export async function readPendingAttachmentBase64(localUri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(localUri);
  if (!info.exists) throw new Error("PENDING_FILE_MISSING");
  return FileSystem.readAsStringAsync(localUri, { encoding: FileSystem.EncodingType.Base64 });
}

export async function deletePendingAttachmentFile(localUri: string): Promise<void> {
  if (!localUri || !localUri.startsWith(PENDING_DIR)) return;
  await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => undefined);
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
