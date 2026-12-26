'use strict'

/**
 * Reusable fictional fixture spec & disposable PostgreSQL helper for Agent 9
 * browser QA.
 *
 * Security rules:
 * - Strictly refuses to touch or drop any DB not matching /^ambition_auth_test_[0-9a-f]{16}$/.
 * - Uses clearly fictional names and reserved test phone numbers (+120255501xx).
 * - Never prints OTP codes, tokens, cookies, or secrets.
 */

const { randomBytes, createHmac, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const DISPOSABLE_DB_RE = /^ambition_auth_test_[0-9a-f]{16}$/

const VIEWPORTS = Object.freeze([
  { name: 'desktop-1440', width: 1440, height: 960 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
])

const FORBIDDEN_RESPONSE_KEYS = Object.freeze([
  'evidenceId',
  'storageKey',
  'captureId',
  'latitude',
  'longitude',
  'phoneLookup',
  'phoneProtected',
  'addressProtected',
  'proposedGuardianContact',
  'tokenDigest',
])

const PERSONAS = Object.freeze({
  admin: { role: 'ADMIN', name: 'Asha Admin', email: 'asha.admin@example.test', phone: '+12025550101' },
  teacherA: { role: 'TEACHER', name: 'Tarun Assigned', email: 'tarun.teacher@example.test', phone: '+12025550102' },
  teacherB: { role: 'TEACHER', name: 'Tara Unrelated', email: 'tara.teacher@example.test', phone: '+12025550103' },
  guardian: { role: 'GUARDIAN', name: 'Gopal Guardian', email: 'gopal.guardian@example.test', phone: '+12025550121' },
  studentFifty: {
    role: 'STUDENT',
    name: 'Aarav Fifty',
    email: 'aarav.fifty@example.test',
    phone: '+12025550111',
    fatherName: 'Fictional Parent One',
    level: 'CLASS_11',
  },
  studentAbsent: {
    role: 'STUDENT',
    name: 'Bhavna Absent',
    email: 'bhavna.absent@example.test',
    phone: '+12025550112',
    fatherName: 'Fictional Parent Two',
    level: 'CLASS_11',
  },
  studentZero: {
    role: 'STUDENT',
    name: 'Zara Zero',
    email: 'zara.zero@example.test',
    phone: '+12025550113',
    fatherName: 'Fictional Parent Three',
    level: 'CLASS_11',
  },
  studentUnavail: {
    role: 'STUDENT',
    name: 'Uma Unavail',
    email: 'uma.unavail@example.test',
    phone: '+12025550114',
    fatherName: 'Fictional Parent Four',
    level: 'CLASS_12',
  },
  studentPending: {
    role: 'STUDENT',
    name: 'Pranav Pending',
    email: 'pranav.pending@example.test',
    phone: '+12025550115',
    fatherName: 'Fictional Parent Five',
    level: 'CLASS_11',
  },
  studentExpired: {
    role: 'STUDENT',
    name: 'Eshan Expired',
    email: 'eshan.expired@example.test',
    phone: '+12025550116',
    fatherName: 'Fictional Parent Six',
    level: 'CLASS_11',
  },
})

const BATCH_PAYLOADS = Object.freeze({
  createMorningSample: {
    name: 'QA Organic Morning',
    classLevel: '11th',
    medium: 'ENGLISH',
    defaultStartTime: '07:00',
    defaultEndTime: '08:00',
    defaultWeekdays: ['MON', 'WED', 'FRI'],
    startsOn: '2027-01-04',
    endsOn: '2027-01-29',
    timeZone: 'Asia/Kolkata',
    plans: [
      {
        kind: 'ONE_TIME',
        totalPaise: '1500000',
        parts: [{ sequence: 1, amountPaise: '1500000', dueOn: '2027-01-11' }],
      },
      {
        kind: 'INSTALLMENT',
        totalPaise: '1600000',
        parts: [
          { sequence: 1, amountPaise: '800000', dueOn: '2027-01-11' },
          { sequence: 2, amountPaise: '800000', dueOn: '2027-02-11' },
        ],
      },
    ],
  },
  bulkJanuarySample: {
    from: '2027-01-01',
    to: '2027-01-31',
    excludeDates: ['2027-01-13'],
  },
})

const PROGRESS_WINDOW = Object.freeze({
  from: '2026-12-01T00:00:00.000Z',
  until: '2026-12-20T00:00:00.000Z',
})

function mac(authSecret, value) {
  return createHmac('sha256', authSecret).update('local:' + value).digest('hex')
}

function assertDisposableDbName(name) {
  if (!DISPOSABLE_DB_RE.test(name)) {
    throw new Error(`Refusing non-disposable database name: ${name}`)
  }
}

/**
 * Fetches the latest 6-digit OTP from the loopback LocalInbox for a phone suffix.
 * Never logs or returns the code outside the caller's verification request.
 */
async function fetchLocalOtp(inboxPort, phone) {
  const suffix = phone.slice(-4)
  const url = `http://127.0.0.1:${inboxPort}/`
  const res = await fetch(url, { headers: { 'cache-control': 'no-store' } })
  if (!res.ok) throw new Error(`Local OTP inbox returned ${res.status}`)
  const html = await res.text()
  const match = html.match(new RegExp(`Ending ${suffix} &mdash; <strong>([0-9]{6})</strong>`))
  if (!match) throw new Error(`No OTP entry found in LocalInbox for phone ending ${suffix}`)
  return match[1]
}

function assertNoForbiddenKeys(payload, contextLabel = 'response') {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
  for (const key of FORBIDDEN_RESPONSE_KEYS) {
    if (raw.includes(`"${key}"`)) {
      throw new Error(`Forbidden sensitive field "${key}" leaked in ${contextLabel}`)
    }
  }
}

/**
 * Creates a disposable DB name and migrates it using backend Prisma CLI.
 * Requires DATABASE_URL in process.env pointing to 127.0.0.1:5433 (e.g. from backend/.env).
 */
async function createDisposableDatabase(backendDir = path.resolve(__dirname, '../../../backend')) {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set (pointing to local 127.0.0.1:5433 Postgres)')
  }
  const baseUrl = new URL(process.env.DATABASE_URL)
  if (baseUrl.hostname !== '127.0.0.1') {
    throw new Error(`Refusing non-loopback Postgres host: ${baseUrl.hostname}`)
  }
  const dbName = 'ambition_auth_test_' + randomBytes(8).toString('hex')
  assertDisposableDbName(dbName)

  const { PrismaService } = require(path.join(backendDir, 'dist/database/prisma.service'))
  const adminDb = new PrismaService()
  await adminDb.$executeRawUnsafe('CREATE DATABASE ' + dbName)

  const testUrl = new URL(process.env.DATABASE_URL)
  testUrl.pathname = '/' + dbName
  testUrl.search = ''

  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: testUrl.href },
    stdio: 'ignore',
  })

  return {
    dbName,
    databaseUrl: testUrl.href,
    async drop() {
      assertDisposableDbName(dbName)
      try {
        await adminDb.$executeRawUnsafe('DROP DATABASE IF EXISTS ' + dbName + ' WITH (FORCE)')
      } finally {
        await adminDb.$disconnect()
      }
    },
  }
}

