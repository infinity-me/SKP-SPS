export declare const EVENT_CATALOG: Readonly<
  Record<string, { category: string; requiredScope: string | null; defaultChannels: string[]; allowExternal: boolean }>
>;
export declare const FORBIDDEN_TEMPLATE_VARS: ReadonlySet<string>;
export declare function isStopKeyword(text: string): boolean;
export declare function isRenewConsentKeyword(text: string): boolean;
export declare function escapeHtml(value: unknown): string;
export declare function renderTemplate(params: {
  subjectTemplate?: string;
  textTemplate?: string;
  htmlTemplate?: string;
  allowedVariables?: string[];
  values?: Record<string, unknown>;
  fallbackText?: string;
}): {
  subject: string;
  text: string;
  html: string;
  missingVariables: string[];
  rejectedVariables: string[];
  ok: boolean;
};
export declare function isInsideQuietHours(
  now?: Date,
  startHhMm?: string,
  endHhMm?: string,
  category?: string
): boolean;
export declare function evaluateWhatsappWindow(
  lastInboundAt: string | Date | null | undefined,
  now?: Date,
  windowHours?: number
): { open: boolean; requiresApprovedTemplate: boolean; expiresAt: string | null; remainingMs: number };
export declare function computeRetryDelaySeconds(
  attemptNo: number,
  opts?: { baseSeconds?: number; capSeconds?: number; jitterRatio?: number; randomValue?: number }
): number;
export declare function validateEmailAddress(raw: unknown): string | null;
export declare function encodeMimeHeaderUtf8(value: string): string;
export declare function buildMultipartEmailMessage(params: {
  from: string;
  replyTo?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId?: string;
  department?: string;
}): { to: string; from: string; replyTo: string; messageId: string; raw: string };
export declare function verifyWhatsappWebhookSignature(params: {
  rawBody: string | Uint8Array;
  signatureHeader: string | null | undefined;
  appSecret: string | null | undefined;
}): Promise<boolean>;
export declare function evaluateBroadcastAudience(
  recipients: Array<{
    profileId: string;
    accessRevoked?: boolean;
    suppressed?: boolean;
    optedOut?: boolean;
    destinationValid?: boolean;
  }>
): {
  inAppEligibleCount: number;
  externalEligibleCount: number;
  externalExcludedCount: number;
  excludedReasons: Record<string, number>;
  inAppRecipients: string[];
  externalRecipients: string[];
};
export declare function maskPhone(raw: unknown): string;
export declare function sha256Hex(value: string): Promise<string>;

declare const commsDomain: {
  EVENT_CATALOG: typeof EVENT_CATALOG;
  FORBIDDEN_TEMPLATE_VARS: typeof FORBIDDEN_TEMPLATE_VARS;
  isStopKeyword: typeof isStopKeyword;
  isRenewConsentKeyword: typeof isRenewConsentKeyword;
  escapeHtml: typeof escapeHtml;
  renderTemplate: typeof renderTemplate;
  isInsideQuietHours: typeof isInsideQuietHours;
  evaluateWhatsappWindow: typeof evaluateWhatsappWindow;
  computeRetryDelaySeconds: typeof computeRetryDelaySeconds;
  validateEmailAddress: typeof validateEmailAddress;
  encodeMimeHeaderUtf8: typeof encodeMimeHeaderUtf8;
  buildMultipartEmailMessage: typeof buildMultipartEmailMessage;
  verifyWhatsappWebhookSignature: typeof verifyWhatsappWebhookSignature;
  evaluateBroadcastAudience: typeof evaluateBroadcastAudience;
  maskPhone: typeof maskPhone;
  sha256Hex: typeof sha256Hex;
};
export default commsDomain;
