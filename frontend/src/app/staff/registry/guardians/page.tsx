"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import {
  ConfirmDialog,
  FormField,
  InlineNotice,
  PageHeader,
  StatePanel,
  StatusPill,
} from "@/components/office/OfficePrimitives";
import {
  GUARDIAN_SCOPE_LABELS,
  formatIndiaDate,
  humanizeApiError,
  pickText,
} from "@/lib/i18n/school-labels";

interface GuardianRow {
  id: string;
  full_name: string;
  relationship_hint: string | null;
  phone_candidate: string | null;
  email_candidate: string | null;
  verification_status: string;
}

interface LinkRow {
  id: string;
  guardian_id: string;
  student_id: string;
  relationship: string;
  scopes: string[];
  starts_at: string;
  ends_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  student: { admission_no: string; full_name: string } | null;
  guardian: { full_name: string; verification_status: string } | null;
}

export default function GuardiansPage() {
  const { locale, t } = useOfficeLocale();
  const [guardians, setGuardians] = useState<GuardianRow[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string; mfa?: boolean } | null>(null);

  const [pendingRevoke, setPendingRevoke] = useState<LinkRow | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch("/api/v1/registry/guardians", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        guardians?: GuardianRow[];
        links?: LinkRow[];
      } | null;
      if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !json?.success) {
        setErrState({ kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        return;
      }
      setGuardians(json.guardians ?? []);
      setLinks(json.links ?? []);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmRevoke = async () => {
    if (!pendingRevoke || revokeReason.trim().length < 3) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/registry/students/${pendingRevoke.student_id}/guardians`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          link_id: pendingRevoke.id,
          reason: revokeReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; code?: string } | null;
      if (!res.ok || !json?.success) {
        setNotice({
          tone: "bad",
          text: humanizeApiError(json?.code, locale),
          mfa: json?.code === "MFA_AAL2_REQUIRED",
        });
        return;
      }
      setNotice({ tone: "good", text: t("Access ended immediately for this adult and child.", "इस अभिभावक की बच्चे के रिकॉर्ड तक पहुँच तुरंत बंद कर दी गई है।") });
      load();
    } finally {
      setBusy(false);
      setPendingRevoke(null);
      setRevokeReason("");
    }
  };

  if (loading) return <StatePanel kind="loading" title={t("Loading parent and guardian records…", "अभिभावक रिकॉर्ड लोड हो रहे हैं…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Parents & guardians", "माता-पिता व अभिभावक")} backHref="/staff/registry" backLabel={t("Students", "छात्र")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/staff/registry/guardians" supportRef={errState.ref} onRetry={load} />
      </div>
    );
  }

  const waiting = guardians.filter((g) => g.verification_status !== "verified");
  const verifiedAdults = guardians.filter((g) => g.verification_status === "verified");
  const activeLinks = links.filter((l) => !l.revoked_at);
  const endedLinks = links.filter((l) => Boolean(l.revoked_at));

  return (
    <div className="space-y-8 pb-12">
      <PageHeader
        title={t("Parents & guardians", "माता-पिता व अभिभावक")}
        description={t(
          "A matching phone number, email, or surname never grants access on its own. Office staff must verify each adult and choose which child information they can see.",
          "समान फ़ोन नंबर, ईमेल या उपनाम से कभी पहुँच नहीं मिलती। कार्यालय को हर संबंध की अलग से पुष्टि करनी होती है।"
        )}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
        action={
          <button type="button" onClick={load} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]">
            <RefreshCw size={15} aria-hidden="true" />
            {t("Refresh", "ताज़ा करें")}
          </button>
        }
      />

      {notice && (
        <InlineNotice tone={notice.tone}>
          <span>{notice.text}</span>
          {notice.mfa && (
            <Link href="/auth/mfa?next=/staff/registry/guardians" className="ml-2 underline font-semibold">
              {t("Verify now", "अभी सत्यापित करें")}
            </Link>
          )}
        </InlineNotice>
      )}

      {/* 1. Waiting for checks */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold text-[#183451]">
          {t("Contacts waiting for checks", "जाँच की प्रतीक्षा में संपर्क")} ({waiting.length})
        </h2>
        {waiting.length === 0 ? (
          <StatePanel kind="empty" title={t("No contacts waiting for checks", "कोई संपर्क जाँच की प्रतीक्षा में नहीं")} message={t("Unverified parent contacts entered during student admission will appear here.", "प्रवेश के समय दर्ज असत्यापित संपर्क यहाँ दिखेंगे।")} />
        ) : (
          <ul className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {waiting.map((g) => (
              <li key={g.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[16px] font-semibold text-[#172B40]">{g.full_name}</p>
                  <p className="text-[14px] text-[#475569]">
                    {g.relationship_hint || t("Relationship not confirmed", "संबंध असत्यापित")}
                    {g.phone_candidate ? ` · ${g.phone_candidate}` : ""}
                  </p>
                </div>
                <StatusPill tone="warn" label={t("No access yet", "अभी कोई पहुँच नहीं")} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Verified adults & active child access */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold text-[#183451]">
          {t("Active parent access", "सक्रिय अभिभावक पहुँच")} ({activeLinks.length})
        </h2>
        {activeLinks.length === 0 ? (
          <StatePanel kind="empty" title={t("No active parent access links", "कोई सक्रिय अभिभावक पहुँच नहीं")} message={t("Once verified, each adult and the exact child areas they can view appear here.", "सत्यापन के बाद अनुमत बच्चे व जानकारी यहाँ दिखेगी।")} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {activeLinks.map((l) => (
              <div key={l.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-[16px] font-semibold text-[#172B40]">
                    {l.guardian?.full_name || t("Verified adult", "सत्यापित अभिभावक")} ({l.relationship})
                    {" → "}
                    <Link href={`/staff/registry/${l.student_id}`} className="text-[#183451] hover:underline">
                      {l.student ? `${l.student.full_name} (${l.student.admission_no})` : t("Student record", "छात्र रिकॉर्ड")}
                    </Link>
                  </p>
                  <p className="text-[14px] text-[#475569]">
                    {t("Can view", "क्या देख सकते हैं")}:{" "}
                    {l.scopes.map((sc) => (GUARDIAN_SCOPE_LABELS[sc] ? pickText(locale, GUARDIAN_SCOPE_LABELS[sc]) : sc)).join(", ") || "—"}
                  </p>
                  <p className="text-[13px] text-[#64748B]">
                    {t("Active from", "सक्रिय तिथि")} {formatIndiaDate(l.starts_at, locale)}
                    {l.ends_at ? ` ${t("until", "से")} ${formatIndiaDate(l.ends_at, locale)}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setPendingRevoke(l); setRevokeReason(""); }}
                  className="min-h-[44px] shrink-0 rounded-xl border border-red-300 bg-white px-4 text-[14px] font-semibold text-red-800 hover:bg-red-50"
                >
                  {t("End access", "पहुँच समाप्त करें")}
                </button>
              </div>
            ))}
          </div>
        )}

        {verifiedAdults.length > 0 && (
          <p className="text-[13px] text-[#475569]">
            {t(`${verifiedAdults.length} verified adult profile(s) on file.`, `फ़ाइल पर ${verifiedAdults.length} सत्यापित अभिभावक।`)}
          </p>
        )}
      </section>

      {/* 3. Ended access */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold text-[#183451]">
          {t("Ended access history", "समाप्त पहुँच इतिहास")} ({endedLinks.length})
        </h2>
        {endedLinks.length === 0 ? (
          <p className="text-[14px] text-[#475569]">{t("No ended parent relationships recorded.", "कोई समाप्त अभिभावक संबंध दर्ज नहीं है।")}</p>
        ) : (
          <ul className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {endedLinks.map((l) => (
              <li key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[14px]">
                <div>
                  <p className="font-semibold text-[#172B40]">
                    {l.guardian?.full_name || t("Adult", "अभिभावक")} ({l.relationship}) → {l.student?.full_name || t("Student", "छात्र")}
                  </p>
                  <p className="text-[#475569]">
                    {t("Ended", "समाप्त")}: {formatIndiaDate(l.revoked_at, locale)}
                    {l.revoke_reason ? ` · ${l.revoke_reason}` : ""}
                  </p>
                </div>
                <StatusPill tone="neutral" label={t("Ended", "समाप्त")} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Per-relationship removal dialog */}
      <ConfirmDialog
        open={pendingRevoke !== null}
        title={t("End this parent's access?", "इस अभिभावक की पहुँच समाप्त करें?")}
        description={
          pendingRevoke
            ? t(
                `${pendingRevoke.guardian?.full_name || "This adult"} will immediately stop seeing ${pendingRevoke.student?.full_name || "this student"}'s records.`,
                `${pendingRevoke.guardian?.full_name || "यह अभिभावक"} अब ${pendingRevoke.student?.full_name || "इस छात्र"} के रिकॉर्ड नहीं देख पाएँगे।`
              )
            : ""
        }
        confirmLabel={t("End access now", "पहुँच बंद करें")}
        destructive
        busy={busy || revokeReason.trim().length < 3}
        onCancel={() => { setPendingRevoke(null); setRevokeReason(""); }}
        onConfirm={confirmRevoke}
      >
        <FormField id="revoke-reason-input" label={t("Reason for ending access", "पहुँच बंद करने का कारण")} required>
          <input
            id="revoke-reason-input"
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            placeholder={t("For example, custody update or family request", "जैसे अभिभावक अनुरोध या रिकॉर्ड सुधार")}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-[15px] text-[#172B40]"
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