/**
 * Seeds sanitized fictional fixtures covering:
 * - Admin, Teacher A (assigned to Morning Alpha), Teacher B (unrelated), Guardian (linked to Aarav Fifty)
 * - Active students (incl. closedAt populated on activation!), Pending, Expired
 * - Two closed sessions + one cancelled + one open + one IST day-boundary session
 * - Attendance: Aarav Fifty = 1/2 PRESENT (50%), Bhavna Absent = 1/2 ABSENT / 1 UNMARKED, Zara Zero = 0/2 PRESENT (0%)
 * - Coursework: 2 assignments for Aarav Fifty with 1 completed (50%), 1 assignment for Zara Zero with 0 completed (0%)
 * - Empty batch (Evening Empty) for Uma Unavail -> unavailable (null) progress
 */
async function seedQaFixtures(db, authSecret) {
  const { FilePurpose, GuardianRelation, Level, Medium, Result, Role, Weekday } = require(
    path.resolve(__dirname, '../../../backend/dist/generated/prisma/client'),
  )
  const now = new Date()
  const day = 86_400_000

  async function upsertAccount(persona) {
    return db.account.create({
      data: {
        name: persona.name,
        email: persona.email,
        phoneLookup: mac(authSecret, 'phone:' + persona.phone),
        verifiedAt: now,
        grants: { create: { role: Role[persona.role], grantedAt: now } },
      },
      include: { grants: true },
    })
  }

  const admin = await upsertAccount(PERSONAS.admin)
  const teacherA = await upsertAccount(PERSONAS.teacherA)
  const teacherB = await upsertAccount(PERSONAS.teacherB)
  const guardian = await upsertAccount(PERSONAS.guardian)

  const batchMorning = await db.batch.create({
    data: {
      name: 'Morning Alpha',
      level: Level.CLASS_11,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 7, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 8, 0)),
      defaultWeekdays: [Weekday.MON, Weekday.WED, Weekday.FRI],
      startsOn: new Date(Date.UTC(2026, 11, 1)),
      endsOn: new Date(Date.UTC(2027, 2, 31)),
      timeZone: 'Asia/Kolkata',
    },
  })

  const batchEmpty = await db.batch.create({
    data: {
      name: 'Evening Unavailable',
      level: Level.CLASS_12,
      medium: Medium.HINDI,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 17, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 18, 0)),
      defaultWeekdays: [Weekday.TUE, Weekday.THU],
      startsOn: new Date(Date.UTC(2026, 11, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })

  const batchArchived = await db.batch.create({
    data: {
      name: 'Legacy Archived',
      level: Level.DROPPER,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 10, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 11, 0)),
      defaultWeekdays: [Weekday.SAT],
      startsOn: new Date(Date.UTC(2026, 0, 1)),
      timeZone: 'Asia/Kolkata',
      archivedAt: new Date(now.getTime() - 2 * day),
    },
  })

  const assignmentMorning = await db.teachingAssignment.create({
    data: { teacherId: teacherA.id, batchId: batchMorning.id, grantedAt: new Date('2026-12-01T00:00:00Z') },
  })

  async function createStudent(persona, registeredAt) {
    const account = await upsertAccount(persona)
    const student = await db.student.create({
      data: {
        accountId: account.id,
        fatherName: persona.fatherName,
        level: Level[persona.level],
        registeredAt,
      },
    })
    return { account, student }
  }

  const baseReg = Date.parse('2026-12-01T00:00:00.000Z')
  const sFifty = await createStudent(PERSONAS.studentFifty, new Date(baseReg + 1 * day))
  const sAbsent = await createStudent(PERSONAS.studentAbsent, new Date(baseReg + 2 * day))
  const sZero = await createStudent(PERSONAS.studentZero, new Date(baseReg + 3 * day))
  const sUnavail = await createStudent(PERSONAS.studentUnavail, new Date(baseReg + 4 * day))
  const sPending = await createStudent(PERSONAS.studentPending, new Date(baseReg + 5 * day))
  const sExpired = await createStudent(PERSONAS.studentExpired, new Date(baseReg + 6 * day))

  await db.guardianLink.create({
    data: {
      studentId: sFifty.student.id,
      guardianId: guardian.id,
      relation: GuardianRelation.FATHER,
      verifiedAt: new Date('2026-12-01T00:00:00Z'),
    },
  })

  // Active enrollment with closedAt set (choice closed on activation — MUST remain ACTIVE).
  const eFifty = await db.enrollment.create({
    data: {
      studentId: sFifty.student.id,
      batchId: batchMorning.id,
      selectedAt: new Date('2026-12-01T00:00:00Z'),
      startsAt: new Date('2026-12-02T00:00:00Z'),
      closedAt: new Date('2026-12-02T00:00:00Z'),
    },
  })
  const eAbsent = await db.enrollment.create({
    data: { studentId: sAbsent.student.id, batchId: batchMorning.id, startsAt: new Date('2026-12-02T00:00:00Z') },
  })
  const eZero = await db.enrollment.create({
    data: { studentId: sZero.student.id, batchId: batchMorning.id, startsAt: new Date('2026-12-02T00:00:00Z') },
  })
  await db.enrollment.create({
    data: { studentId: sUnavail.student.id, batchId: batchEmpty.id, startsAt: new Date('2026-12-02T00:00:00Z') },
  })
  await db.enrollment.create({
    data: { studentId: sPending.student.id, batchId: batchMorning.id, startsAt: null, closedAt: null },
  })
  await db.enrollment.create({
    data: {
      studentId: sExpired.student.id,
      batchId: batchMorning.id,
      startsAt: new Date('2026-11-01T00:00:00Z'),
      endsAt: new Date('2026-11-25T00:00:00Z'),
    },
  })

  // Sessions:
  // - sess1 (Dec 08, 07:00 IST): CLOSED
  // - sess2 (Dec 10, 07:00 IST): CLOSED
  // - sessCancelled (Dec 10, 14:00 IST): CANCELLED (excluded from totals)
  // - sessOpen (Dec 10, 16:00 IST): OPEN (unmarked)
  // - sessNextIstDay (Dec 10 19:00Z == Dec 11 00:30 IST): tests IST day boundary
  const sess1 = await db.classSession.create({
    data: {
      batchId: batchMorning.id,
      teacherId: teacherA.id,
      teachingAssignmentId: assignmentMorning.id,
      startsAt: new Date('2026-12-08T01:30:00Z'),
      endsAt: new Date('2026-12-08T02:30:00Z'),
      closesAt: new Date('2026-12-08T02:30:00Z'),
      closedAt: new Date('2026-12-08T02:35:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const sess2 = await db.classSession.create({
    data: {
      batchId: batchMorning.id,
      teacherId: teacherA.id,
      teachingAssignmentId: assignmentMorning.id,
      startsAt: new Date('2026-12-10T01:30:00Z'),
      endsAt: new Date('2026-12-10T02:30:00Z'),
      closesAt: new Date('2026-12-10T02:30:00Z'),
      closedAt: new Date('2026-12-10T02:35:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const sessCancelled = await db.classSession.create({
    data: {
      batchId: batchMorning.id,
      teacherId: teacherA.id,
      teachingAssignmentId: assignmentMorning.id,
      startsAt: new Date('2026-12-10T08:30:00Z'),
      endsAt: new Date('2026-12-10T09:30:00Z'),
      closesAt: new Date('2026-12-10T09:30:00Z'),
      cancelledAt: new Date('2026-12-10T07:00:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const sessOpen = await db.classSession.create({
    data: {
      batchId: batchMorning.id,
      teacherId: teacherA.id,
      teachingAssignmentId: assignmentMorning.id,
      startsAt: new Date('2026-12-10T10:30:00Z'),
      endsAt: new Date('2026-12-10T11:30:00Z'),
      closesAt: new Date('2026-12-10T11:30:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const sessNextIstDay = await db.classSession.create({
    data: {
      batchId: batchMorning.id,
      teacherId: teacherA.id,
      teachingAssignmentId: assignmentMorning.id,
      startsAt: new Date('2026-12-10T19:00:00Z'),
      endsAt: new Date('2026-12-10T20:00:00Z'),
      closesAt: new Date('2026-12-10T20:00:00Z'),
      locationPolicyVersion: 'v1',
    },
  })

  // Evidence asset (must never leak in attendance API reads).
  const ev = await db.asset.create({
    data: {
      ownerId: sFifty.account.id,
      purpose: FilePurpose.ATTENDANCE,
      storageKey: 'private/' + randomBytes(8).toString('hex'),
      mediaType: 'image/jpeg',
      bytes: 1024n,
      captureId: randomUUID(),
      captureIssuedAt: new Date('2026-12-08T01:30:00Z'),
    },
  })

  // Attendance matrix:
  // - sFifty: PRESENT on sess1, ABSENT on sess2 => 1/2 = 50%
  // - sAbsent: ABSENT on sess1, UNMARKED on sess2 (leaves unmarked visible on Dec 10)
  // - sZero: ABSENT on sess1, ABSENT on sess2 => 0/2 = 0%
  await db.attendance.createMany({
    data: [
      { sessionId: sess1.id, enrollmentId: eFifty.id, batchId: batchMorning.id, result: Result.PRESENT, evidenceId: ev.id },
      { sessionId: sess2.id, enrollmentId: eFifty.id, batchId: batchMorning.id, result: Result.ABSENT },
      { sessionId: sess1.id, enrollmentId: eAbsent.id, batchId: batchMorning.id, result: Result.ABSENT },
      { sessionId: sess1.id, enrollmentId: eZero.id, batchId: batchMorning.id, result: Result.ABSENT },
      { sessionId: sess2.id, enrollmentId: eZero.id, batchId: batchMorning.id, result: Result.ABSENT },
    ],
  })

  // Coursework: 2 assignments due inside PROGRESS_WINDOW for batchMorning:
  // - sFifty completes 1 of 2 => 50%
  // - sZero submits 1, completes 0 of 2 => 0%
  // - sUnavail in batchEmpty has 0 assignments => null (unavailable)
  const hw1 = await db.assignment.create({
    data: {
      batchId: batchMorning.id,
      authorId: teacherA.id,
      title: 'Stoichiometry Sheet 1',
      instructions: 'Solve fictional practice problems 1 to 10.',
      dueAt: new Date('2026-12-12T12:00:00Z'),
      publishedAt: new Date('2026-12-04T06:00:00Z'),
    },
  })
  const hw2 = await db.assignment.create({
    data: {
      batchId: batchMorning.id,
      authorId: teacherA.id,
      title: 'Thermodynamics Sheet 2',
      instructions: 'Solve fictional practice problems 11 to 20.',
      dueAt: new Date('2026-12-16T12:00:00Z'),
      publishedAt: new Date('2026-12-06T06:00:00Z'),
    },
  })
  const subFiftyAsset = await db.asset.create({
    data: {
      ownerId: sFifty.account.id,
      purpose: FilePurpose.SUBMISSION,
      storageKey: 'submission/2026/12/' + randomBytes(8).toString('hex') + '.pdf',
      mediaType: 'application/pdf',
      bytes: 256n,
      validatedAt: new Date('2026-12-11T09:00:00Z'),
    },
  })
  const subZeroAsset = await db.asset.create({
    data: {
      ownerId: sZero.account.id,
      purpose: FilePurpose.SUBMISSION,
      storageKey: 'submission/2026/12/' + randomBytes(8).toString('hex') + '.pdf',
      mediaType: 'application/pdf',
      bytes: 256n,
      validatedAt: new Date('2026-12-11T10:00:00Z'),
    },
  })
  await db.submission.createMany({
    data: [
      {
        assignmentId: hw1.id,
        enrollmentId: eFifty.id,
        batchId: batchMorning.id,
        assetId: subFiftyAsset.id,
        submittedAt: new Date('2026-12-11T09:05:00Z'),
        completedAt: new Date('2026-12-11T15:00:00Z'),
        reviewerId: teacherA.id,
      },
      {
        assignmentId: hw1.id,
        enrollmentId: eZero.id,
        batchId: batchMorning.id,
        assetId: subZeroAsset.id,
        submittedAt: new Date('2026-12-11T10:05:00Z'),
      },
    ],
  })

  return {
    accounts: { admin: admin.id, teacherA: teacherA.id, teacherB: teacherB.id, guardian: guardian.id },
    assignmentsMap: { morning: assignmentMorning.id },
    batches: { morning: batchMorning.id, empty: batchEmpty.id, archived: batchArchived.id },
    students: {
      fifty: sFifty.student.id,
      absent: sAbsent.student.id,
      zero: sZero.student.id,
      unavail: sUnavail.student.id,
      pending: sPending.student.id,
      expired: sExpired.student.id,
    },
    sessions: {
      closed1: sess1.id,
      closed2: sess2.id,
      cancelled: sessCancelled.id,
      open: sessOpen.id,
      nextIstDay: sessNextIstDay.id,
    },
    assignments: { hw1: hw1.id, hw2: hw2.id },
  }
}

module.exports = {
  VIEWPORTS,
  FORBIDDEN_RESPONSE_KEYS,
  PERSONAS,
  BATCH_PAYLOADS,
  PROGRESS_WINDOW,
  DISPOSABLE_DB_RE,
  assertDisposableDbName,
  assertNoForbiddenKeys,
  fetchLocalOtp,
  createDisposableDatabase,
  seedQaFixtures,
}
