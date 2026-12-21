require('dotenv').config();
console.log("JWT_SECRET available:", !!process.env.JWT_SECRET);

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');

const prisma = require('./db');

const fs = require('fs');
const chatRoutes = require('./routes/chat');
const { sendAdmissionAlert, sendTeacherApplicationAlert } = require('./utils/mailer');
const auth = require('./middleware/auth');
const { requireRole } = require('./middleware/roleAuth');
const {
    createRequestId,
    errorEnvelope,
    toSafeUser,
    validateAttendanceBulk,
    ALLOWED_ATTENDANCE_STATUSES,
} = require('../packages/contracts');

const app = express();
const PORT = process.env.PORT || 5000;

// Fail closed in production if JWT_SECRET is missing
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
}

// Correlation ID on every request
app.use((req, res, next) => {
    req.requestId = req.header('X-Request-Id') || createRequestId();
    res.setHeader('X-Request-Id', req.requestId);
    next();
});

// Restricted CORS allowlist (override via ALLOWED_ORIGINS comma-separated list)
const defaultOrigins = ['http://localhost:3000', 'http://localhost:3001'];
if (process.env.FRONTEND_URL) defaultOrigins.push(process.env.FRONTEND_URL);
const allowedOrigins = (process.env.ALLOWED_ORIGINS || defaultOrigins.join(','))
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// 📦 Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use('/uploads', express.static(uploadsDir));

// 📁 Multer Config for Avatar Uploads
// Use memory storage to store files in Postgres DB instead of ephemeral local disk
const storage = multer.memoryStorage();
const upload = multer({ 
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: (req, file, cb) => {
        const filetypes = /jpeg|jpg|png|webp/;
        const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = filetypes.test(file.mimetype);
        if (mimetype && extname) return cb(null, true);
        cb(new Error('Only images (jpg, png, webp) are allowed!'));
    }
});

const { OAuth2Client } = require('google-auth-library');
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const session = require('express-session');

// Only mount express-session if JWT_SECRET is configured (no hardcoded fallback secret!)
if (process.env.JWT_SECRET) {
    app.use(session({
        secret: process.env.JWT_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
        },
    }));
}

app.use(passport.initialize());
if (process.env.JWT_SECRET) {
    app.use(passport.session());
}

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID || 'dummy-id',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'dummy-secret',
    callbackURL: process.env.GOOGLE_CALLBACK_URL || "http://localhost:5000/api/auth/google/callback",
    proxy: true
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
        const email = profile.emails[0].value;
        const name = profile.displayName;
        const googleId = profile.id;

        let user = await prisma.user.findUnique({
            where: { email }
        });

        if (user) {
            if (!user.googleId) {
                user = await prisma.user.update({
                    where: { id: user.id },
                    data: { googleId }
                });
            }
        } else {
            user = await prisma.user.create({
                data: {
                    email,
                    name,
                    googleId,
                    role: "guest",
                    isVerified: true
                }
            });
        }
        return done(null, user);
    } catch (err) {
        return done(err, null);
    }
  }
));

passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
    const user = await prisma.user.findUnique({ where: { id } });
    done(null, user);
});

/* =========================
   🔐 AUTH ROUTES
========================= */

// LOGIN
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password, role } = req.body;

        const user = await prisma.user.findUnique({
            where: { email }
        });

        if (!user) {
            return res.status(400).json({ success: false, message: "User not found" });
        }

        // Check if role matches (if provided)
        if (role && user.role !== role) {
            return res.status(400).json({ success: false, message: `This account is registered as a ${user.role}, not a ${role}.` });
        }

        if (!user.password) {
            return res.status(400).json({ success: false, message: "This account uses Google login. Please use 'Continue with Google'." });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            return res.status(400).json({ success: false, message: "Incorrect password" });
        }

        if (!process.env.JWT_SECRET) {
            return res.status(503).json(errorEnvelope({ code: 'AUTH_CONFIG_MISSING', message: 'Authentication service is not configured.', requestId: req.requestId }));
        }

        const token = jwt.sign(
            { userId: user.id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            success: true,
            token,
            user: toSafeUser(user)
        });

    } catch (err) {
        console.error("Login Error:", err);
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Server error during login.', requestId: req.requestId }));
    }
});

