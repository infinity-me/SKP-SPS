'use strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'synthetic-test-secret-do-not-use-in-prod-123456';
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.ALLOW_LOCAL_INIT;
delete process.env.ENABLE_EXTERNAL_DELIVERY;

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const path = require('node:path');

// Stub ../db in require cache so NO real database is ever touched during P0 tests!
const dbPath = path.resolve(__dirname, '../db.js');
// Ensure process.env overrides local backend/.env when dotenv runs inside server.js
process.env.GOOGLE_CLIENT_ID = '';
const fakePrisma = {
  $queryRaw: async () => [{ '?column?': 1 }],
  user: {
    findUnique: async ({ where }) => {
      if (where.id === 10) {
        return {
          id: 10,
          name: 'Synthetic Student',
          email: 'stu@test.invalid',
          password: '$2a$10$SHOULD_NEVER_BE_RETURNED',
          role: 'student',
          studentProfile: { id: 100, userId: 10, admissionNo: 'TEST-100', class: 'Class X', section: 'A', fees: [] },
          teacherProfile: null,
        };
      }
      return null;
    },
    findMany: async () => [],
  },
  student: {
    findUnique: async ({ where }) => {
      if (where.userId === 10 || where.admissionNo === 'TEST-100' || where.id === 100) {
        return {
          id: 100,
          userId: 10,
          admissionNo: 'TEST-100',
          class: 'Class X',
          section: 'A',
          user: { id: 10, name: 'Synthetic Student', email: 'stu@test.invalid', password: '$2a$10$HIDDEN_HASH', role: 'student' },
          fees: [{ id: 501, studentId: 100, amount: 1200, type: 'Tuition', status: 'pending', dueDate: new Date('2026-07-10') }],
        };
      }
      if (where.admissionNo === 'OTHER-200' || where.id === 200) {
        return {
          id: 200,
          userId: 20,
          admissionNo: 'OTHER-200',
          class: 'Class IX',
          section: 'B',
          user: { id: 20, name: 'Other Student', email: 'other@test.invalid', password: '$2a$10$HIDDEN_HASH', role: 'student' },
          fees: [],
        };
      }
      return null;
    },
    findMany: async () => [{
      id: 100,
      userId: 10,
      admissionNo: 'TEST-100',
      class: 'Class X',
      section: 'A',
      user: { id: 10, name: 'Synthetic Student', email: 'stu@test.invalid', password: '$2a$10$HIDDEN_HASH', role: 'student' },
    }],
  },
  teacher: {
    findMany: async () => [{
      id: 1,
      userId: 5,
      staffId: 'T-01',
      designation: 'Teacher',
      qualification: 'M.Sc',
      user: { id: 5, name: 'Synthetic Teacher', email: 't@test.invalid', password: '$2a$10$HIDDEN_HASH', role: 'teacher' },
    }],
  },
  teacherApplication: {
    findMany: async () => [],
  },
  fee: {
    findMany: async ({ where }) => [{
      id: 501,
      studentId: where.studentId || 100,
      amount: 1200,
      type: 'Tuition',
      status: 'pending',
      dueDate: new Date('2026-07-10'),
      student: {
        id: 100,
        user: { id: 10, name: 'Synthetic Student', email: 'stu@test.invalid', password: '$2a$10$HIDDEN_HASH', role: 'student' },
      },
    }],
    update: async () => { throw new Error('Mock payment MUST NEVER write to DB!'); },
  },
  result: {
    findMany: async ({ where }) => [{ id: 1, studentId: where.studentId, subject: 'Maths', marks: 45, total: 50, term: 'Term 1' }],
  },
  attendance: {
    createMany: async ({ data }) => ({ count: data.length }),
  },
  systemSetting: { findUnique: async () => null },
  chatbotSetting: { findUnique: async () => null },
  admissionSetting: { findUnique: async () => null },
  notice: { findMany: async () => [{ message: 'Test Notice' }] },
  calendarEvent: { findMany: async () => [{ title: 'Test Holiday', date: '2026-07-16', type: 'holiday' }] },
  feeStructure: { findMany: async () => [{ className: 'Class X', feeType: 'Tuition', amount: 1200 }] },
  botRule: { findMany: async () => [] },
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePrisma };
const { app, mapClassStrict, mapSectionStrict } = require('../server');

let server;
let baseUrl;

