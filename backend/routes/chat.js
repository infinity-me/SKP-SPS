const express = require('express');
const router = express.Router();
const { respond, MAX_MESSAGE_LENGTH } = require('../../packages/school-bot');
const { getPublicBotContext } = require('../utils/contextManager');

/**
 * Deterministic local school chatbot endpoint.
 * - Zero external AI / LLM calls (Groq, Gemini, OpenAI completely removed).
 * - Never injects personal student/teacher records into public chat.
 * - Missing calendar data explicitly reports unconfirmed status (never guesses open).
 */
router.post('/', async (req, res) => {
    try {
        const { message, locale, menuState } = req.body || {};

        if (typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({
                success: false,
                code: 'MESSAGE_REQUIRED',
                message: 'Please type a message.',
            });
        }

        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(422).json({
                success: false,
                code: 'MESSAGE_TOO_LONG',
                message: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
            });
        }

        // Published-only school context; never queries personal student/teacher records here.
        const context = await getPublicBotContext();

        const result = respond({
            message,
            locale,
            channel: 'public',
            context,
            menuState: menuState && typeof menuState === 'object' ? menuState : null,
            now: new Date(),
        });

        return res.json({
            success: true,
            reply: result.text,
            intent: result.intent,
            locale: result.locale,
            actionLink: result.actionLink,
            sourceRevision: result.sourceRevision,
            handoffSuggested: result.handoffSuggested,
            menuState: result.menuState,
        });
    } catch (err) {
        console.error('[CHAT] Error:', err.message);
        return res.status(500).json({
            success: false,
            code: 'CHAT_UNAVAILABLE',
            message: 'The assistant is temporarily unavailable. Please check the Contact page or call the school office.',
        });
    }
});

module.exports = router;
