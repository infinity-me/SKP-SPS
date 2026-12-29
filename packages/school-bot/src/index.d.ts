export type BotLocale = 'en' | 'hi' | 'hinglish';
export type BotChannel = 'public' | 'family' | 'whatsapp' | 'staff';

export interface BotRuleInput {
  id?: number | string;
  trigger: string;
  response: string;
  actionLink?: string | null;
  actionLabel?: string | null;
  intentKey?: string | null;
  locale?: BotLocale | 'all' | 'bilingual' | null;
  priority?: number;
  isActive?: boolean;
  status?: 'draft' | 'approved' | 'published';
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  revision?: string | null;
}

export interface BotContext {
  contact?: {
    schoolName?: string;
    phone?: string;
    email?: string;
    address?: string;
  } | null;
  admissionInfo?: string | null;
  sessionLabel?: string | null;
  timings?: string | null;
  calendarEvents?: Array<{ title: string; date?: string | Date; startsOn?: string | Date; endsOn?: string | Date; type?: string; isSchoolClosed?: boolean }> | null;
  notices?: Array<{ message?: string; title?: string }> | null;
  feeStructures?: Array<{ className: string; feeType: string; amount?: number; amountPaise?: number; frequency?: string; sessionLabel?: string | null; isOptional?: boolean }> | null;
  botRules?: BotRuleInput[] | null;
  authenticatedPersonalReply?: string | null;
  authenticatedPersonalLink?: string | null;
}

export interface BotResponse {
  intent: string;
  locale: BotLocale;
  text: string;
  actionLink: string | null;
  actionLabel: string | null;
  sourceRevision: string | null;
  handoffId: string | null;
  handoffSuggested: boolean;
  menuState: Record<string, unknown> | null;
}

export function respond(params: {
  message: string;
  locale?: BotLocale;
  channel?: BotChannel;
  context?: BotContext;
  menuState?: Record<string, unknown> | null;
  now?: Date;
}): BotResponse;

export function normalizeMessage(raw: string): string;
export function detectLocale(raw: string, fallbackLocale?: BotLocale): BotLocale;
export function getSchoolDateParts(now?: Date, offsetDays?: number): { iso: string; weekday: string };
export function extractClass(normalized: string): string | null;
export function containsWordOrPhrase(haystack: string, phrase: string): boolean;
export const MAX_MESSAGE_LENGTH: number;
export const SCHOOL_TIMEZONE: string;
export const APPROVED_DESTINATIONS: Readonly<Record<string, { en: string; hinglish: string; hi: string }>>;
export function formatPaiseInr(paise: number): string;
export function resolveAction(link: string | null | undefined, locale: BotLocale, customLabel?: string | null): { actionLink: string | null; actionLabel: string | null };
