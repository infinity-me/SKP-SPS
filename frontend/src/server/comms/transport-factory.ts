import commsDomain from "../../../../packages/domain/src/comms.js";
import type { AnyDb } from "./db";
import { WorkersSmtpAdapter, type EmailTransportAdapter, type SmtpConnectFn } from "./smtp-adapter";
import {
  createOfficialWhatsappSender,
  mapApprovedWhatsappTemplate,
  type OfficialWhatsappConfig,
  type WhatsappSendInput,
  type WhatsappSendOutcome,
  type WhatsappSenderFn,
} from "./whatsapp-sender";

export {
  createOfficialWhatsappSender,
  mapApprovedWhatsappTemplate,
  type OfficialWhatsappConfig,
  type WhatsappSendInput,
  type WhatsappSendOutcome,
  type WhatsappSenderFn,
};

const { sha256Hex, validateEmailAddress } = commsDomain;

/**
 * Resolves the authoritative contact email strictly from server-verified profile/guardian/auth records,
 * and ensures the latest consent record permits delivery on that channel.
 * Hash is used strictly for matching against `channel_suppressions` and `notification_consents` — never as a destination!
 */
export async function resolveAuthorisedEmail(
  admin: AnyDb,
  schoolId: string,
  recipientProfileId: string,
  expectedHash?: string | null
): Promise<string | null> {
  const { data: prof } = await admin
    .from("profiles")
    .select("id, auth_user_id, email, status")
    .eq("id", recipientProfileId)
    .maybeSingle();

  if (!prof || prof.status !== "active") return null;
  let email: string | null = typeof prof.email === "string" && validateEmailAddress(prof.email) ? prof.email : null;

  if (!email && prof.auth_user_id && admin.auth?.admin?.getUserById) {
    const authRes = await admin.auth.admin.getUserById(prof.auth_user_id).catch(() => null);
    const candidate = authRes?.data?.user?.email ?? null;
    if (candidate && validateEmailAddress(candidate)) email = candidate;
  }
  if (!email) return null;

  const computedHash = await sha256Hex(`email:${email.toLowerCase()}`);
  if (expectedHash && expectedHash !== computedHash) return null;

  // Verify no active suppression exists for the resolved destination hash
  const { data: sup } = await admin
    .from("channel_suppressions")
    .select("id")
    .eq("school_id", schoolId)
    .eq("channel", "email")
    .eq("destination_hash", computedHash)
    .eq("active", true)
    .limit(1)
    .maybeSingle();
  if (sup) return null;

  return email;
}

export async function resolveAuthorisedWhatsappPhone(
  admin: AnyDb,
  schoolId: string,
  recipientProfileId: string,
  expectedHash?: string | null
): Promise<string | null> {
  const { data: prof } = await admin
    .from("profiles")
    .select("id, phone, status")
    .eq("id", recipientProfileId)
    .maybeSingle();

  if (!prof || prof.status !== "active") return null;
  const rawPhone = typeof prof.phone === "string" ? prof.phone.replace(/[^\d+]/g, "") : "";
  if (!/^\+?\d{10,15}$/.test(rawPhone)) return null;

  const computedHash = await sha256Hex(`wa:${rawPhone.replace(/^\+/, "")}`);
  if (expectedHash && expectedHash !== computedHash) return null;

  const { data: sup } = await admin
    .from("channel_suppressions")
    .select("id")
    .eq("school_id", schoolId)
    .eq("channel", "whatsapp")
    .eq("destination_hash", computedHash)
    .eq("active", true)
    .limit(1)
    .maybeSingle();
  if (sup) return null;

  const { data: latestConsent } = await admin
    .from("notification_consents")
    .select("consented")
    .eq("school_id", schoolId)
    .eq("contact_hash", computedHash)
    .eq("channel", "whatsapp")
    .order("recorded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestConsent && latestConsent.consented === false) return null;

  return rawPhone;
}

export interface EffectivePolicyFlags {
  smtpAllowed: boolean;
  whatsappAllowed: boolean;
  smtpSenderLabel?: string | null;
  smtpReplyDepartment?: string | null;
}

/**
 * Server-only transport factory wired into `POST /api/v1/internal/outbox/process`.
 * Returns `null` adapters whenever ANY kill switch or credential is absent.
 * Public HTTP requests can NEVER supply test overrides!
 */
export function createOutboxTransportDependencies(
  admin: AnyDb,
  schoolId: string,
  policy: EffectivePolicyFlags,
  injected?: { smtpConnect?: SmtpConnectFn; whatsappFetch?: typeof fetch }
): {
  emailAdapter: EmailTransportAdapter | null;
  whatsappSender: WhatsappSenderFn | null;
  resolveEmail: (profileId: string, expectedHash?: string | null) => Promise<string | null>;
  resolveWhatsappPhone: (profileId: string, expectedHash?: string | null) => Promise<string | null>;
} {
  const emailAdapter: EmailTransportAdapter | null =
    policy.smtpAllowed && process.env.SMTP_HOST && process.env.SMTP_FROM
      ? new WorkersSmtpAdapter(
          {
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: Number(process.env.SMTP_PORT || 587) === 465,
            from: process.env.SMTP_FROM,
            replyTo: process.env.SMTP_REPLY_TO || undefined,
            username: process.env.SMTP_USER || undefined,
            password: process.env.SMTP_PASS || undefined,
          },
          injected?.smtpConnect
        )
      : null;

  const whatsappSender: WhatsappSenderFn | null =
    policy.whatsappAllowed && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN
      ? createOfficialWhatsappSender({
          phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
          businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "",
          accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
          fetchImpl: injected?.whatsappFetch,
        })
      : null;

  return {
    emailAdapter,
    whatsappSender,
    resolveEmail: (profileId, expectedHash) => resolveAuthorisedEmail(admin, schoolId, profileId, expectedHash),
    resolveWhatsappPhone: (profileId, expectedHash) => resolveAuthorisedWhatsappPhone(admin, schoolId, profileId, expectedHash),
  };
}
