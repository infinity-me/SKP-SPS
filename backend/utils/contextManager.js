const prisma = require('../db');

/**
 * Loads PUBLISHED-ONLY school context for the deterministic local chatbot.
 * - Never includes personal student, fee balance, attendance, result, or staff records.
 * - Returns calendarEvents: null if unavailable so the bot never invents open/closed status.
 */
async function getPublicBotContext() {
    const context = {
        contact: null,
        admissionInfo: null,
        sessionLabel: null,
        timings: null,
        calendarEvents: null,
        notices: [],
        feeStructures: [],
        botRules: [],
    };

    const [
        sysRes,
        chatRes,
        admRes,
        noticesRes,
        eventsRes,
        feesRes,
        rulesRes,
    ] = await Promise.allSettled([
        prisma.systemSetting.findUnique({ where: { id: 1 } }),
        prisma.chatbotSetting.findUnique({ where: { id: 1 } }),
        prisma.admissionSetting.findUnique({ where: { id: 1 } }),
        prisma.notice.findMany({
            where: { isActive: true },
            take: 5,
            orderBy: { createdAt: 'desc' },
            select: { message: true },
        }),
        prisma.calendarEvent.findMany({
            orderBy: { date: 'asc' },
            select: { title: true, date: true, type: true },
        }),
        prisma.feeStructure.findMany({
            orderBy: { className: 'asc' },
            select: { className: true, feeType: true, amount: true },
        }),
        prisma.botRule.findMany({
            where: { isActive: true },
            orderBy: { createdAt: 'desc' },
            select: { id: true, trigger: true, response: true, isActive: true },
        }),
    ]);

    const sys = sysRes.status === 'fulfilled' ? sysRes.value : null;
    const chat = chatRes.status === 'fulfilled' ? chatRes.value : null;
    const adm = admRes.status === 'fulfilled' ? admRes.value : null;

    if (sys || chat) {
        context.contact = {
            schoolName: sys?.schoolName || chat?.schoolFullName || 'SKP Sainik Public School',
            phone: sys?.phone || chat?.phone || undefined,
            email: sys?.primaryEmail || chat?.email || undefined,
            address: sys?.address || undefined,
        };
    }

    if (adm) {
        context.admissionInfo = adm.isOpen
            ? `${adm.bannerText}${adm.lastDateText ? ` (${adm.lastDateText})` : ''}`
            : 'Admissions are currently closed. Please check the Admissions page for updates.';
        context.sessionLabel = adm.bannerText;
    } else if (chat?.admissionInfo) {
        context.admissionInfo = chat.admissionInfo;
    }

    if (noticesRes.status === 'fulfilled' && Array.isArray(noticesRes.value)) {
        context.notices = noticesRes.value;
    }

    // Crucial: leave calendarEvents as null if DB query rejected (never fake empty/open!)
    if (eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value)) {
        context.calendarEvents = eventsRes.value;
    }

    if (feesRes.status === 'fulfilled' && Array.isArray(feesRes.value)) {
        context.feeStructures = feesRes.value;
    }

    if (rulesRes.status === 'fulfilled' && Array.isArray(rulesRes.value)) {
        context.botRules = rulesRes.value;
    }

    return context;
}

module.exports = { getPublicBotContext };
