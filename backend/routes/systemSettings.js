const express = require('express');
const router = express.Router();
const prisma = require('../db');
const auth = require('../middleware/auth');
const { requireRole } = require('../middleware/roleAuth');

// Neutral defaults until school owner confirms official address/affiliation/principal in DB
const DEFAULTS = {
    id: 1,
    schoolName: 'SKP Sainik Public School',
    registrationNo: '',
    primaryEmail: '',
    phone: '',
    address: 'Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509',
    website: 'https://skpsps.in',
    principalName: '',
    established: '',
    affiliation: 'CBSE',
    notifyAdmission: false,
    notifyFeePayment: false,
    notifyNewTeacher: false,
    notifySystemAlerts: false,
    emailDigestFreq: 'Never',
    twoFactorAuth: false,
    ipWhitelisting: false,
    sessionTimeout: 60,
    allowedIPs: '',
    primaryColor: '#183451',
    accentColor: '#d4af37',
    logoUrl: '',
    faviconUrl: '',
    schoolTagline: '',
};

// GET — public (used by frontend homepage etc.)
router.get('/', async (req, res) => {
    try {
        let s = await prisma.systemSetting.findUnique({ where: { id: 1 } });
        res.json({ success: true, data: s || DEFAULTS });
    } catch (err) {
        console.error('[SystemSettings] GET:', err.message);
        res.json({ success: true, data: DEFAULTS });
    }
});

// PUT — admin only
router.put('/', auth, requireRole('admin'), async (req, res) => {
    try {
        const {
            schoolName, registrationNo, primaryEmail, phone, address,
            website, principalName, established, affiliation,
            notifyAdmission, notifyFeePayment, notifyNewTeacher, notifySystemAlerts, emailDigestFreq,
            twoFactorAuth, ipWhitelisting, sessionTimeout, allowedIPs,
            primaryColor, accentColor, logoUrl, faviconUrl, schoolTagline,
        } = req.body;

        const data = {
            schoolName, registrationNo, primaryEmail, phone, address,
            website, principalName, established, affiliation,
            notifyAdmission: Boolean(notifyAdmission),
            notifyFeePayment: Boolean(notifyFeePayment),
            notifyNewTeacher: Boolean(notifyNewTeacher),
            notifySystemAlerts: Boolean(notifySystemAlerts),
            emailDigestFreq,
            twoFactorAuth: Boolean(twoFactorAuth),
            ipWhitelisting: Boolean(ipWhitelisting),
            sessionTimeout: parseInt(sessionTimeout) || 60,
            allowedIPs: allowedIPs || '',
            primaryColor, accentColor, logoUrl, faviconUrl, schoolTagline,
        };

        const settings = await prisma.systemSetting.upsert({
            where: { id: 1 },
            update: data,
            create: { id: 1, ...data },
        });

        res.json({ success: true, data: settings });
    } catch (err) {
        console.error('[SystemSettings] PUT:', err.message);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
