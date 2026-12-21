import { NextRequest, NextResponse } from "next/server";
import schoolBot from "../../../../../../../packages/school-bot/src/index.js";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import {
  fetchApprovedBotRules,
  fetchPublicSchool,
  fetchPublishedCalendar,
  fetchPublishedFeeStructuresForBot,
  fetchPublishedNotices,
} from "@/lib/public-data";
import { CONFIRMED_SCHOOL_INFO } from "@/lib/school";

export const dynamic = "force-dynamic";

const { respond, MAX_MESSAGE_LENGTH } = schoolBot;
const { createRequestId, errorEnvelope } = contracts;

/**
 * Cloudflare Workers / Next.js deterministic school chatbot endpoint (/api/v1/bot/respond).
 * - Zero external AI / LLM dependencies (no Gemini, Groq, OpenAI).
 * - Reads ONLY approved/published public Supabase projections (`school_settings_public`,
 *   `notices`, `calendar_events`, `fee_plans`/`fee_plan_items`, `bot_answers`).
 * - Never exposes personal student/fee records on the public channel.
 * - Strict T14 safety: passes `calendarEvents: null` when Supabase is unconfigured,
 *   unreachable, OR has zero published calendar events (never guesses open/closed).
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  try {
    const rawBody = await request.json().catch(() => null);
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
        { status: 422, headers: { "X-Request-Id": requestId } }
      );
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        errorEnvelope({
          code: "MESSAGE_TOO_LONG",
          message: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
          requestId,
        }),
        { status: 422, headers: { "X-Request-Id": requestId } }
      );
    }

    const supabase = createSupabasePublicClient();
    const [schoolRes, noticesRes, calendarRes, feeStructures, botRules] = await Promise.all([
      fetchPublicSchool(supabase),
      fetchPublishedNotices(supabase, { limit: 5 }),
      fetchPublishedCalendar(supabase, { limit: 50 }),
      fetchPublishedFeeStructuresForBot(supabase),
      fetchApprovedBotRules(supabase),
    ]);

    // T14: treat unavailable OR empty published calendar as null so bot never assumes school is open.
    const calendarEvents =
      calendarRes.available && calendarRes.items.length > 0
        ? calendarRes.items.map((e) => ({
            title: e.title,
            date: e.startsOn,
            type: e.isSchoolClosed ? "holiday" : e.type,
          }))
        : null;

    const result = respond({
      message,
      locale,
      channel: "public",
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
        botRules,
      },
      menuState,
      now: new Date(),
    });

    return NextResponse.json(
      {
        success: true,
        requestId,
        intent: result.intent,
        locale: result.locale,
        reply: result.text,
        actionLink: result.actionLink,
        sourceRevision: result.sourceRevision,
        handoffSuggested: result.handoffSuggested,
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
      { status: 500, headers: { "X-Request-Id": requestId } }
    );
  }
}
