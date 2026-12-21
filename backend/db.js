require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

// Legacy Express archive connector — Neon Serverless/WebSocket driver retired in Phase 3.
// Active SKP School OS 2.0 traffic uses Supabase PostgreSQL exclusively via @supabase/ssr.
// For isolated legacy tests, backend/tests/p0-containment.test.js stubs this module directly.
const prisma = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
});

module.exports = prisma;