// GOOGLE AUTH (Fail closed when GOOGLE_CLIENT_ID is not configured — no demo identity fallback!)
app.post('/api/auth/google', async (req, res) => {
    try {
        if (!process.env.GOOGLE_CLIENT_ID || !process.env.JWT_SECRET) {
            return res.status(503).json(errorEnvelope({
                code: 'OAUTH_DISABLED',
                message: 'Google Sign-In is not configured on this server. Please use email and password.',
                requestId: req.requestId,
            }));
        }

        const { idToken } = req.body || {};
        if (!idToken) {
            return res.status(400).json(errorEnvelope({
                code: 'MISSING_ID_TOKEN',
                message: 'Google ID token is required.',
                requestId: req.requestId,
            }));
        }

        const ticket = await googleClient.verifyIdToken({
            idToken,
            audience: process.env.GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        const { email, name, sub: googleId } = payload;

        let user = await prisma.user.findUnique({
            where: { email }
        });

        if (user) {
            if (!user.googleId) {
                user = await prisma.user.update({
                    where: { id: user.id },
                    data: { googleId }
                });
            }
        } else {
            user = await prisma.user.create({
                data: {
                    email,
                    name,
                    googleId,
                    role: "guest",
                    isVerified: true
                }
            });
        }

        const token = jwt.sign(
            { userId: user.id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({ success: true, token, user: toSafeUser(user) });
    } catch (err) {
        console.error('Google Auth Error:', err.message);
        res.status(401).json(errorEnvelope({
            code: 'OAUTH_FAILED',
            message: 'Google authentication failed.',
            requestId: req.requestId,
        }));
    }
});

// REGISTER GUEST
app.post('/api/auth/register-guest', async (req, res) => {
    try {
        if (!process.env.JWT_SECRET) {
            return res.status(503).json(errorEnvelope({ code: 'AUTH_CONFIG_MISSING', message: 'Authentication service is not configured.', requestId: req.requestId }));
        }
        const { name, email, password } = req.body || {};
        if (!name || !email || !password || String(password).length < 8) {
            return res.status(422).json(errorEnvelope({
                code: 'INVALID_INPUT',
                message: 'Name, email, and a password of at least 8 characters are required.',
                requestId: req.requestId,
            }));
        }

        let user = await prisma.user.findUnique({ where: { email } });

        if (user) {
            return res.status(409).json(errorEnvelope({
                code: 'ACCOUNT_EXISTS',
                message: 'An account with this email already exists. Please sign in.',
                requestId: req.requestId,
            }));
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        user = await prisma.user.create({
            data: {
                name: String(name).trim(),
                email: String(email).trim().toLowerCase(),
                password: hashedPassword,
                role: "guest",
                isVerified: false
            }
        });

        const token = jwt.sign(
            { userId: user.id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({ success: true, token, user: toSafeUser(user) });
    } catch (err) {
        console.error("Guest Registration Error:", err);
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Server error during registration.', requestId: req.requestId }));
    }
});

// REDIRECT GOOGLE AUTH (STANDARD OAUTH2 FLOW)
app.get('/api/auth/google', (req, res, next) => {
    const { role } = req.query;
    // Store role in state to use it after callback
    const state = role ? Buffer.from(JSON.stringify({ role })).toString('base64') : undefined;
    passport.authenticate('google', { 
        scope: ['profile', 'email'],
        state
    })(req, res, next);
});

app.get('/api/auth/google/callback', 
    passport.authenticate('google', { failureRedirect: '/login' }),
    (req, res) => {
        let role = req.user.role; // Default to user's existing role
        
        // Try to get role from state if we want to force it (e.g. for guest signup)
        try {
            if (req.query.state) {
                const state = JSON.parse(Buffer.from(req.query.state, 'base64').toString());
                if (state.role) role = state.role;
            }
        } catch (e) {}

        const token = jwt.sign(
            { userId: req.user.id, role: req.user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Redirect back to frontend with token
        const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
        res.redirect(`${frontendUrl}/login?token=${token}&role=${req.user.role}`);
    }
);

// 🤖 CHATBOT ROUTE
const botRuleRoutes = require('./routes/botRule');
const chatbotSettingsRoutes = require('./routes/chatbotSettings');
app.use('/api/chat', chatRoutes);
app.use('/api/bot-rules', botRuleRoutes);
app.use('/api/chatbot-settings', chatbotSettingsRoutes);

// ⚙️ SYSTEM SETTINGS
const systemSettingsRoutes = require('./routes/systemSettings');
app.use('/api/system-settings', systemSettingsRoutes);

// VERIFY SCHOOL ID (Check existence for student/teacher)
app.get('/api/auth/verify-id', async (req, res) => {
    try {
        const { role, id } = req.query;

        if (role === 'student') {
            const student = await prisma.student.findUnique({
                where: { admissionNo: id },
                include: { user: true }
            });
            if (student) {
                return res.json({ success: true, exists: true, email: student.user.email });
            }
        } else if (role === 'teacher') {
            const teacher = await prisma.teacher.findUnique({
                where: { staffId: id },
                include: { user: true }
            });
            if (teacher) {
                return res.json({ success: true, exists: true, email: teacher.user.email });
            }
        }

        res.json({ success: false, message: "ID not found in school records" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   🌐 PUBLIC DATA ROUTES
========================= */

// GET PUBLIC TEACHERS
app.get('/api/public/teachers', async (req, res) => {
    try {
        const teachers = await prisma.teacher.findMany({
            include: { user: true },
            orderBy: { id: 'asc' }
        });
        // Select only safe data for public
        const publicTeachers = teachers.map(t => ({
            id: t.id,
            name: t.user.name,
            designation: t.designation,
            qualification: t.qualification,
            profilePic: t.user.profilePic
        }));
        res.json({ success: true, data: publicTeachers });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET PUBLIC TOPPERS (Students)
app.get('/api/public/toppers', async (req, res) => {
    try {
        const toppers = await prisma.student.findMany({
            where: { isTopper: true },
            include: { user: true },
            orderBy: [{ topperYear: 'desc' }, { topperPercent: 'desc' }]
        });
        const publicToppers = toppers.map(s => ({
            id: s.id,
            name: s.user.name,
            class: s.class,
            topperYear: s.topperYear,
            topperPercent: s.topperPercent,
            topperRank: s.topperRank,
            topperMarks: s.topperMarks,
            topperClass: s.topperClass,
            photo: s.photo,
            profilePic: s.user.profilePic
        }));
        res.json({ success: true, data: publicToppers });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── BOARD TOPPERS (dedicated model) ──────────────────────────────────────────

// Seed defaults — idempotent (safe to run on every restart)
async function seedBoardToppers() {
    const seeds = [
        { name: "Anshu Yadav",     boardClass: "Class X", year: "2026", rank: "Joint 1st Rank", marks: "570/600", percentage: "95" },
        { name: "Nimmi Prajapati", boardClass: "Class X", year: "2026", rank: "Joint 1st Rank", marks: "570/600", percentage: "95" },
        { name: "Neelu Yadav",     boardClass: "Class X", year: "2026", rank: "2nd Rank",       marks: "560/600", percentage: "93.33" },
    ];
    for (const s of seeds) {
        const exists = await prisma.boardTopper.findFirst({ where: { name: s.name, year: s.year } });
        if (!exists) await prisma.boardTopper.create({ data: s });
    }

    // Deduplicate: remove extras keeping only the lowest id per name+year
    const all = await prisma.boardTopper.findMany({ orderBy: { id: 'asc' } });
    const seen = new Map();
    for (const t of all) {
        const key = `${t.name}||${t.year}`;
        if (seen.has(key)) {
            await prisma.boardTopper.delete({ where: { id: t.id } });
        } else {
            seen.set(key, true);
        }
    }
}
// Only seed board toppers when explicitly opted in via RUN_STARTUP_SEEDS=true (no implicit writes/deletes on boot!)
if (process.env.RUN_STARTUP_SEEDS === 'true') {
    seedBoardToppers().catch(console.error);
}


// Public GET — no auth needed
app.get('/api/board-toppers', async (req, res) => {
    try {
        const toppers = await prisma.boardTopper.findMany({ orderBy: [{ year: 'desc' }, { percentage: 'desc' }] });
        res.json({ success: true, data: toppers });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET PUBLIC RULES (From Circulars)
app.get('/api/public/rules', async (req, res) => {
    try {
        const rules = await prisma.circular.findMany({
            where: { category: 'Rules' },
            orderBy: { date: 'desc' }
        });
        res.json({ success: true, data: rules });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET PUBLIC STATS (Counts)
app.get('/api/public/stats', async (req, res) => {
    try {
        const [studentCount, teacherCount] = await Promise.all([
            prisma.student.count(),
            prisma.teacher.count()
        ]);
        res.json({ 
            success: true, 
            data: { 
                students: studentCount, 
                teachers: teacherCount 
            } 
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET PUBLIC NOTICES (Active)
app.get('/api/public/notices', async (req, res) => {
    try {
        const notices = await prisma.circular.findMany({
            where: { category: { not: 'Rules' } }, // Exclude rules as they are in the About section
            take: 5,
            orderBy: { date: 'desc' }
        });
        res.json({ success: true, data: notices });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET PUBLIC UPCOMING EVENTS
app.get('/api/public/events/upcoming', async (req, res) => {
    try {
        const now = new Date();
        const events = await prisma.calendarEvent.findMany({
            where: { date: { gte: now } },
            take: 3,
            orderBy: { date: 'asc' }
        });
        res.json({ success: true, data: events });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET PUBLIC RECENT PHOTOS
app.get('/api/public/photos/recent', async (req, res) => {
    try {
        const photos = await prisma.photo.findMany({
            take: 6,
            orderBy: { createdAt: 'desc' }
        });
        res.json({ success: true, data: photos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   🔐 AUTH MIDDLEWARE (imported from ./middleware/auth)
========================= */

// ── BOARD TOPPERS admin routes (auth required) ────────────────────────────────
app.get('/api/admin/board-toppers', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const toppers = await prisma.boardTopper.findMany({ orderBy: [{ year: 'desc' }, { percentage: 'desc' }] });
        res.json({ success: true, data: toppers });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/admin/board-toppers', auth, requireRole('admin'), async (req, res) => {
    try {
        const { name, boardClass, year, rank, marks, percentage, photo } = req.body;
        if (!name || !boardClass || !year || !percentage) return res.status(400).json({ error: 'name, boardClass, year, percentage are required' });
        const topper = await prisma.boardTopper.create({ data: { name, boardClass, year, rank, marks, percentage, photo } });
        res.json({ success: true, data: topper });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/admin/board-toppers/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { name, boardClass, year, rank, marks, percentage, photo } = req.body;
        const topper = await prisma.boardTopper.update({
            where: { id: parseInt(req.params.id) },
            data: { name, boardClass, year, rank, marks, percentage, photo }
        });
        res.json({ success: true, data: topper });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/admin/board-toppers/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.boardTopper.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
// ─────────────────────────────────────────────────────────────────────────────

// GET CURRENT USER PROFILE
app.get('/api/auth/me', auth, async (req, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user.userId },
            include: {
                studentProfile: {
                    include: {
                        fees: {
                            orderBy: { dueDate: 'desc' }
                        }
                    }
                },
                teacherProfile: true
            }
        });
        if (!user) return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'User not found.', requestId: req.requestId }));
        res.json({ success: true, user: toSafeUser(user) });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to load profile.', requestId: req.requestId }));
    }
});

// UPLOAD AVATAR (NEW)
app.post('/api/auth/upload-avatar', auth, (req, res, next) => {
    upload.single('avatar')(req, res, (err) => {
        if (err instanceof multer.MulterError) {
            return res.status(400).json({ success: false, message: `Upload error: ${err.message}` });
        } else if (err) {
            return res.status(400).json({ success: false, message: err.message });
        }
        next();
    });
}, async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ message: "No file received" });

        // Convert image buffer to DataURI so it can be stored persistently in Postgres
        const base64Image = req.file.buffer.toString('base64');
        const avatarUrl = `data:${req.file.mimetype};base64,${base64Image}`;

        const updatedUser = await prisma.user.update({
            where: { id: req.user.userId },
            data: { profilePic: avatarUrl }
        });

        res.json({ success: true, avatarUrl, user: toSafeUser(updatedUser) });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to upload avatar.', requestId: req.requestId }));
    }
});

// UPDATE PROFILE
app.put('/api/auth/profile', auth, async (req, res) => {
    try {
        const { name, phone, profilePic, achievements } = req.body;

        const updatedUser = await prisma.user.update({
            where: { id: req.user.userId },
            data: {
                name,
                phone,
                profilePic
            }
        });

        if (updatedUser.role === 'student') {
            await prisma.student.update({
                where: { userId: updatedUser.id },
                data: { achievements }
            });
        } else if (updatedUser.role === 'teacher') {
            await prisma.teacher.update({
                where: { userId: updatedUser.id },
                data: { achievements }
            });
        }

        res.json({ success: true, user: toSafeUser(updatedUser) });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to update profile.', requestId: req.requestId }));
    }
});


/* =========================
   👨‍🎓 STUDENTS
========================= */

app.get('/api/students', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const students = await prisma.student.findMany({
            include: { user: true }
        });
        res.json({ success: true, data: students.map(s => ({ ...s, user: toSafeUser(s.user) })) });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to fetch students.', requestId: req.requestId }));
    }
});

app.get('/api/students/:id', auth, async (req, res) => {
    try {
        const studentId = parseInt(req.params.id, 10);
        if (!Number.isInteger(studentId)) return res.status(400).json(errorEnvelope({ code: 'INVALID_ID', message: 'Invalid student ID.', requestId: req.requestId }));
        const student = await prisma.student.findUnique({ where: { id: studentId }, include: { user: true } });
        if (!student) return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'Student not found.', requestId: req.requestId }));
        const isOwner = req.user.role === 'student' && student.userId === req.user.userId;
        if (!['admin', 'teacher'].includes(req.user.role) && !isOwner) {
            return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'Student not found.', requestId: req.requestId }));
        }
        res.json({ success: true, data: { ...student, user: toSafeUser(student.user) } });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to fetch student.', requestId: req.requestId }));
    }
});

app.post('/api/students', auth, requireRole('admin'), async (req, res) => {
    try {
        const { firstName, lastName, admissionNo, class: className, section, parentName, phone, isTopper, topperYear, topperPercent, topperRank, topperMarks, topperClass, photo } = req.body;

        // Generate a non-derivable random password until verified invitation/activation (never hardcoded defaults!)
        const randomPassword = crypto.randomBytes(24).toString('base64url');
        const hashedPassword = await bcrypt.hash(randomPassword, 10);
        const finalPhone = phone && phone.trim() !== "" ? phone.trim() : null;

        const user = await prisma.user.create({
            data: {
                name: `${firstName} ${lastName}`.trim(),
                email: `student_${admissionNo}@skpschool.com`,
                phone: finalPhone,
                password: hashedPassword,
                role: "student",
                studentProfile: {
                    create: {
                        admissionNo,
                        class: className,
                        section,
                        parentName,
                        phone: finalPhone,
                        photo,
                        isTopper: isTopper === true || isTopper === 'true',
                        topperYear,
                        topperPercent,
                        topperRank,
                        topperMarks,
                        topperClass
                    }
                }
            },
            include: { studentProfile: true }
        });

        res.json({ success: true, data: user.studentProfile });
    } catch (err) {
        console.error("Student create error:", err);
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to create student.', requestId: req.requestId }));
    }
});

app.put('/api/students/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { admissionNo, class: className, section, parentName, phone, firstName, lastName, isTopper, topperYear, topperPercent, topperRank, topperMarks, topperClass, photo } = req.body;
        
        const studentId = parseInt(req.params.id);
        const finalPhone = phone && phone.trim() !== "" ? phone.trim() : null;
        
        const student = await prisma.student.update({
            where: { id: studentId },
            data: {
                admissionNo,
                class: className,
                section,
                parentName,
                phone: finalPhone,
                photo,
                isTopper: isTopper === true || isTopper === 'true',
                topperYear,
                topperPercent,
                topperRank,
                topperMarks,
                topperClass
            },
            include: { user: true }
        });
        
        // Optionally update the linked user details if needed
        if (student.userId && (firstName || lastName || finalPhone)) {
            const updateName = (firstName && lastName) ? `${firstName} ${lastName}` : student.user.name;
            await prisma.user.update({
                where: { id: student.userId },
                data: {
                    name: updateName,
                    phone: finalPhone
                }
            });
        }
        
        res.json({ success: true, data: student });
    } catch (err) {
        console.error("Student update error:", err);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/students/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const studentId = parseInt(req.params.id);
        // Cascade delete in a transaction to avoid FK constraint errors
        await prisma.$transaction(async (tx) => {
            const student = await tx.student.findUnique({ where: { id: studentId } });
            if (!student) throw new Error('Student not found');
            await tx.result.deleteMany({ where: { studentId } });
            await tx.attendance.deleteMany({ where: { studentId } });
            await tx.fee.deleteMany({ where: { studentId } });
            await tx.student.delete({ where: { id: studentId } });
            await tx.user.delete({ where: { id: student.userId } });
        });
        res.json({ success: true, message: "Student and all related records deleted" });
    } catch (err) {
        console.error("Student delete error:", err);
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   👩‍🏫 TEACHERS
========================= */

app.get('/api/teachers', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const teachers = await prisma.teacher.findMany({
            include: { user: true }
        });
        res.json({ success: true, data: teachers.map(t => ({ ...t, user: toSafeUser(t.user) })) });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to fetch teachers.', requestId: req.requestId }));
    }
});

app.post('/api/teachers', auth, requireRole('admin'), async (req, res) => {
    try {
        const { firstName, lastName, name, email, phone, staffId, designation, qualification, subject, experience, photo } = req.body;
        
        // Handle if name is passed instead of firstName/lastName (like from our new form)
        let fName = firstName;
        let lName = lastName;
        if (name && !firstName && !lastName) {
            const parts = name.split(" ");
            fName = parts[0];
            lName = parts.slice(1).join(" ");
        }

        if (!staffId || !designation) {
            return res.status(400).json({ success: false, message: "Missing required fields" });
        }
        const randomPassword = crypto.randomBytes(24).toString('base64url');
        const hashedPassword = await bcrypt.hash(randomPassword, 10);
        const finalPhone = phone && phone.trim() !== "" ? phone.trim() : null;
        const finalEmail = email && email.trim() !== "" ? email.trim() : `teacher_${staffId}@skpschool.com`;
        
        const user = await prisma.user.create({
            data: {
                name: `${fName} ${lName}`.trim(),
                email: finalEmail,
                phone: finalPhone,
                password: hashedPassword,
                role: "teacher",
                isVerified: true,
                teacherProfile: {
                    create: { staffId, designation, qualification: qualification || "", subject, experience, photo }
                }
            },
            include: { teacherProfile: true }
        });
        res.json({ success: true, data: user.teacherProfile });
    } catch (err) {
        console.error("Teacher create error:", err);
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/teachers/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { staffId, designation, qualification, subject, experience, photo, name, phone, email } = req.body;
        const teacherId = parseInt(req.params.id);
        const finalPhone = phone && phone.trim() !== "" ? phone.trim() : null;
        
        const teacher = await prisma.teacher.update({
            where: { id: teacherId },
            data: {
                staffId, designation, qualification: qualification || "", subject, experience, photo
            },
            include: { user: true }
        });

        if (teacher.userId && (name || finalPhone || email)) {
            await prisma.user.update({
                where: { id: teacher.userId },
                data: { name: name || teacher.user.name, phone: finalPhone, email: email || teacher.user.email }
            });
        }
        res.json({ success: true, data: teacher });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/teachers/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const teacherId = parseInt(req.params.id);
        await prisma.$transaction(async (tx) => {
            const teacher = await tx.teacher.findUnique({ where: { id: teacherId } });
            if (!teacher) throw new Error('Teacher not found');
            await tx.teacher.delete({ where: { id: teacherId } });
            await tx.user.delete({ where: { id: teacher.userId } });
        });
        res.json({ success: true, message: "Teacher deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   👩‍🏫 TEACHER APPLICATIONS
========================= */

app.get('/api/teacher-application', auth, requireRole('admin'), async (req, res) => {
    try {
        const applications = await prisma.teacherApplication.findMany({
            orderBy: { createdAt: 'desc' }
        });
        res.json({ success: true, data: applications });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to load applications.', requestId: req.requestId }));
    }
});

app.post('/api/teacher-application', async (req, res) => {
    try {
        const application = await prisma.teacherApplication.create({
            data: {
                ...req.body,
                status: "pending"
            }
        });

        // Fire-and-forget email notification
        sendTeacherApplicationAlert(application).catch(() => {});

        res.json({ 
            success: true, 
            message: "Application submitted successfully!", 
            data: application 
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/teacher-application/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;
        const updated = await prisma.teacherApplication.update({
            where: { id: parseInt(id) },
            data: { status }
        });
        res.json({ success: true, data: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* =========================
   💰 FEES
========================= */

// GET ALL FEES (Admin/Teacher all; Student strictly their own studentProfile.id)
app.get('/api/fees', auth, async (req, res) => {
    try {
        const { studentId } = req.query;
        const where = {};

        if (req.user.role === 'student') {
            const ownStudent = await prisma.student.findUnique({ where: { userId: req.user.userId } });
            if (!ownStudent) return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'Student profile not found.', requestId: req.requestId }));
            if (studentId && parseInt(studentId, 10) !== ownStudent.id) {
                return res.status(403).json(errorEnvelope({ code: 'FORBIDDEN', message: 'Cannot access another student fee ledger.', requestId: req.requestId }));
            }
            where.studentId = ownStudent.id;
        } else if (['admin', 'teacher'].includes(req.user.role)) {
            if (studentId) where.studentId = parseInt(studentId, 10);
        } else {
            return res.status(403).json(errorEnvelope({ code: 'FORBIDDEN', message: 'Access denied.', requestId: req.requestId }));
        }

        const fees = await prisma.fee.findMany({
            where,
            include: {
                student: {
                    include: { user: true }
                }
            },
            orderBy: { dueDate: 'desc' }
        });
        res.json({
            success: true,
            data: fees.map(f => ({ ...f, student: f.student ? { ...f.student, user: toSafeUser(f.student.user) } : null })),
        });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to load fees.', requestId: req.requestId }));
    }
});

// CREATE FEE
app.post('/api/fees', auth, requireRole('admin'), async (req, res) => {
    try {
        const fee = await prisma.fee.create({
            data: req.body
        });
        res.json({ success: true, data: fee });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// UPDATE FEE
app.put('/api/fees/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const fee = await prisma.fee.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json({ success: true, data: fee });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// (duplicate DELETE removed — see below after fee-structure)

/* =========================
   📊 FEE STRUCTURE CRUD (NEW)
========================= */

app.get('/api/fee-structure', async (req, res) => {
    try {
        const structure = await prisma.feeStructure.findMany({
            orderBy: { className: 'asc' }
        });
        res.json({ success: true, data: structure });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/fee-structure', auth, requireRole('admin'), async (req, res) => {
    try {
        const { className, feeType, amount, description } = req.body;
        const newItem = await prisma.feeStructure.create({
            data: { className, feeType, amount: parseFloat(amount), description }
        });
        res.json({ success: true, data: newItem });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/fee-structure/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        const updated = await prisma.feeStructure.update({
            where: { id: parseInt(id) },
            data: req.body
        });
        res.json({ success: true, data: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/fee-structure/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        await prisma.feeStructure.delete({ where: { id: parseInt(id) } });
        res.json({ success: true, message: "Structure removed" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* =========================
   💳 AUTOMATED FEE GENERATION & PAYMENT (NEW)
========================= */

// LOOKUP PENDING FEES BY ADMISSION NO (Protected: admin/teacher or owning student only — NO public PII lookup!)
app.get('/api/fees/lookup/:admissionNo', auth, async (req, res) => {
    try {
        const { admissionNo } = req.params;
        const student = await prisma.student.findUnique({
            where: { admissionNo },
            include: {
                user: true,
                fees: {
                    where: { status: 'pending' },
                    orderBy: { dueDate: 'asc' }
                }
            }
        });

        if (!student) {
            return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'Student not found.', requestId: req.requestId }));
        }

        const isOwner = req.user.role === 'student' && student.userId === req.user.userId;
        if (!['admin', 'teacher'].includes(req.user.role) && !isOwner) {
            return res.status(403).json(errorEnvelope({ code: 'FORBIDDEN', message: 'Access denied.', requestId: req.requestId }));
        }

        res.json({ success: true, student: { ...student, user: toSafeUser(student.user) } });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to look up fees.', requestId: req.requestId }));
    }
});

// MOCK PAYMENT ENDPOINT DISABLED (P0 containment — manual bank transfer verification required in P4!)
app.post('/api/fees/pay/:id', auth, (req, res) => {
    return res.status(410).json(errorEnvelope({
        code: 'MANUAL_VERIFICATION_REQUIRED',
        message: 'Simulated online fee settlement is disabled. Fees are updated only after accounts verifies a confirmed bank transfer credit.',
        requestId: req.requestId,
    }));
});

// BULK GENERATE MONTHLY FEES BASED ON STRUCTURE
app.post('/api/fees/generate', auth, requireRole('admin'), async (req, res) => {
    try {
        const { month, year } = req.body; // e.g. "April", 2026
        const structures = await prisma.feeStructure.findMany();
        const students = await prisma.student.findMany();
        
        let count = 0;
        for (const student of students) {
            // Find tuition structure for this student's class
            const classStructure = structures.filter(s => s.className === student.class);
            
            for (const item of classStructure) {
                // Check if already exists to avoid duplicates
                const existing = await prisma.fee.findFirst({
                    where: {
                        studentId: student.id,
                        type: `${item.feeType} (${month} ${year})`
                    }
                });
                
                if (!existing) {
                    await prisma.fee.create({
                        data: {
                            studentId: student.id,
                            amount: item.amount,
                            type: `${item.feeType} (${month} ${year})`,
                            status: 'pending',
                            dueDate: new Date(year, new Date(Date.parse(month + " 1, " + year)).getMonth() + 1, 10) // 10th of next month
                        }
                    });
                    count++;
                }
            }
        }
        
        res.json({ success: true, message: `Generated ${count} fee records for ${month} ${year}` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE FEE
app.delete('/api/fees/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.fee.delete({
            where: { id: parseInt(req.params.id) }
        });
        res.json({ success: true, message: "Fee record deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   📢 CIRCULARS
========================= */

app.get('/api/circulars', async (req, res) => {
    const circulars = await prisma.circular.findMany();
    res.json({ success: true, data: circulars });
});

app.post('/api/circulars', auth, requireRole('admin'), async (req, res) => {
    const circular = await prisma.circular.create({
        data: req.body
    });
    res.json({ success: true, data: circular });
});

app.put('/api/circulars/:id', auth, requireRole('admin'), async (req, res) => {
    const circular = await prisma.circular.update({
        where: { id: parseInt(req.params.id) },
        data: req.body
    });
    res.json({ success: true, data: circular });
});

app.delete('/api/circulars/:id', auth, requireRole('admin'), async (req, res) => {
    await prisma.circular.delete({
        where: { id: parseInt(req.params.id) }
    });
    res.json({ success: true, message: "Deleted" });
});


/* =========================
   📝 ADMISSIONS
========================= */

// Public: submit application
app.post('/api/admission', async (req, res) => {
    try {
        const {
            firstName, lastName, dob, gender, classApplied,
            fatherName, motherName, occupation, annualIncome,
            phone, email, address,
            previousSchool, lastClass, reasonLeaving, achievements
        } = req.body;

        if (!firstName || !lastName || !phone || !email || !classApplied) {
            return res.status(400).json({ success: false, message: "Please fill all required fields." });
        }

        const submission = await prisma.admission.create({
            data: {
                firstName, lastName, dob, gender, classApplied,
                fatherName, motherName, occupation, annualIncome,
                phone, email, address,
                previousSchool, lastClass, reasonLeaving, achievements,
                status: "pending"
            }
        });

        // Fire-and-forget email notification (never blocks response)
        sendAdmissionAlert(submission).catch(() => {});

        res.json({ success: true, message: "Application submitted successfully!", data: submission });
    } catch (err) {
        console.error("Admission submit error:", err);
        res.status(500).json({ success: false, message: "Failed to submit application. Please try again." });
    }
});

// Admin: get all applications (with optional status filter)
app.get('/api/admission', auth, requireRole('admin'), async (req, res) => {
    try {
        const { status } = req.query;
        const where = status && status !== 'all' ? { status } : {};
        const [data, total] = await Promise.all([
            prisma.admission.findMany({
                where,
                orderBy: { createdAt: 'desc' }
            }),
            prisma.admission.count()
        ]);
        res.json({ success: true, data, total });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: update application status / notes
app.put('/api/admission/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { status, adminNotes } = req.body;
        const updated = await prisma.admission.update({
            where: { id: parseInt(req.params.id) },
            data: { status, adminNotes }
        });
        res.json({ success: true, data: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: delete application
app.delete('/api/admission/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.admission.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true, message: "Application deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   🖼 PHOTOS
========================= */

app.get('/api/photos', async (req, res) => {
    const data = await prisma.photo.findMany();
    res.json({ success: true, data });
});

app.post('/api/photos', auth, requireRole('admin'), async (req, res) => {
    const photo = await prisma.photo.create({
        data: req.body
    });
    res.json({ success: true, data: photo });
});

app.delete('/api/photos/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.photo.delete({
            where: { id: parseInt(req.params.id) }
        });
        res.json({ success: true, message: "Photo deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   🛒 STATIONERY
========================= */

app.get('/api/stationery', async (req, res) => {
    const data = await prisma.stationery.findMany();
    res.json({ success: true, data });
});

app.post('/api/stationery', auth, requireRole('admin'), async (req, res) => {
    const item = await prisma.stationery.create({
        data: req.body
    });
    res.json({ success: true, data: item });
});

app.put('/api/stationery/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const item = await prisma.stationery.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json({ success: true, data: item });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/stationery/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.stationery.delete({
            where: { id: parseInt(req.params.id) }
        });
        res.json({ success: true, message: "Item deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   📦 ORDERS
========================= */

app.get('/api/orders', auth, requireRole('admin'), async (req, res) => {
    const data = await prisma.order.findMany();
    res.json({ success: true, data });
});

app.post('/api/orders', async (req, res) => {
    const order = await prisma.order.create({
        data: {
            ...req.body,
            status: "pending",
            createdAt: new Date()
        }
    });

    res.json({ success: true, data: order });
});

app.put('/api/orders/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const order = await prisma.order.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* =========================
   📅 CALENDAR
========================= */

app.get('/api/calendar', async (req, res) => {
    try {
        const events = await prisma.calendarEvent.findMany({
            orderBy: { date: 'asc' }
        });
        res.json({ success: true, data: events });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/calendar', auth, requireRole('admin'), async (req, res) => {
    try {
        const event = await prisma.calendarEvent.create({
            data: {
                ...req.body,
                date: new Date(req.body.date)
            }
        });
        res.json({ success: true, data: event });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/calendar/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const event = await prisma.calendarEvent.update({
            where: { id: parseInt(req.params.id) },
            data: {
                ...req.body,
                date: req.body.date ? new Date(req.body.date) : undefined
            }
        });
        res.json({ success: true, data: event });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/calendar/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.calendarEvent.delete({
            where: { id: parseInt(req.params.id) }
        });
        res.json({ success: true, message: "Event deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   📊 ANALYTICS
========================= */

app.get('/api/analytics', auth, requireRole('admin'), async (req, res) => {
    try {
        const [studentCount, teacherCount, revenue, pending] = await Promise.all([
            prisma.student.count(),
            prisma.teacher.count(),
            prisma.fee.aggregate({ _sum: { amount: true }, where: { status: 'paid' } }),
            prisma.fee.aggregate({ _sum: { amount: true }, where: { status: 'pending' } })
        ]);

        const recentAdmissions = await prisma.admission.findMany({
            take: 5,
            orderBy: { createdAt: 'desc' }
        });

        res.json({
            success: true,
            data: {
                studentCount,
                teacherCount,
                totalRevenue: revenue._sum.amount || 0,
                pendingFees: pending._sum.amount || 0,
                recentAdmissions
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   🌱 INIT (DISABLED BY DEFAULT — P0 containment)
========================= */

app.get('/api/init', async (req, res) => {
    if (process.env.ALLOW_LOCAL_INIT !== 'true') {
        return res.status(403).json(errorEnvelope({
            code: 'INIT_DISABLED',
            message: 'Public bootstrap endpoint is disabled.',
            requestId: req.requestId,
        }));
    }

    const email = process.env.INIT_ADMIN_EMAIL;
    const password = process.env.INIT_ADMIN_PASSWORD;
    if (!email || !password || password.length < 12) {
        return res.status(422).json(errorEnvelope({
            code: 'INIT_ENV_MISSING',
            message: 'INIT_ADMIN_EMAIL and INIT_ADMIN_PASSWORD (min 12 chars) must be set.',
            requestId: req.requestId,
        }));
    }

    const users = await prisma.user.findMany({ take: 1 });
    if (users.length > 0) {
        return res.json({ success: true, message: "Already initialized" });
    }

    const hashed = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
        data: {
            name: "Admin",
            email,
            password: hashed,
            role: "admin",
            isVerified: true,
        }
    });

    res.json({ success: true, message: "Seeded successfully", admin: toSafeUser(admin) });
});


/* =========================
   📢 NOTICES
========================= */

// Public: get all active notices
app.get('/api/notices', async (req, res) => {
    try {
        const notices = await prisma.notice.findMany({
            where: { isActive: true },
            orderBy: { createdAt: 'desc' }
        });
        res.json({ success: true, data: notices });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: get ALL notices (including inactive)
app.get('/api/notices/all', auth, requireRole('admin'), async (req, res) => {
    try {
        const notices = await prisma.notice.findMany({
            orderBy: { createdAt: 'desc' }
        });
        res.json({ success: true, data: notices });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: create a notice
app.post('/api/notices', auth, requireRole('admin'), async (req, res) => {
    try {
        const notice = await prisma.notice.create({ data: req.body });
        res.json({ success: true, data: notice });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: toggle active / update
app.put('/api/notices/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const updated = await prisma.notice.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json({ success: true, data: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Admin: delete a notice
app.delete('/api/notices/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.notice.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true, message: 'Deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   📄 PAGES (CMS)
========================= */

app.get('/api/pages', async (req, res) => {
    try {
        const pages = await prisma.page.findMany({
            orderBy: { lastModified: 'desc' }
        });
        res.json({ success: true, data: pages });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/pages/:id', async (req, res) => {
    try {
        const page = await prisma.page.findUnique({
            where: { id: parseInt(req.params.id) }
        });
        if (!page) return res.status(404).json({ success: false, message: "Page not found" });
        res.json({ success: true, data: page });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/pages', auth, requireRole('admin'), async (req, res) => {
    try {
        const page = await prisma.page.create({
            data: req.body
        });
        res.json({ success: true, data: page });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/pages/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const page = await prisma.page.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json({ success: true, data: page });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/pages/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        await prisma.page.delete({
            where: { id: parseInt(req.params.id) }
        });
        res.json({ success: true, message: "Page deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/pages/slug/:slug', async (req, res) => {
    try {
        const page = await prisma.page.findUnique({
            where: { slug: req.params.slug }
        });
        if (!page) return res.status(404).json({ success: false, message: "Page not found" });
        res.json({ success: true, data: page });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* =========================
   📢 POPUP SETTINGS
========================= */

app.get('/api/settings/popup', async (req, res) => {
    try {
        let popup = await prisma.popupSetting.findUnique({
            where: { id: 1 }
        });
        
        if (!popup) {
            // Create default if it doesn't exist
            popup = await prisma.popupSetting.create({
                data: {
                    id: 1,
                    isActive: true,
                    title: "Admissions Open",
                    subtitle: "For Session 2026-2027",
                    buttonText: "Apply Now",
                    buttonLink: "/admission",
                    images: []
                }
            });
        }
        res.json({ success: true, data: popup });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/settings/popup', auth, requireRole('admin'), async (req, res) => {
    try {
        const { isActive, title, subtitle, buttonText, buttonLink, images } = req.body;
        
        const popup = await prisma.popupSetting.upsert({
            where: { id: 1 },
            update: { isActive, title, subtitle, buttonText, buttonLink, images },
            create: {
                id: 1,
                isActive,
                title,
                subtitle,
                buttonText,
                buttonLink,
                images
            }
        });
        
        res.json({ success: true, data: popup });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* =========================
   📋 ATTENDANCE
========================= */

// GET (filter by studentId or date)
app.get('/api/attendance', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { studentId, date } = req.query;
        const where = {};
        if (studentId) where.studentId = parseInt(studentId);
        if (date) where.date = { gte: new Date(date), lt: new Date(new Date(date).setDate(new Date(date).getDate() + 1)) };
        const records = await prisma.attendance.findMany({
            where,
            include: { student: { include: { user: true } } },
            orderBy: { date: 'desc' }
        });
        res.json({ success: true, data: records });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// CREATE single attendance record
app.post('/api/attendance', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { studentId, date, status, period } = req.body;
        if (!studentId || !date || !status) {
            return res.status(400).json(errorEnvelope({ code: 'INVALID_INPUT', message: 'studentId, date, and status are required.', requestId: req.requestId }));
        }
        if (!ALLOWED_ATTENDANCE_STATUSES.includes(status)) {
            return res.status(422).json(errorEnvelope({ code: 'INVALID_STATUS', message: `status must be one of: ${ALLOWED_ATTENDANCE_STATUSES.join(', ')}.`, requestId: req.requestId }));
        }
        const record = await prisma.attendance.create({
            data: { studentId: parseInt(studentId, 10), date: new Date(date), status, period: period ? parseInt(period, 10) : null }
        });
        res.json({ success: true, data: record });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to save attendance.', requestId: req.requestId }));
    }
});

// BULK attendance for a whole class on one date
app.post('/api/attendance/bulk', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { records } = req.body; // [{ studentId, date, status, period }, ...]
        const validation = validateAttendanceBulk(records);
        if (!validation.valid) {
            return res.status(422).json(errorEnvelope({
                code: 'INVALID_INPUT',
                message: 'One or more attendance rows are invalid.',
                fieldErrors: validation.errors,
                requestId: req.requestId,
            }));
        }
        const created = await prisma.attendance.createMany({
            data: records.map(r => ({
                studentId: parseInt(r.studentId, 10),
                date: new Date(r.date),
                status: r.status,
                period: r.period ? parseInt(r.period, 10) : null
            })),
            skipDuplicates: true
        });
        res.json({ success: true, message: `${created.count} records created.`, count: created.count });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to save bulk attendance.', requestId: req.requestId }));
    }
});

// UPDATE attendance
app.put('/api/attendance/:id', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { status, period } = req.body;
        const record = await prisma.attendance.update({
            where: { id: parseInt(req.params.id) },
            data: { status, period: period ? parseInt(period) : undefined }
        });
        res.json({ success: true, data: record });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE attendance
app.delete('/api/attendance/:id', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        await prisma.attendance.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true, message: "Attendance record deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


/* =========================
   📊 RESULTS
========================= */

// GET student's OWN results (student role) — FIXED: uses req.user.userId matching JWT claim!
app.get('/api/results/my', auth, async (req, res) => {
    try {
        const studentProfile = await prisma.student.findUnique({
            where: { userId: req.user.userId }
        });
        if (!studentProfile) {
            return res.status(404).json(errorEnvelope({ code: 'NOT_FOUND', message: 'Student profile not found.', requestId: req.requestId }));
        }
        const results = await prisma.result.findMany({
            where: { studentId: studentProfile.id },
            orderBy: [{ term: 'asc' }, { subject: 'asc' }]
        });
        res.json({ success: true, data: results, student: studentProfile });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to load results.', requestId: req.requestId }));
    }
});

// GET (filter by studentId or term) — Admin/Teacher
app.get('/api/results', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { studentId, term } = req.query;
        const where = {};
        if (studentId) where.studentId = parseInt(studentId, 10);
        if (term) where.term = term;
        const results = await prisma.result.findMany({
            where,
            include: { student: { include: { user: true } } },
            orderBy: { id: 'desc' }
        });
        res.json({
            success: true,
            data: results.map(r => ({ ...r, student: r.student ? { ...r.student, user: toSafeUser(r.student.user) } : null })),
        });
    } catch (err) {
        res.status(500).json(errorEnvelope({ code: 'SERVER_ERROR', message: 'Failed to load results.', requestId: req.requestId }));
    }
});

// CREATE result
app.post('/api/results', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { studentId, subject, marks, total, term } = req.body;
        if (!studentId || !subject || marks === undefined || !total || !term) {
            return res.status(400).json({ success: false, message: "studentId, subject, marks, total, and term are required." });
        }
        const result = await prisma.result.create({
            data: { studentId: parseInt(studentId), subject, marks: parseInt(marks), total: parseInt(total), term }
        });
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// UPDATE result
app.put('/api/results/:id', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        const { subject, marks, total, term } = req.body;
        const result = await prisma.result.update({
            where: { id: parseInt(req.params.id) },
            data: {
                subject,
                marks: marks !== undefined ? parseInt(marks) : undefined,
                total: total !== undefined ? parseInt(total) : undefined,
                term
            }
        });
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE result
app.delete('/api/results/:id', auth, requireRole('admin', 'teacher'), async (req, res) => {
    try {
        await prisma.result.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true, message: "Result deleted" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});






/* =========================
   🎓 ADMISSION SETTINGS
========================= */

// Default seats config
const DEFAULT_SEATS = {
    "Nursery": 40, "LKG": 40, "UKG": 40,
    "Class I": 40, "Class II": 40, "Class III": 40,
    "Class IV": 40, "Class V": 40, "Class VI": 35,
    "Class VII": 35, "Class VIII": 35, "Class IX": 30,
    "Class X": 30, "Class XI": 25, "Class XII": 25
};

// Helper: get or create the singleton row
async function getOrCreateAdmissionSetting() {
    let setting = await prisma.admissionSetting.findUnique({ where: { id: 1 } });
    if (!setting) {
        setting = await prisma.admissionSetting.create({
            data: { id: 1, isOpen: true, seats: DEFAULT_SEATS, bannerText: "Admissions Open for Session 2026–27", lastDateText: "Last Date: 31 May 2026" }
        });
    }
    return setting;
}

// GET admission settings (public)
app.get('/api/admissions/settings', async (req, res) => {
    try {
        const setting = await getOrCreateAdmissionSetting();
        res.json({ success: true, data: setting });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT admission settings (admin)
app.put('/api/admissions/settings', auth, requireRole('admin'), async (req, res) => {
    try {
        const { isOpen, bannerText, lastDateText, seats } = req.body;
        const setting = await prisma.admissionSetting.upsert({
            where: { id: 1 },
            update: { isOpen, bannerText, lastDateText, seats },
            create: { id: 1, isOpen, bannerText, lastDateText, seats: seats || DEFAULT_SEATS }
        });
        res.json({ success: true, data: setting });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// PATCH just the toggle (quick action)
app.patch('/api/admissions/settings/toggle', auth, requireRole('admin'), async (req, res) => {
    try {
        const current = await getOrCreateAdmissionSetting();
        const setting = await prisma.admissionSetting.update({
            where: { id: 1 },
            data: { isOpen: !current.isOpen }
        });
        res.json({ success: true, data: setting, message: `Admissions ${setting.isOpen ? 'OPENED' : 'CLOSED'}` });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

/* =========================
   📝 SITE CONTENT EDITOR
========================= */

// Neutral defaults pending owner confirmation of official school identity
const DEFAULT_CONTENT = [
    { key: 'hero_title', label: 'Hero Title', value: 'SKP SAINIK PUBLIC SCHOOL', section: 'homepage' },
    { key: 'hero_subtitle', label: 'Hero Subtitle', value: '', section: 'homepage' },
    { key: 'hero_cta', label: 'Hero Button Text', value: 'Apply for Admission', section: 'homepage' },
    { key: 'about_tagline', label: 'About Tagline', value: '', section: 'homepage' },
    { key: 'principal_name', label: "Principal's Name", value: '', section: 'about' },
    { key: 'principal_message', label: "Principal's Short Message", value: '', section: 'about' },
    { key: 'admission_last_date', label: 'Admission Last Date', value: '', section: 'homepage' },
    { key: 'phone_primary', label: 'Primary Phone', value: '', section: 'contact' },
    { key: 'phone_secondary', label: 'Secondary Phone', value: '', section: 'contact' },
    { key: 'email', label: 'School Email', value: '', section: 'contact' },
    { key: 'address', label: 'School Address', value: 'Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509', section: 'contact' },
    { key: 'footer_tagline', label: 'Footer Tagline', value: '', section: 'homepage' },
];

// GET all site content (public)
app.get('/api/site-content', async (req, res) => {
    try {
        let content = await prisma.siteContent.findMany({ orderBy: { section: 'asc' } });
        // Seed defaults if empty
        if (content.length === 0) {
            await prisma.siteContent.createMany({ data: DEFAULT_CONTENT, skipDuplicates: true });
            content = await prisma.siteContent.findMany({ orderBy: { section: 'asc' } });
        }
        // Return as object map for easy frontend use
        const map = {};
        content.forEach(c => { map[c.key] = c.value; });
        res.json({ success: true, data: content, map });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET by section (public)
app.get('/api/site-content/:section', async (req, res) => {
    try {
        const content = await prisma.siteContent.findMany({ where: { section: req.params.section } });
        const map = {};
        content.forEach(c => { map[c.key] = c.value; });
        res.json({ success: true, data: content, map });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT update content key (admin)
app.put('/api/site-content/:key', auth, requireRole('admin'), async (req, res) => {
    try {
        const { value } = req.body;
        const content = await prisma.siteContent.upsert({
            where: { key: req.params.key },
            update: { value },
            create: { key: req.params.key, value, label: req.params.key, section: req.body.section || 'homepage' }
        });
        res.json({ success: true, data: content });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// PATCH bulk update multiple keys at once (admin)
app.patch('/api/site-content', auth, requireRole('admin'), async (req, res) => {
    try {
        const updates = req.body; // { key: value, key2: value2 }
        const results = await Promise.all(
            Object.entries(updates).map(([key, value]) =>
                prisma.siteContent.upsert({
                    where: { key },
                    update: { value: String(value) },
                    create: { key, value: String(value), label: key, section: 'homepage' }
                })
            )
        );
        res.json({ success: true, updated: results.length });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

/* =========================
   🖼️  GALLERY CATEGORIES
========================= */

const DEFAULT_CATEGORIES = [
    { name: 'All', slug: 'all', order: 0 },
    { name: 'Events', slug: 'events', order: 1 },
    { name: 'Sports', slug: 'sports', order: 2 },
    { name: 'Academic', slug: 'academic', order: 3 },
    { name: 'Cultural', slug: 'cultural', order: 4 },
    { name: 'Infrastructure', slug: 'infrastructure', order: 5 },
];

// GET all categories (public)
app.get('/api/gallery/categories', async (req, res) => {
    try {
        let cats = await prisma.photoCategory.findMany({ orderBy: { order: 'asc' } });
        if (cats.length === 0) {
            await prisma.photoCategory.createMany({ data: DEFAULT_CATEGORIES, skipDuplicates: true });
            cats = await prisma.photoCategory.findMany({ orderBy: { order: 'asc' } });
        }
        res.json({ success: true, data: cats });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST add category (admin)
app.post('/api/gallery/categories', auth, requireRole('admin'), async (req, res) => {
    try {
        const { name, order } = req.body;
        const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        const maxOrder = await prisma.photoCategory.aggregate({ _max: { order: true } });
        const cat = await prisma.photoCategory.create({
            data: { name, slug, order: order ?? (maxOrder._max.order ?? 0) + 1 }
        });
        res.status(201).json({ success: true, data: cat });
    } catch (err) {
        if (err.code === 'P2002') return res.status(400).json({ error: 'Category already exists' });
        res.status(500).json({ error: err.message });
    }
});

// PUT rename/reorder category (admin)
app.put('/api/gallery/categories/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const { name, order } = req.body;
        const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        const cat = await prisma.photoCategory.update({
            where: { id: parseInt(req.params.id) },
            data: { name, slug, order }
        });
        res.json({ success: true, data: cat });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE category (admin) — photos become uncategorized
app.delete('/api/gallery/categories/:id', auth, requireRole('admin'), async (req, res) => {
    try {
        const cat = await prisma.photoCategory.findUnique({ where: { id: parseInt(req.params.id) } });
        if (!cat) return res.status(404).json({ error: 'Category not found' });
        if (cat.slug === 'all') return res.status(400).json({ error: 'Cannot delete the All category' });
        // Move photos in this category to "Uncategorized"
        await prisma.photo.updateMany({ where: { category: cat.name }, data: { category: 'Uncategorized' } });
        await prisma.photoCategory.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true, message: `Category "${cat.name}" deleted. Photos moved to Uncategorized.` });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

/* =========================
   🏥 HEALTH CHECK
========================= */
app.get('/api/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
    } catch (err) {
        res.status(503).json({ status: 'degraded', db: 'unreachable', error: err.message });
    }
});


/* =========================
   📥 BULK IMPORT (CSV) — registered BEFORE global error handler!
   Defaults to dryRun=true unless confirmWrite=true is explicitly passed.
========================= */

const { parse } = require('csv-parse/sync');
const importStorage = multer.memoryStorage();
const importUpload = multer({ storage: importStorage, limits: { fileSize: 10 * 1024 * 1024 } });

// Column name aliases from VIDYAOne and common CSV exports
const COL_MAP = {
    name:          ['StudentName','Student Name','NAME','Name','STUDENT_NAME','st_name','Full Name'],
    admissionNo:   ['AdmissionNo','Admission No','REGNO','St_RegNo','Adm No','ADMNO','Registration No'],
    class:         ['ClassName','Class','CLASS','Cl_Name','CLASSNAME','Class Name'],
    section:       ['Section','SECTION','Se_Name','SEC'],
    fatherName:    ['FatherName','Father Name','FATHER','St_Fname','Father\'s Name'],
    motherName:    ['MotherName','Mother Name','MOTHER','St_Mname'],
    dob:           ['DateOfBirth','DOB','Date of Birth','St_DOB','DATEOFBIRTH'],
    mobile:        ['Mobile','MOBILE','Phone','St_Mobile','Contact'],
    email:         ['Email','EMAIL','St_Email'],
    address:       ['Address','ADDRESS','St_Address'],
    city:          ['City','CITY','St_City'],
    parentMobile:  ['ParentMobile','Parent Mobile','Guardian Mobile'],
    admissionDate: ['AdmissionDate','Admission Date','St_RegDate','ADMDATE'],
};

function resolveCol(headers, aliases) {
    for (const alias of aliases) {
        const found = headers.find(h => h.trim().toLowerCase() === alias.toLowerCase());
        if (found) return found;
    }
    return null;
}

// Strict class mapper: returns null for unknown values instead of silently defaulting to 'Class I'!
function mapClassStrict(raw = '') {
    const r = String(raw).trim().toUpperCase();
    if (!r) return null;
    const map = {
        'NURSERY':'Nursery','LKG':'LKG','UKG':'UKG',
        'I':'Class I','1':'Class I','CLASS I':'Class I','CLASS 1':'Class I',
        'II':'Class II','2':'Class II','CLASS II':'Class II','CLASS 2':'Class II',
        'III':'Class III','3':'Class III','CLASS III':'Class III','CLASS 3':'Class III',
        'IV':'Class IV','4':'Class IV','CLASS IV':'Class IV','CLASS 4':'Class IV',
        'V':'Class V','5':'Class V','CLASS V':'Class V','CLASS 5':'Class V',
        'VI':'Class VI','6':'Class VI','CLASS VI':'Class VI','CLASS 6':'Class VI',
        'VII':'Class VII','7':'Class VII','CLASS VII':'Class VII','CLASS 7':'Class VII',
        'VIII':'Class VIII','8':'Class VIII','CLASS VIII':'Class VIII','CLASS 8':'Class VIII',
        'IX':'Class IX','9':'Class IX','CLASS IX':'Class IX','CLASS 9':'Class IX',
        'X':'Class X','10':'Class X','CLASS X':'Class X','CLASS 10':'Class X',
        'XI':'Class XI','11':'Class XI','CLASS XI':'Class XI','CLASS 11':'Class XI',
        'XII':'Class XII','12':'Class XII','CLASS XII':'Class XII','CLASS 12':'Class XII',
    };
    return map[r] || null;
}

function mapSectionStrict(raw = '') {
    const cleaned = String(raw).trim().replace(/^section\s+/i, '').toUpperCase();
    if (!/^[A-E]$/.test(cleaned)) return null;
    return cleaned;
}

app.post('/api/import/students', auth, requireRole('admin'), importUpload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json(errorEnvelope({ code: 'NO_FILE', message: 'No CSV file uploaded.', requestId: req.requestId }));

        const confirmWrite = req.query.confirmWrite === 'true' || req.body?.confirmWrite === 'true';
        const dryRun = !confirmWrite;

        const csvText = req.file.buffer.toString('utf-8').replace(/^\uFEFF/, '');
        const records = parse(csvText, { columns: true, skip_empty_lines: true, trim: true });

        if (records.length === 0) return res.status(400).json(errorEnvelope({ code: 'EMPTY_CSV', message: 'CSV file is empty.', requestId: req.requestId }));

        const headers = Object.keys(records[0]);
        const cols = {};
        for (const [field, aliases] of Object.entries(COL_MAP)) {
            cols[field] = resolveCol(headers, aliases);
        }

        if (!cols.name) {
            return res.status(422).json(errorEnvelope({ code: 'MISSING_NAME_COL', message: 'Could not find a student name column.', requestId: req.requestId }));
        }

        // Disjoint accounting categories: total === created + matched + rejected
        let created = 0;
        let matched = 0;
        let rejected = 0;
        const errors = [];
        const preview = [];
        const seenAdm = new Set();

        for (let idx = 0; idx < records.length; idx++) {
            const row = records[idx];
            const rowNo = idx + 2; // 1-indexed including header
            const name = cols.name ? row[cols.name]?.trim() : '';
            const admissionNo = cols.admissionNo ? row[cols.admissionNo]?.trim() : '';
            const rawClass = cols.class ? row[cols.class]?.trim() : '';
            const rawSection = cols.section ? row[cols.section]?.trim() : '';

            // Fixed ternary precedence: prefer mobile, fallback to parentMobile safely
            const mobileVal = cols.mobile ? row[cols.mobile]?.trim() : '';
            const parentMobileVal = cols.parentMobile ? row[cols.parentMobile]?.trim() : '';
            const phone = mobileVal || parentMobileVal || null;

            const email = cols.email ? row[cols.email]?.trim() : '';
            const fatherName = cols.fatherName ? row[cols.fatherName]?.trim() : null;
            const rawDob = cols.dob ? row[cols.dob]?.trim() : '';
            const address = cols.address ? row[cols.address]?.trim() : null;

            const className = mapClassStrict(rawClass);
            const section = mapSectionStrict(rawSection);
            let dob = null;
            if (rawDob) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDob) || Number.isNaN(Date.parse(rawDob))) {
                    rejected++;
                    errors.push(`Row ${rowNo} (${name || 'unnamed'}): Invalid DOB format "${rawDob}" (expected YYYY-MM-DD).`);
                    continue;
                }
                dob = new Date(rawDob);
            }

            if (!name || !admissionNo || !className || !section) {
                rejected++;
                const reasons = [];
                if (!name) reasons.push('missing name');
                if (!admissionNo) reasons.push('missing admissionNo');
                if (!className) reasons.push(`invalid/missing class "${rawClass}"`);
                if (!section) reasons.push(`invalid/missing section "${rawSection}"`);
                errors.push(`Row ${rowNo}: ${reasons.join(', ')}.`);
                continue;
            }

            if (seenAdm.has(admissionNo)) {
                matched++;
                continue;
            }
            seenAdm.add(admissionNo);

            if (preview.length < 10) {
                preview.push({ admissionNo, name, className, section, fatherName, phone, email: email || null, dob: rawDob || null });
            }

            try {
                const existing = await prisma.student.findUnique({ where: { admissionNo } });
                if (existing) {
                    matched++;
                    continue;
                }

                if (dryRun) {
                    created++;
                    continue;
                }

                // Non-derivable random password until verified activation (never hardcoded 'Student@123'!)
                const userEmail = email || `${admissionNo.replace(/\s/g, '').toLowerCase()}@invalid.skpsps.local`;
                const randomPassword = crypto.randomBytes(24).toString('base64url');
                const hashedPwd = await bcrypt.hash(randomPassword, 10);

                await prisma.$transaction(async (tx) => {
                    const existingUser = await tx.user.findUnique({ where: { email: userEmail } });
                    const user = existingUser || await tx.user.create({
                        data: { name, email: userEmail, password: hashedPwd, role: 'student', isVerified: false }
                    });
                    // Uses ONLY verified Student Prisma schema fields!
                    await tx.student.create({
                        data: {
                            userId: user.id,
                            admissionNo,
                            class: className,
                            section,
                            parentName: fatherName,
                            phone,
                            address,
                            dob,
                        }
                    });
                });
                created++;
            } catch (rowErr) {
                rejected++;
                errors.push(`Row ${rowNo} ("${name}"): ${rowErr.code === 'P2002' ? 'Unique constraint conflict' : 'Import failed'}.`);
            }
        }

        res.json({
            success: true,
            dryRun,
            headers,
            total: records.length,
            imported: dryRun ? 0 : created,
            wouldCreate: created,
            skipped: matched,
            rejected,
            preview,
            message: dryRun
                ? `Dry run complete: ${created} ready to create, ${matched} matched/duplicates, ${rejected} rejected. No data written.`
                : `Import complete: ${created} created, ${matched} skipped/duplicates, ${rejected} rejected.`,
            errors: errors.slice(0, 50),
        });
    } catch (err) {
        console.error('Import error:', err.message);
        res.status(500).json(errorEnvelope({ code: 'IMPORT_FAILED', message: 'CSV import failed.', requestId: req.requestId }));
    }
});

// Download blank-safe template CSV (no Indore/fake real-looking PII!)
app.get('/api/import/template', auth, requireRole('admin'), (req, res) => {
    const template = [
        'AdmissionNo,StudentName,FatherName,MotherName,DateOfBirth,Mobile,Email,Address,ClassName,Section',
        'SAMPLE001,Example Student,Example Parent,,2012-04-15,,,School Test Address,Class V,A',
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="student_import_template.csv"');
    res.send(template);
});

/* =========================
   🚨 GLOBAL ERROR HANDLER
========================= */
app.use((err, req, res, next) => {
    const isDbError = err.message && (
        err.message.includes("Can't reach database") ||
        err.message.includes("connect ECONNREFUSED") ||
        err.message.includes("ENOTFOUND") ||
        err.message.includes("P1001") ||
        err.message.includes("P1002")
    );

    if (isDbError) {
        console.error('🔴 DB unreachable:', err.message);
        return res.status(503).json(errorEnvelope({
            code: 'DB_UNAVAILABLE',
            message: 'Database is currently unavailable. Please try again shortly.',
            requestId: req.requestId,
        }));
    }

    if (err.message === 'Origin not allowed by CORS') {
        return res.status(403).json(errorEnvelope({
            code: 'CORS_DENIED',
            message: 'Origin not allowed.',
            requestId: req.requestId,
        }));
    }

    console.error('🔴 Unhandled error:', err.message);
    res.status(500).json(errorEnvelope({
        code: 'INTERNAL_ERROR',
        message: 'Internal server error.',
        requestId: req.requestId,
    }));
});

/* =========================
   🚀 START SERVER (only when executed directly)
========================= */

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
}

module.exports = { app, mapClassStrict, mapSectionStrict };