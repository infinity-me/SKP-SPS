const express = require('express');
const router = express.Router();
const prisma = require('../db');
const auth = require('../middleware/auth');
const { requireRole } = require('../middleware/roleAuth');

// Neutral defaults until school owner confirms official address/contacts in DB
const DEFAULTS = {
    id: 1,
    schoolFullName: 'SKP Sainik Public School, Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509',
    founded: '',
    affiliation: 'CBSE',
    principal: '',
    phone: '',
    email: '',
    admissionInfo: '',
    admissionPage: '/admission',
    customSystemNote: '',
    botPersonality: 'Deterministic official school assistant (no external AI).',
};

// GET chatbot settings (public — used by chat.js too)
router.get('/', async (req, res) => {
    try {
        let settings = await prisma.chatbotSetting.findUnique({ where: { id: 1 } });
        if (!settings) {
            // Return defaults without writing to DB yet
            settings = DEFAULTS;
        }
        res.json({ success: true, data: settings });
    } catch (err) {
        console.error('[ChatbotSettings] GET error:', err.message);
        res.json({ success: true, data: DEFAULTS });
    }
});

// PUT chatbot settings (admin only)
router.put('/', auth, requireRole('admin'), async (req, res) => {
    try {
        const {
            schoolFullName, founded, affiliation, principal,
            phone, email, admissionInfo, admissionPage,
            customSystemNote, botPersonality
        } = req.body;

        const settings = await prisma.chatbotSetting.upsert({
            where: { id: 1 },
            update: {
                schoolFullName, founded, affiliation, principal,
                phone, email, admissionInfo, admissionPage,
                customSystemNote, botPersonality
            },
            create: {
                id: 1,
                schoolFullName: schoolFullName || DEFAULTS.schoolFullName,
                founded: founded || DEFAULTS.founded,
                affiliation: affiliation || DEFAULTS.affiliation,
                principal: principal || DEFAULTS.principal,
                phone: phone || DEFAULTS.phone,
                email: email || DEFAULTS.email,
                admissionInfo: admissionInfo || DEFAULTS.admissionInfo,
                admissionPage: admissionPage || DEFAULTS.admissionPage,
                customSystemNote: customSystemNote || '',
                botPersonality: botPersonality || DEFAULTS.botPersonality,
            }
        });
        res.json({ success: true, data: settings });
    } catch (err) {
        console.error('[ChatbotSettings] PUT error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