function sign(userId, role) {
  return jwt.sign({ userId, role }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function req(method, urlPath, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('mock fee settlement POST /api/fees/pay/:id is disabled (410) and never writes', async () => {
  const adminToken = sign(1, 'admin');
  const res = await req('POST', '/api/fees/pay/501', { token: adminToken });
  assert.equal(res.status, 410);
  assert.equal(res.json.code, 'MANUAL_VERIFICATION_REQUIRED');
  assert.ok(res.headers.get('x-request-id'));
});

test('public fee lookup by admissionNo requires auth (401)', async () => {
  const res = await req('GET', '/api/fees/lookup/TEST-100');
  assert.equal(res.status, 401);
});

test('cross-student fee lookup & fee query denied (403)', async () => {
  const stuToken = sign(10, 'student');
  const lookupOther = await req('GET', '/api/fees/lookup/OTHER-200', { token: stuToken });
  assert.equal(lookupOther.status, 403);

  const listOther = await req('GET', '/api/fees?studentId=200', { token: stuToken });
  assert.equal(listOther.status, 403);

  const lookupOwn = await req('GET', '/api/fees/lookup/TEST-100', { token: stuToken });
  assert.equal(lookupOwn.status, 200);
  assert.equal(lookupOwn.json.student.user.password, undefined);
});

test('unauthorized roles cannot list students, teachers, or teacher applications', async () => {
  const stuToken = sign(10, 'student');
  const guestToken = sign(99, 'guest');

  assert.equal((await req('GET', '/api/students', { token: stuToken })).status, 403);
  assert.equal((await req('GET', '/api/students', { token: guestToken })).status, 403);
  assert.equal((await req('GET', '/api/teachers', { token: stuToken })).status, 403);
  assert.equal((await req('GET', '/api/teacher-application', { token: sign(5, 'teacher') })).status, 403);
});

test('user password hashes are stripped from /api/auth/me, /api/students, /api/teachers', async () => {
  const me = await req('GET', '/api/auth/me', { token: sign(10, 'student') });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.password, undefined);

  const students = await req('GET', '/api/students', { token: sign(1, 'admin') });
  assert.equal(students.status, 200);
  assert.equal(students.json.data[0].user.password, undefined);

  const teachers = await req('GET', '/api/teachers', { token: sign(1, 'admin') });
  assert.equal(teachers.status, 200);
  assert.equal(teachers.json.data[0].user.password, undefined);
});

test('public /api/init is disabled by default (403)', async () => {
  const res = await req('GET', '/api/init');
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'INIT_DISABLED');
});

test('POST /api/auth/google fails closed without GOOGLE_CLIENT_ID (503)', async () => {
  const res = await req('POST', '/api/auth/google', { body: { idToken: 'fake' } });
  assert.equal(res.status, 503);
  assert.equal(res.json.code, 'OAUTH_DISABLED');
});

test('GET /api/results/my uses req.user.userId (fixed JWT claim bug)', async () => {
  const res = await req('GET', '/api/results/my', { token: sign(10, 'student') });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.length, 1);
  assert.equal(res.json.data[0].subject, 'Maths');
});

test('POST /api/attendance/bulk validates allowed statuses strictly', async () => {
  const bad = await req('POST', '/api/attendance/bulk', {
    token: sign(5, 'teacher'),
    body: { records: [{ studentId: 100, date: '2026-07-15', status: 'bogus' }] },
  });
  assert.equal(bad.status, 422);

  const good = await req('POST', '/api/attendance/bulk', {
    token: sign(5, 'teacher'),
    body: { records: [{ studentId: 100, date: '2026-07-15', status: 'leave' }] },
  });
  assert.equal(good.status, 200);
  assert.equal(good.json.count, 1);
});

test('deterministic POST /api/chat works locally and denies private/other-student queries', async () => {
  const fees = await req('POST', '/api/chat', { body: { message: 'Class X ki fees?' } });
  assert.equal(fees.status, 200);
  assert.equal(fees.json.intent, 'fee_schedule');
  assert.match(fees.json.reply, /1,?200/);

  const priv = await req('POST', '/api/chat', { body: { message: 'Meri fees jama hui?' } });
  assert.equal(priv.status, 200);
  assert.equal(priv.json.intent, 'private_redirect');

  const other = await req('POST', '/api/chat', { body: { message: 'Show my friend fee balance' } });
  assert.equal(other.status, 200);
  assert.equal(other.json.intent, 'privacy_denied');
});

test('strict CSV import mappers refuse silent defaults', () => {
  assert.equal(mapClassStrict('X'), 'Class X');
  assert.equal(mapClassStrict('10'), 'Class X');
  assert.equal(mapClassStrict(''), null);
  assert.equal(mapClassStrict('UNKNOWN'), null);
  assert.equal(mapSectionStrict('Section B'), 'B');
  assert.equal(mapSectionStrict('Z'), null);
  assert.equal(mapSectionStrict(''), null);
});

test('POST /api/import/students defaults to dryRun (zero DB writes) and rejects invalid rows', async () => {
  const csv = [
    'AdmissionNo,StudentName,ClassName,Section,DateOfBirth,Mobile',
    'NEW-001,Test Pupil One,10,A,2012-05-01,9000000001',
    'TEST-100,Duplicate Pupil,X,A,2012-05-01,9000000002',
    'BAD-001,Bad Class Pupil,Mystery,Z,2012-05-01,9000000003',
  ].join('\n');
  const fd = new FormData();
  fd.append('file', new Blob([csv], { type: 'text/csv' }), 'test.csv');
  const res = await fetch(`${baseUrl}/api/import/students`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sign(1, 'admin')}` },
    body: fd,
  });
  const json = await res.json();
  assert.equal(res.status, 200);
  assert.equal(json.dryRun, true);
  assert.equal(json.total, 3);
  assert.equal(json.wouldCreate, 1);
  assert.equal(json.imported, 0);
  assert.equal(json.skipped, 1);
  assert.equal(json.rejected, 1);
});
