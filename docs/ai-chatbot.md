# AI Chatbot Pipeline

The floating assistant widget ([`frontend/src/components/ChatWidget.tsx`](../frontend/src/components/ChatWidget.tsx)) is powered by a **hybrid rule + intent + live-context + Groq LLM backend** rather than a raw prompt wrapper.

> **Important correction from older docs:** Although `@google/generative-ai` remains installed in `backend/package.json` alongside legacy diagnostic scripts (`test-gemini-*.js`), the **active production chatbot** runs on **Groq API (`llama-3.1-8b-instant`)**.

## End-to-End Request Flow

```mermaid
flowchart TD
    A["ChatWidget POST /api/chat\n{ message, history (last 10) }"] --> B{"Step 1: Active BotRule\nsubstring match in DB?"}
    B -->|"Match"| R1["Return rule.response immediately"]
    B -->|"No match"| C["Step 2: detectIntent(message)\n(English / Hindi / Hinglish)"]
    C --> D["Step 3: Fetch in parallel\ngetChatContext(userId) + getChatbotSettings()"]
    D --> E{"Step 4: Fast-track intent?\n(GREETING on msg 1,\nCONTACT/ADMISSION if history < 3)"}
    E -->|"Yes"| R2["Return instant templated reply"]
    E -->|"No"| F["Step 5: Groq llama-3.1-8b-instant\nSystem prompt + live DB context\n+ last 6 history msgs + focusHint"]
    F --> R3["Return trimmed plain-text reply\n(no markdown, <= ~120 words)"]
    F -->|"Error"| R4["Friendly 500 fallback message\nwith school phone number"]
```

## Source Modules

| File | Responsibility |
| :--- | :--- |
| [`backend/routes/chat.js`](../backend/routes/chat.js) | Main `POST /api/chat` orchestration, optional JWT parsing (`getUserIdFromToken`), fast-track replies, Groq API call (`https://api.groq.com/openai/v1/chat/completions`) |
| [`backend/utils/intentMatcher.js`](../backend/utils/intentMatcher.js) | Regex intent classifier supporting English, Hindi (Devanagari), and Hinglish keywords |
| [`backend/utils/contextManager.js`](../backend/utils/contextManager.js) | Queries live PostgreSQL data for both public context and authenticated personal context |
| [`backend/routes/botRule.js`](../backend/routes/botRule.js) | Admin CRUD endpoints for `BotRule` keyword overrides (`/api/bot-rules`) |
| [`backend/routes/chatbotSettings.js`](../backend/routes/chatbotSettings.js) | Admin CRUD for singleton `ChatbotSetting` (`/api/chatbot-settings`) |
| [`backend/scratch/seedBotRules.js`](../backend/scratch/seedBotRules.js) | Seed script with 5 sample rules (uniform, timings, hostel, NCC, vacation) |
| [`backend/scratch/testGroq.js`](../backend/scratch/testGroq.js) | Minimal CLI check verifying `GROQ_API_KEY` connectivity |
| [`frontend/src/components/ChatWidget.tsx`](../frontend/src/components/ChatWidget.tsx) | Floating bottom-right chat UI with Framer Motion animations, typing indicator, reset button, and plain-text newline rendering |
| [`frontend/src/app/admin/bot-rules/page.tsx`](../frontend/src/app/admin/bot-rules/page.tsx) | Two-tab admin UI: **Bot Rules** (CRUD + active toggle + search) and **AI Settings** (school facts, personality, custom prompt note) |

## Detailed Stage Breakdown

### 1. Admin Keyword Rules (`BotRule`)
Active rules (`isActive: true`) are queried from PostgreSQL. Each rule's `trigger` is split on commas (lowercased and trimmed). If the incoming message contains any trigger substring, that rule's `response` is returned immediately — **admin overrides always beat the LLM**.

### 2. Bilingual Intent Detection (`intentMatcher.js`)
Detects 8 active intents: `GREETING`, `FEES`, `NOTICES`, `EVENTS`, `RESULTS`, `ADMISSION`, `CONTACT`, `ABOUT` (plus `HELP` constant defined without patterns).
- Supports **English, Hinglish** (e.g., `shulk`, `chutti`, `sangpark`, `school ki jankari`), and **Hindi** (e.g., `फीस`, `सूचना`, `छुट्टी`, `परिणाम`, `दाखिला`, `संपर्क`).
- **Short-query guard:** Messages longer than `60` characters or starting with question words (`what`, `how`, `why`, `kaise`, `kyun`, `kab`, `batao`, etc.) return `null` so complex questions always go straight to the LLM.
- `AI_PREFERRED_INTENTS` (`FEES`, `RESULTS`, `NOTICES`, `EVENTS`) is exported for reference; in `chat.js`, these intents automatically pass to Groq with a `focusHint`.

### 3. Live Database Context (`contextManager.js`)
Fetched concurrently with `getChatbotSettings()`:
- **Public context:**
  - Latest 5 active `Notice` messages
  - Next 6 upcoming `CalendarEvent` entries (`date >= now`)
  - All `FeeStructure` rows grouped by `className`
- **Personal context (when a valid JWT is sent):**
  - **Student:** name, class/section, admission number, pending `Fee` list, summary of last 10 `Attendance` records, up to 5 `Result` rows
  - **Teacher:** `staffId`, `designation`, `subject`

### 4. Fast-Track Replies
Avoids unnecessary LLM latency on trivial messages:
- `GREETING`: Only when `history` is missing or has length `<= 1`
- `CONTACT`: Only when `history.length < 3`
- `ADMISSION`: Only when `history.length < 3`

### 5. Groq LLM Call Parameters
- **Model:** `llama-3.1-8b-instant`
- **Parameters:** `temperature: 0.5`, `max_tokens: 512`, `top_p: 0.9`, `timeout: 15000` ms
- **History window:** Last **6** messages sent to Groq (the widget sends its last **10**)
- **Prompt constraints:**
  - Reply in the same language as the user (English / Hindi / Hinglish)
  - Plain text only (no markdown `**`, `##`, or hyphen bullets)
  - Concise (`< 120` words unless detail is needed)
  - Never fabricate missing facts — instruct user to contact the school office
  - Injects `settings.botPersonality`, `settings.customSystemNote`, `focusHint`, live DB context, and quick facts

## Environment Variable & Legacy Gemini Files

- Required in `backend/.env`: **`GROQ_API_KEY`**.
- Legacy Gemini scripts retained in `backend/` (not imported by the server): `test-gemini-models.js`, `test-gemini-trimmed.js`, `test-api-matrix.js`, `test-fetch.js`, `test-local-endpoint.js`. They read `GEMINI_API_KEY`.
