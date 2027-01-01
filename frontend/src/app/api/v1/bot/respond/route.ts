import { NextRequest, NextResponse } from "next/server";
import schoolBot from "../../../../../../../packages/school-bot/src/index.js";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import {
  fetchApprovedBotRules,
  fetchPublicSchool,
  fetchPublishedCalendar,
  fetchPublishedFeeStructuresForBot,
  fetchPublishedNotices,
} from "@/lib/public-data";
import { CONFIRMED_SCHOOL_INFO, getSchoolTodayIso } from "@/lib/school";
import { isInformationalPreviewMode, isPreviewAllowedHref } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

const { respond, MAX_MESSAGE_LENGTH, getSchoolDateParts } = schoolBot;
const { createRequestId, errorEnvelope } = contracts;

const MAX_BODY_BYTES = 4096;

/**
 * Deterministic public school chatbot endpoint (`POST /api/v1/bot/respond`).
 * - Zero external AI / LLM dependencies (no Gemini, Groq, OpenAI, embeddings).
 * - Public channel ONLY: ignores any supplied userId, role, channel, or context override.
 * - Reads inclusive overlapping IST date range (`starts_on <= to AND ends_on >= from`) so
 *   dates beyond the first 50 rows of a year AND multi-day holidays work accurately.
 * - Preserves integer paise fee values, session labels, frequencies, and approved action labels.
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  try {
    const ct = request.headers.get("content-type") || "";
    if (!ct.toLowerCase().includes("application/json")) {
      return NextResponse.json(
        errorEnvelope({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Send a JSON request.", requestId }),
        { status: 415, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
      );
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        errorEnvelope({ code: "PAYLOAD_TOO_LARGE", message: "Request is too large.", requestId }),
        { status: 413, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
      );
    }

    let rawBody: unknown = null;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      rawBody = null;
    }
    const body =
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : null;
    const message = body?.message;
    const locale =
      body?.locale === "en" || body?.locale === "hi" || body?.locale === "hinglish"
        ? body.locale
        : undefined;
    const menuState =
      body?.menuState && typeof body.menuState === "object" && !Array.isArray(body.menuState)
        ? (body.menuState as Record<string, unknown>)
        : null;

    if (typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        errorEnvelope({ code: "MESSAGE_REQUIRED", message: "Please type a message.", requestId }),
        { status: 422, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
      );
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        errorEnvelope({
          code: "MESSAGE_TOO_LONG",
          message: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
          requestId,
        }),
        { status: 422, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
      );
    }

    const now = new Date();
    const fromIso = getSchoolDateParts(now, -2).iso;
    const toIso = getSchoolDateParts(now, 30).iso;
    const supabase = createSupabasePublicClient();

    const [schoolRes, noticesRes, calendarRes, feeStructures, botRules] = await Promise.all([
      fetchPublicSchool(supabase),
      fetchPublishedNotices(supabase, { limit: 5 }),
      fetchPublishedCalendar(supabase, { from: fromIso, to: toIso, limit: 100 }),
      fetchPublishedFeeStructuresForBot(supabase),
      fetchApprovedBotRules(supabase),
    ]);

    // T14: treat unavailable OR empty published calendar as null so bot never invents opening status!
    const calendarEvents =
      calendarRes.available && calendarRes.items.length > 0
        ? calendarRes.items.map((e) => ({
            title: e.title,
            date: e.startsOn,
            startsOn: e.startsOn,
            endsOn: e.endsOn,
            type: e.isSchoolClosed ? "holiday" : e.type,
            isSchoolClosed: Boolean(e.isSchoolClosed),
          }))
        : null;

    const result = respond({
      message,
      locale,
      channel: "public", // Hard-locked: NEVER trust client-supplied channel/role/userId!
      context: {
        contact: {
          schoolName: schoolRes.school.schoolName || CONFIRMED_SCHOOL_INFO.schoolName,
          address: schoolRes.school.formattedAddress || CONFIRMED_SCHOOL_INFO.formattedAddress,
          phone: schoolRes.school.phone ?? undefined,
          email: schoolRes.school.email ?? undefined,
        },
        sessionLabel: schoolRes.school.academicSession,
        timings: schoolRes.school.officeHours,
        calendarEvents,
        notices: noticesRes.items.map((n) => ({ title: n.title, message: n.body })),
        feeStructures,
        botRules: botRules.map((r) => ({
          ...r,
          locale: (r.locale === "en" || r.locale === "hi" || r.locale === "hinglish" || r.locale === "all" || r.locale === "bilingual" ? r.locale : "all"),
        })),
      },
      menuState,
      now,
    });

    const previewMode = isInformationalPreviewMode();

    // Record aggregate-only unresolved metrics (ZERO raw queries, ZERO PII!)
    // Strictly skipped in read-only informational preview mode (zero DB writes!).
    if (
      !previewMode &&
      (["fallback", "clarify", "private_redirect", "privacy_denied"].includes(result.intent) ||
        (result.intent === "holiday" && result.sourceRevision === null) ||
        (result.intent === "fee_schedule" && result.sourceRevision === null))
    ) {
      try {
        const admin = createPhase3AdminClient();
        if (admin) {
          const { data: sch } = await admin.from("schools").select("id").limit(1).maybeSingle();
          if (sch?.id) {
            const outcome =
              result.intent === "fallback"
                ? "fallback"
                : result.intent === "clarify"
                ? "clarify"
                : result.intent === "holiday"
                ? "unconfirmed_calendar"
                : result.intent === "fee_schedule"
                ? "unconfirmed_fee"
                : "privacy_redirect";
            const statDate = getSchoolTodayIso();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const db = admin as any;
            const { data: cur } = await db
              .from("bot_unresolved_stats")
              .select("id, hit_count")
              .eq("school_id", sch.id)
              .eq("stat_date", statDate)
              .eq("locale", result.locale)
              .eq("channel", "public")
              .eq("outcome", outcome)
              .eq("category", result.intent)
              .maybeSingle();
            if (cur?.id) {
              await db
                .from("bot_unresolved_stats")
                .update({ hit_count: cur.hit_count + 1, updated_at: new Date().toISOString() })
                .eq("id", cur.id);
            } else {
              await db.from("bot_unresolved_stats").insert({
                school_id: sch.id,
                stat_date: statDate,
                locale: result.locale,
                channel: "public",
                outcome,
                category: result.intent,
                hit_count: 1,
              });
            }
          }
        }
      } catch {
        // Non-blocking aggregate metric write
      }
    }

    const safeActionLink =
      previewMode && !isPreviewAllowedHref(result.actionLink) ? null : result.actionLink;
    const safeActionLabel = safeActionLink ? result.actionLabel : null;

    return NextResponse.json(
      {
        success: true,
        requestId,
        intent: result.intent,
        locale: result.locale,
        reply: result.text,
        actionLink: safeActionLink,
        actionLabel: safeActionLabel,
        sourceRevision: result.sourceRevision,
        handoffSuggested: previewMode ? false : result.handoffSuggested,
        menuState: result.menuState,
        contextStatus: {
          supabaseConfigured: Boolean(supabase),
          schoolPublished: schoolRes.school.publishedRowPresent,
          noticesCount: noticesRes.items.length,
          calendarAvailable: calendarEvents !== null,
          feeItemsCount: feeStructures.length,
          approvedRulesCount: botRules.length,
        },
      },
      { status: 200, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      errorEnvelope({
        code: "BOT_UNAVAILABLE",
        message: "The assistant is temporarily unavailable. Please visit Contact.",
        requestId,
      }),
      { status: 500, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
    );
  }
}
