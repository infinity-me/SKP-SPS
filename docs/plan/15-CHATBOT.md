# 15 · Deterministic school chatbot

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [05-PUBLIC-WEBSITE](05-PUBLIC-WEBSITE.md) · [06-ADMIN-CMS](06-ADMIN-CMS.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

## Routing contract

Define a shared respond function taking bounded text, locale, channel, server-resolved context and short-lived menu state. Return intent, locale, safe text, approved action link, source revision and optional handoff ID. Store approved answers by intent and locale. Disallow script execution and rendering of untrusted HTML. No remote inference or conversation training.

| Query | Expected behaviour |
|---|---|
| Kal school khula hai? | Interpret tomorrow in school timezone, check approved calendar, mention exact date or say unconfirmed. |
| Class X ki fees? | Confirm session, return published fee schedule and link. |
| Meri fees? | Public or WhatsApp sends secure login link. Family app checks scope before displaying status. |
| परीक्षा कब है? | Ask class and term, use published timetable. |
| Bus stop near home | Offer route enquiry without collecting a home address in public chat. |
| Talk to office | Show approved contact or create a tracked handoff with consent. |

Build fixture cases for each intent in three languages, priority overrides, ambiguous input and no match. Track unresolved categories without storing raw sensitive messages. A missing answer should say that confirmation is needed and offer an official route. Require editorial approval before changes reach either channel.

## 11. Phase 6 • School-owned chatbot, email and WhatsApp

Build the in-app inbox and durable event outbox in phase 1. Add admission acknowledgements and payment events with those modules. Complete automation here.

### Local chatbot

Reuse existing multilingual terms and BotRule content after review. Engine runs inside school code. Inputs are bounded message, language, menu state and verified session scope. Normalize Unicode, Hindi digits, case, punctuation and common Hinglish spellings. Match exact menu, reviewed phrase and word-boundary rules, then weighted aliases and bounded FAQ search. Avoid substring mistakes such as hi inside another word. Ask a clarifying question on close scores. Fall back to the relevant page or office contact when confidence is low. Never invent facts.

Use structured intents for timings, admissions, eligibility, transport coverage, fee schedules, holiday, exams, events, facilities, contact, uniform, careers, stationery and help. Return approved published data with source link and freshness. Public FAQ rules can never override identity checks. For private questions use an authorised server handler or secure portal link. No free-form SQL, personal-context prompt, raw chat export, arbitrary URL fetch or automatic edits to records. Keep short-lived state, redact identifiers and offer human handoff.

Admin manages draft, priority, aliases, language, answer, related source, effective dates, preview, approval, version history and unresolved query categories. Build at least 60 synthetic test cases across English, Hindi and Hinglish, including “kal chhutti hai?”, “मेरी फीस जमा हुई?”, ambiguous classes, spelling variants, expired facts and a request for another student’s records. Use trusted school calendar and local date. Missing calendar data must not imply the school is open.
