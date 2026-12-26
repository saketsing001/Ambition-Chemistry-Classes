const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { isBatchCurrentlyRunning } = require('../dist/modules/staff-overview/staff-overview.service')
const { FilePurpose, Level, Medium, PlanKind, Result, Role, Weekday } = require('../dist/generated/prisma/client')
const contract = require('../contracts/openapi.json')

const AUTH_SECRET = randomBytes(32).toString('hex')
const SESSION_COOKIE = '__Host-ambition'

function mac(value) {
  return createHmac('sha256', AUTH_SECRET).update('local:' + value).digest('hex')
}

async function createAccountAndSession(db, role, options = {}) {
  const now = new Date()
  const token = randomBytes(32).toString('base64url')
  const account = await db.account.create({
    data: {
      name: options.name ?? null,
      email: options.email ?? null,
      phoneLookup: randomBytes(16).toString('hex'),
      verifiedAt: now,
      grants: { create: { role, grantedAt: now } },
    },
    include: { grants: true },
  })
  const grant = account.grants[0]
  await db.authSession.create({
    data: {
      accountId: account.id,
      grantId: grant.id,
      role,
      tokenDigest: mac('session:' + token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    },
  })
  const staff = role === Role.ADMIN || role === Role.TEACHER
  const authHeader = staff
    ? { cookie: `${SESSION_COOKIE}=${token}` }
    : { authorization: `Bearer ${token}` }
  return { accountId: account.id, grantId: grant.id, token, authHeader }
}

async function request(base, path, options = {}) {
  const res = await fetch(base + path, {
    ...options,
    headers: {
      ...(options.body !== undefined && { 'content-type': 'application/json' }),
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  return { status: res.status, json, headers: res.headers }
}

function addDaysUtc(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

test('staff overview, staff batches, and announcements history HTTP integration', async t => {
  const adminDb = new PrismaService()
  const dbName = 'ambition_auth_test_' + randomBytes(8).toString('hex')
  await adminDb.$executeRawUnsafe('CREATE DATABASE ' + dbName)
  let app
  t.after(async () => {
    await app?.close()
    await adminDb.$executeRawUnsafe('DROP DATABASE ' + dbName)
    await adminDb.$disconnect()
  })

  const url = new URL(process.env.DATABASE_URL)
  url.pathname = '/' + dbName
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    NODE_ENV: 'test',
    OTP_PROVIDER: 'local',
    OTP_INBOX_PORT: '14009',
    AUTH_SECRET,
    OTP_RESEND_SECONDS: '2',
    OTP_MAX_ATTEMPTS: '3',
    OTP_EXPIRY_SECONDS: '300',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })

  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const base = (await app.getUrl()) + contract.servers[0].url

  const admin = await createAccountAndSession(db, Role.ADMIN, { name: 'Dr. Ananya Admin', email: 'admin@example.test' })
  const adminUnnamed = await createAccountAndSession(db, Role.ADMIN)
  const teacherA = await createAccountAndSession(db, Role.TEACHER, { name: 'Prof. Aarav Teacher', email: 'ta@example.test' })
  const teacherB = await createAccountAndSession(db, Role.TEACHER, { name: 'Prof. Meera Teacher', email: 'tb@example.test' })
  const studentActor = await createAccountAndSession(db, Role.STUDENT, { name: 'Student One' })
  const guardianActor = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian One' })

  // 1. Empty state returns null percentages (NOT 0%) and empty arrays.
  const emptyOverview = await request(base, '/staff/overview', { headers: admin.authHeader })
  assert.equal(emptyOverview.status, 200)
  assert.equal(emptyOverview.headers.get('cache-control'), 'no-store')
  assert.equal(emptyOverview.json.role, 'ADMIN')
  assert.equal(emptyOverview.json.staffName, 'Dr. Ananya Admin')
  assert.deepEqual(emptyOverview.json.counts, { activeStudentCount: 0, activeBatchCount: 0 })
  assert.deepEqual(emptyOverview.json.attendance, { present: 0, eligible: 0, percent: null })
  assert.deepEqual(emptyOverview.json.homework, { completed: 0, eligible: 0, percent: null })
  assert.equal(emptyOverview.json.upNext, null)
  assert.deepEqual(emptyOverview.json.todaysClasses, [])
  assert.equal(emptyOverview.json.weeklyTrends.length, 6)
  for (const w of emptyOverview.json.weeklyTrends) {
    assert.equal(w.attendance.percent, null)
    assert.equal(w.homework.percent, null)
  }
  assert.equal(emptyOverview.json.announcementsAvailable, true)
  assert.deepEqual(emptyOverview.json.recentAnnouncements, [])

  const unnamedOverview = await request(base, '/staff/overview', { headers: adminUnnamed.authHeader })
  assert.equal(unnamedOverview.status, 200)
  assert.equal(unnamedOverview.json.staffName, null)

  // Teacher with zero assignments gets empty scope and announcementsAvailable=false.
  const emptyTeacherOverview = await request(base, '/staff/overview', { headers: teacherA.authHeader })
  assert.equal(emptyTeacherOverview.status, 200)
  assert.equal(emptyTeacherOverview.json.role, 'TEACHER')
  assert.equal(emptyTeacherOverview.json.staffName, 'Prof. Aarav Teacher')
  assert.equal(emptyTeacherOverview.json.announcementsAvailable, false)
  assert.deepEqual(emptyTeacherOverview.json.recentAnnouncements, [])
  assert.deepEqual(emptyTeacherOverview.json.counts, { activeStudentCount: 0, activeBatchCount: 0 })

  const emptyTeacherBatches = await request(base, '/staff/batches', { headers: teacherA.authHeader })
  assert.equal(emptyTeacherBatches.status, 200)
  assert.deepEqual(emptyTeacherBatches.json, { items: [], total: 0 })

  // 2. Student / Guardian receive 403 on all new endpoints; Teacher receives 403 on GET /staff/announcements.
  for (const actor of [studentActor, guardianActor]) {
    for (const path of ['/staff/batches', `/staff/batches/${randomUUID()}`, '/staff/overview', '/staff/announcements']) {
      const r = await request(base, path, { headers: actor.authHeader })
      assert.equal(r.status, 403, `Expected 403 for ${path}`)
    }
  }
  const teacherAnnHistory = await request(base, '/staff/announcements', { headers: teacherA.authHeader })
  assert.equal(teacherAnnHistory.status, 403)

  // Unauthenticated gets 401.
  const unauth = await request(base, '/staff/overview')
  assert.equal(unauth.status, 401)

  // 3. Seed batches: Batch A (active with plan), Batch B (active without plan), Batch C (archived), Batch NY (different timezone).
  const now = new Date()
  const refDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)

  const batchA = await db.batch.create({
    data: {
      name: 'Class 12 Morning',
      level: Level.CLASS_12,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date('1970-01-01T08:00:00Z'),
      defaultEndTime: new Date('1970-01-01T09:30:00Z'),
      defaultWeekdays: [Weekday.MON, Weekday.WED, Weekday.FRI],
      startsOn: new Date(Date.UTC(2025, 0, 1)),
      timeZone: 'Asia/Kolkata',
      plans: {
        create: {
          kind: PlanKind.ONE_TIME,
          version: 1,
          totalPaise: 1500000n,
          parts: { create: { sequence: 1, amountPaise: 1500000n, dueOn: new Date(Date.UTC(2025, 0, 15)) } },
        },
      },
    },
  })
  const batchB = await db.batch.create({
    data: {
      name: 'Class 11 Hindi Evening',
      level: Level.CLASS_11,
      medium: Medium.HINDI,
      defaultStartTime: new Date('1970-01-01T16:00:00Z'),
      defaultEndTime: new Date('1970-01-01T17:30:00Z'),
      defaultWeekdays: [Weekday.TUE, Weekday.THU],
      startsOn: new Date(Date.UTC(2025, 0, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })
  const batchArchived = await db.batch.create({
    data: {
      name: 'Dropper Archived Batch',
      level: Level.DROPPER,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date('1970-01-01T10:00:00Z'),
      defaultEndTime: new Date('1970-01-01T11:30:00Z'),
      defaultWeekdays: [Weekday.SAT],
      startsOn: new Date(Date.UTC(2024, 0, 1)),
      timeZone: 'Asia/Kolkata',
      archivedAt: new Date(now.getTime() - 86_400_000),
    },
  })
  const batchNY = await db.batch.create({
    data: {
      name: 'TZ Boundary Batch',
      level: Level.CLASS_12,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date('1970-01-01T20:00:00Z'),
      defaultEndTime: new Date('1970-01-01T21:00:00Z'),
      defaultWeekdays: [Weekday.MON],
      startsOn: new Date(Date.UTC(2025, 0, 1)),
      timeZone: 'America/New_York',
    },
  })

  // Assign Teacher A to Batch A and Archived batch; Teacher B to Batch B.
  const assignA = await db.teachingAssignment.create({
    data: { teacherId: teacherA.accountId, batchId: batchA.id, grantedAt: new Date(now.getTime() - 10 * 86_400_000) },
  })
  await db.teachingAssignment.create({
    data: { teacherId: teacherA.accountId, batchId: batchArchived.id, grantedAt: new Date(now.getTime() - 10 * 86_400_000) },
  })
  await db.teachingAssignment.create({
    data: { teacherId: teacherB.accountId, batchId: batchB.id, grantedAt: new Date(now.getTime() - 10 * 86_400_000) },
  })

  // Create students:
  // s1 is actively enrolled in BOTH Batch A and Batch B (must count as 1 unique active student for Admin!).
  // s2 is pending in Batch A (startsAt=null -> must NOT count as active!).
  // s3, s4, s5 are actively enrolled in Batch B (for weighted 0/3 = 0% week test).
  // sArchOnly is actively enrolled ONLY in batchArchived -> must NOT inflate activeStudentCount!
  const makeStudent = async (name, level) => {
    const acc = await db.account.create({
      data: { name, phoneLookup: randomBytes(16).toString('hex'), verifiedAt: now },
    })
    return db.student.create({
      data: { accountId: acc.id, fatherName: 'Father Test', level },
    })
  }
  const s1 = await makeStudent('Rohan Shared', Level.CLASS_12)
  const s2 = await makeStudent('Kavya Pending', Level.CLASS_12)
  const s3 = await makeStudent('Neha B1', Level.CLASS_11)
  const s4 = await makeStudent('Vikram B2', Level.CLASS_11)
  const s5 = await makeStudent('Priya B3', Level.CLASS_11)
  const sArchOnly = await makeStudent('Archive Only Student', Level.DROPPER)

  const longAgo = new Date(now.getTime() - 60 * 86_400_000)
  const enrS1A = await db.enrollment.create({
    data: { studentId: s1.id, batchId: batchA.id, selectedAt: longAgo, startsAt: longAgo },
  })
  await db.enrollment.create({
    data: { studentId: s2.id, batchId: batchA.id, selectedAt: longAgo, startsAt: null },
  })
  const enrS1B = await db.enrollment.create({
    data: { studentId: s1.id, batchId: batchB.id, selectedAt: longAgo, startsAt: longAgo },
  })
  const enrS3B = await db.enrollment.create({
    data: { studentId: s3.id, batchId: batchB.id, selectedAt: longAgo, startsAt: longAgo },
  })
  const enrS4B = await db.enrollment.create({
    data: { studentId: s4.id, batchId: batchB.id, selectedAt: longAgo, startsAt: longAgo },
  })
  await db.enrollment.create({
    data: { studentId: s5.id, batchId: batchB.id, selectedAt: longAgo, startsAt: longAgo },
  })
  await db.enrollment.create({
    data: { studentId: sArchOnly.id, batchId: batchArchived.id, selectedAt: longAgo, startsAt: longAgo },
  })

  // 4. Verify GET /staff/batches (Admin sees all incl. archived & no-plan; Teacher sees scoped with plans: null).
  const adminBatchesAll = await request(base, '/staff/batches', { headers: admin.authHeader })
  assert.equal(adminBatchesAll.status, 200)
  assert.equal(adminBatchesAll.json.total, 4)
  const adminBatchA = adminBatchesAll.json.items.find(b => b.id === batchA.id)
  assert.equal(adminBatchA.activeStudentCount, 1) // pending s2 excluded
  assert.equal(adminBatchA.planCount, 1)
  assert.ok(Array.isArray(adminBatchA.plans) && adminBatchA.plans.length === 1)
  assert.deepEqual(adminBatchA.teachers, [{ id: teacherA.accountId, name: 'Prof. Aarav Teacher' }])
  assert.equal('email' in adminBatchA.teachers[0], false)

  const adminBatchesActive = await request(base, '/staff/batches?includeArchived=false', { headers: admin.authHeader })
  assert.equal(adminBatchesActive.status, 200)
  assert.equal(adminBatchesActive.json.total, 3)

  const adminFiltered = await request(base, '/staff/batches?classLevel=11th&medium=HINDI', { headers: admin.authHeader })
  assert.equal(adminFiltered.status, 200)
  assert.equal(adminFiltered.json.total, 1)
  assert.equal(adminFiltered.json.items[0].id, batchB.id)

  // Verify archived batch itself still reports its real enrollment count,
  // while GET /staff/overview excludes archived batches from counts.activeStudentCount.
  const adminArchived = adminBatchesAll.json.items.find(b => b.id === batchArchived.id)
  assert.equal(adminArchived.activeStudentCount, 1)

  const teacherABatches = await request(base, '/staff/batches', { headers: teacherA.authHeader })
  assert.equal(teacherABatches.status, 200)
  assert.equal(teacherABatches.json.total, 2)
  assert.ok(teacherABatches.json.items.every(b => b.plans === null))
  assert.ok(teacherABatches.json.items.some(b => b.id === batchArchived.id && b.archivedAt !== null))

  // Unassigned Teacher A gets 403 on Batch B and on random nonexistent batch ID (no existence leak).
  assert.equal((await request(base, `/staff/batches/${batchB.id}`, { headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${randomUUID()}`, { headers: teacherA.authHeader })).status, 403)

  // Assigned Teacher A gets 200 on archived batch with plans: null.
  const teacherArchivedDetail = await request(base, `/staff/batches/${batchArchived.id}`, { headers: teacherA.authHeader })
  assert.equal(teacherArchivedDetail.status, 200)
  assert.equal(teacherArchivedDetail.json.plans, null)
  assert.ok(teacherArchivedDetail.json.archivedAt)

  // 5. Attendance (two 50% metrics for Teacher A) + Weighted ratio (Admin must NOT average percentages!).
  // Use fixed reference date inside current past week so all sessions are closed and <= now.
  const past2Days = new Date(now.getTime() - 2 * 86_400_000)
  const past3Days = new Date(now.getTime() - 3 * 86_400_000)
  const past10Days = new Date(now.getTime() - 10 * 86_400_000)

  const sessA1 = await db.classSession.create({
    data: {
      batchId: batchA.id,
      teacherId: teacherA.accountId,
      teachingAssignmentId: assignA.id,
      startsAt: past2Days,
      endsAt: new Date(past2Days.getTime() + 3600_000),
      closesAt: new Date(past2Days.getTime() + 3600_000),
      closedAt: new Date(past2Days.getTime() + 3600_000),
      locationPolicyVersion: 'v1',
    },
  })
  const sessA2 = await db.classSession.create({
    data: {
      batchId: batchA.id,
      teacherId: teacherA.accountId,
      teachingAssignmentId: assignA.id,
      startsAt: past3Days,
      endsAt: new Date(past3Days.getTime() + 3600_000),
      closesAt: new Date(past3Days.getTime() + 3600_000),
      closedAt: new Date(past3Days.getTime() + 3600_000),
      locationPolicyVersion: 'v1',
    },
  })
  // Cancelled session in Batch A must NOT count in attendance or upNext.
  await db.classSession.create({
    data: {
      batchId: batchA.id,
      startsAt: new Date(now.getTime() + 3600_000),
      endsAt: new Date(now.getTime() + 7200_000),
      closesAt: new Date(now.getTime() + 7200_000),
      cancelledAt: now,
      locationPolicyVersion: 'v1',
    },
  })
  // Future active session in Batch A for upNext.
  const sessUpcoming = await db.classSession.create({
    data: {
      batchId: batchA.id,
      teacherId: teacherA.accountId,
      teachingAssignmentId: assignA.id,
      startsAt: new Date(now.getTime() + 2 * 3600_000),
      endsAt: new Date(now.getTime() + 3 * 3600_000),
      closesAt: new Date(now.getTime() + 3 * 3600_000),
      locationPolicyVersion: 'v1',
    },
  })
  // Earlier future session in ARCHIVED batch must NOT be chosen as upNext.
  await db.classSession.create({
    data: {
      batchId: batchArchived.id,
      startsAt: new Date(now.getTime() + 1800_000),
      endsAt: new Date(now.getTime() + 3600_000),
      closesAt: new Date(now.getTime() + 3600_000),
      locationPolicyVersion: 'v1',
    },
  })

  // Batch A attendance marks: 1 PRESENT (with evidence asset per DB check constraint), 1 ABSENT -> 50%
  const attendanceAsset = await db.asset.create({
    data: {
      ownerId: s1.accountId,
      purpose: FilePurpose.ATTENDANCE,
      storageKey: `attendance/2026/01/${randomUUID()}.jpg`,
      mediaType: 'image/jpeg',
      bytes: 2048n,
      validatedAt: past2Days,
      captureId: randomUUID(),
      captureIssuedAt: past2Days,
    },
  })
  await db.attendance.createMany({
    data: [
      { sessionId: sessA1.id, enrollmentId: enrS1A.id, batchId: batchA.id, result: Result.PRESENT, evidenceId: attendanceAsset.id, recordedAt: past2Days },
      { sessionId: sessA2.id, enrollmentId: enrS1A.id, batchId: batchA.id, result: Result.ABSENT, recordedAt: past3Days },
    ],
  })

  // Batch B attendance in an earlier week: 0 PRESENT, 3 ABSENT -> 0% (NOT null!)
  const sessB1 = await db.classSession.create({
    data: {
      batchId: batchB.id,
      startsAt: past10Days,
      endsAt: new Date(past10Days.getTime() + 3600_000),
      closesAt: new Date(past10Days.getTime() + 3600_000),
      closedAt: new Date(past10Days.getTime() + 3600_000),
      locationPolicyVersion: 'v1',
    },
  })
  await db.attendance.createMany({
    data: [
      { sessionId: sessB1.id, enrollmentId: enrS1B.id, batchId: batchB.id, result: Result.ABSENT, recordedAt: past10Days },
      { sessionId: sessB1.id, enrollmentId: enrS3B.id, batchId: batchB.id, result: Result.ABSENT, recordedAt: past10Days },
      { sessionId: sessB1.id, enrollmentId: enrS4B.id, batchId: batchB.id, result: Result.ABSENT, recordedAt: past10Days },
    ],
  })

  // 6. Homework for Batch A: 2 published assignments due in window (1 completed, 1 submitted-only -> NOT completed) => 50%!
  const hwAsset = await db.asset.create({
    data: {
      ownerId: s1.accountId,
      purpose: FilePurpose.SUBMISSION,
      storageKey: `submission/2026/01/${randomUUID()}.pdf`,
      mediaType: 'application/pdf',
      bytes: 1234n,
      validatedAt: past3Days,
    },
  })
  const hw1 = await db.assignment.create({
    data: {
      batchId: batchA.id,
      authorId: teacherA.accountId,
      title: 'Stoichiometry Sheet 1',
      instructions: 'Complete all problems.',
      publishedAt: past3Days,
      dueAt: past2Days,
    },
  })
  const hw2 = await db.assignment.create({
    data: {
      batchId: batchA.id,
      authorId: teacherA.accountId,
      title: 'Thermodynamics Sheet 2',
      instructions: 'Complete all problems.',
      publishedAt: past3Days,
      dueAt: past2Days,
    },
  })
  await db.submission.create({
    data: {
      assignmentId: hw1.id,
      enrollmentId: enrS1A.id,
      batchId: batchA.id,
      assetId: hwAsset.id,
      submittedAt: past2Days,
      completedAt: past2Days,
      reviewerId: teacherA.accountId,
    },
  })
  // Submitted-only must NOT count as completed.
  await db.submission.create({
    data: {
      assignmentId: hw2.id,
      enrollmentId: enrS1A.id,
      batchId: batchA.id,
      assetId: hwAsset.id,
      submittedAt: past2Days,
      completedAt: null,
    },
  })

  // 7. Timezone boundary check on a fixed date: 2026-06-15.
  // 2026-06-16T01:00:00Z is:
  //   - 2026-06-16 06:30 IST (Asia/Kolkata) -> NOT on 2026-06-15 in Kolkata
  //   - 2026-06-15 21:00 EDT (America/New_York) -> IS on 2026-06-15 in New York!
  const nySession = await db.classSession.create({
    data: {
      batchId: batchNY.id,
      startsAt: new Date('2026-06-16T01:00:00Z'),
      endsAt: new Date('2026-06-16T02:00:00Z'),
      closesAt: new Date('2026-06-16T02:00:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const kolkataSession = await db.classSession.create({
    data: {
      batchId: batchA.id,
      startsAt: new Date('2026-06-16T01:00:00Z'),
      endsAt: new Date('2026-06-16T02:00:00Z'),
      closesAt: new Date('2026-06-16T02:00:00Z'),
      locationPolicyVersion: 'v1',
    },
  })

  const tzOverview = await request(base, '/staff/overview?date=2026-06-15', { headers: admin.authHeader })
  assert.equal(tzOverview.status, 200)
  const tzClassIds = tzOverview.json.todaysClasses.map(c => c.sessionId)
  assert.ok(tzClassIds.includes(nySession.id), 'NY session belongs to 2026-06-15 in America/New_York')
  assert.ok(!tzClassIds.includes(kolkataSession.id), 'IST session belongs to 2026-06-16, not 2026-06-15')

  // 8. Seed 7 announcements to verify recent cap (5) + Admin pagination + Teacher isolation.
  for (let i = 1; i <= 7; i++) {
    await db.announcement.create({
      data: {
        authorId: admin.accountId,
        title: `Notice ${i}`,
        body: `Body ${i}`,
        createdAt: new Date(now.getTime() - (10 - i) * 60_000),
        batchTargets: { create: { batchId: batchA.id } },
        studentTargets: i === 7 ? { create: { studentId: s1.id } } : undefined,
      },
    })
  }

  // Verify Teacher A overview: two 50% metrics, announcements hidden, scoped counts!
  const teacherOverview = await request(base, `/staff/overview?date=${refDate}`, { headers: teacherA.authHeader })
  assert.equal(teacherOverview.status, 200)
  assert.equal(teacherOverview.json.counts.activeStudentCount, 1)
  assert.equal(teacherOverview.json.counts.activeBatchCount, 1) // Batch A active; Batch Archived excluded from activeBatchCount
  assert.deepEqual(teacherOverview.json.attendance, { present: 1, eligible: 2, percent: 50 })
  assert.deepEqual(teacherOverview.json.homework, { completed: 1, eligible: 2, percent: 50 })
  assert.equal(teacherOverview.json.upNext?.sessionId, sessUpcoming.id)
  assert.equal(teacherOverview.json.upNext?.teacherName, 'Prof. Aarav Teacher')
  assert.equal('room' in teacherOverview.json.upNext, false)
  assert.equal('topic' in teacherOverview.json.upNext, false)
  assert.equal(teacherOverview.json.announcementsAvailable, false)
  assert.deepEqual(teacherOverview.json.recentAnnouncements, [])

  // Verify Admin overview: unique active student count = 4 (s1 deduplicated, s2 pending excluded),
  // activeBatchCount = 3 (batchArchived excluded), weighted attendance = 1/5 = 20% (NOT avg of 50% and 0% = 25%!),
  // and recentAnnouncements capped at 5.
  const adminOverview = await request(base, `/staff/overview?date=${refDate}`, { headers: admin.authHeader })
  assert.equal(adminOverview.status, 200)
  assert.equal(adminOverview.json.counts.activeStudentCount, 4)
  assert.equal(adminOverview.json.counts.activeBatchCount, 3)
  assert.deepEqual(adminOverview.json.attendance, { present: 1, eligible: 5, percent: 20 })
  assert.deepEqual(adminOverview.json.homework, { completed: 1, eligible: 2, percent: 50 })
  assert.equal(adminOverview.json.announcementsAvailable, true)
  assert.equal(adminOverview.json.recentAnnouncements.length, 5)
  assert.equal(adminOverview.json.recentAnnouncements[0].title, 'Notice 7')
  assert.equal(adminOverview.json.recentAnnouncements[0].studentTargetCount, 1)
  assert.equal(adminOverview.json.recentAnnouncements[0].batchTargetCount, 1)

  // Verify Teacher B sees 0/3 = 0% attendance (real 0%, NOT null!) and null homework (unavailable).
  const teacherBOverview = await request(base, `/staff/overview?date=${refDate}`, { headers: teacherB.authHeader })
  assert.equal(teacherBOverview.status, 200)
  assert.deepEqual(teacherBOverview.json.attendance, { present: 0, eligible: 3, percent: 0 })
  assert.deepEqual(teacherBOverview.json.homework, { completed: 0, eligible: 0, percent: null })

  // 9. Verify Admin GET /staff/announcements pagination and invalid cursor.
  const page1 = await request(base, '/staff/announcements?limit=3', { headers: admin.authHeader })
  assert.equal(page1.status, 200)
  assert.equal(page1.json.total, 7)
  assert.equal(page1.json.items.length, 3)
  assert.deepEqual(page1.json.items.map(i => i.title), ['Notice 7', 'Notice 6', 'Notice 5'])
  assert.equal(page1.json.items[0].authorName, 'Dr. Ananya Admin')
  assert.ok(page1.json.nextCursor)

  const page2 = await request(base, `/staff/announcements?limit=3&cursor=${encodeURIComponent(page1.json.nextCursor)}`, { headers: admin.authHeader })
  assert.equal(page2.status, 200)
  assert.deepEqual(page2.json.items.map(i => i.title), ['Notice 4', 'Notice 3', 'Notice 2'])

  const page3 = await request(base, `/staff/announcements?limit=3&cursor=${encodeURIComponent(page2.json.nextCursor)}`, { headers: admin.authHeader })
  assert.equal(page3.status, 200)
  assert.deepEqual(page3.json.items.map(i => i.title), ['Notice 1'])
  assert.equal(page3.json.nextCursor, null)

  assert.equal((await request(base, '/staff/announcements?cursor=not-valid', { headers: admin.authHeader })).status, 400)

  // 10. Concurrent reads return consistent snapshots with zero errors.
  const concurrent = await Promise.all([
    request(base, `/staff/overview?date=${refDate}`, { headers: admin.authHeader }),
    request(base, `/staff/overview?date=${refDate}`, { headers: teacherA.authHeader }),
    request(base, '/staff/batches', { headers: admin.authHeader }),
    request(base, '/staff/batches', { headers: teacherA.authHeader }),
    request(base, '/staff/announcements?limit=5', { headers: admin.authHeader }),
  ])
  for (const res of concurrent) {
    assert.equal(res.status, 200)
  }

  // 11. Revoke Teacher A's assignment to Batch A -> access lost immediately!
  await db.teachingAssignment.update({
    where: { id: assignA.id },
    data: { revokedAt: new Date() },
  })
  assert.equal((await request(base, `/staff/batches/${batchA.id}`, { headers: teacherA.authHeader })).status, 403)
  const revokedOverview = await request(base, `/staff/overview?date=${refDate}`, { headers: teacherA.authHeader })
  assert.equal(revokedOverview.status, 200)
  assert.equal(revokedOverview.json.counts.activeBatchCount, 0) // only archived batch remains
  assert.equal(revokedOverview.json.counts.activeStudentCount, 0)
  assert.deepEqual(revokedOverview.json.attendance, { present: 0, eligible: 0, percent: null })
  assert.deepEqual(revokedOverview.json.homework, { completed: 0, eligible: 0, percent: null })

  // 12. Active batch KPI accounting: future, expired, archived, currently running, and timezone boundaries.
  // Test pure timezone boundary deterministically at 2026-12-26T02:00:00Z
  // (Asia/Kolkata = 2026-12-26, America/Los_Angeles = 2026-12-25).
  const crossMidnightInstant = new Date('2026-12-26T02:00:00Z')
  assert.equal(
    isBatchCurrentlyRunning({
      archivedAt: null,
      startsOn: new Date(Date.UTC(2026, 11, 20)),
      endsOn: new Date(Date.UTC(2026, 11, 25)),
      timeZone: 'America/Los_Angeles',
    }, crossMidnightInstant),
    true,
    'LA batch ending 2026-12-25 is still running at 2026-12-26T02:00Z',
  )
  assert.equal(
    isBatchCurrentlyRunning({
      archivedAt: null,
      startsOn: new Date(Date.UTC(2026, 11, 20)),
      endsOn: new Date(Date.UTC(2026, 11, 25)),
      timeZone: 'Asia/Kolkata',
    }, crossMidnightInstant),
    false,
    'IST batch ending 2026-12-25 has already ended at 2026-12-26T02:00Z',
  )
  assert.equal(
    isBatchCurrentlyRunning({
      archivedAt: null,
      startsOn: new Date(Date.UTC(2026, 11, 26)),
      endsOn: null,
      timeZone: 'Asia/Kolkata',
    }, crossMidnightInstant),
    true,
    'IST batch starting 2026-12-26 is running at 2026-12-26T02:00Z',
  )
  assert.equal(
    isBatchCurrentlyRunning({
      archivedAt: null,
      startsOn: new Date(Date.UTC(2026, 11, 26)),
      endsOn: null,
      timeZone: 'America/Los_Angeles',
    }, crossMidnightInstant),
    false,
    'LA batch starting 2026-12-26 has not started yet at 2026-12-26T02:00Z',
  )
  assert.equal(
    isBatchCurrentlyRunning({
      archivedAt: new Date(Date.UTC(2026, 11, 20)),
      startsOn: new Date(Date.UTC(2026, 0, 1)),
      endsOn: null,
      timeZone: 'Asia/Kolkata',
    }, crossMidnightInstant),
    false,
    'Archived batch is never running',
  )

  // HTTP verification: create a future batch and an expired batch each with an active enrollment.
  const futureStarts = addDaysUtc(refDate, 5)
  const expiredEnds = addDaysUtc(refDate, -5)
  const batchFuture = await db.batch.create({
    data: {
      name: 'Future Upcoming Batch',
      level: Level.CLASS_11,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date('1970-01-01T08:00:00Z'),
      defaultEndTime: new Date('1970-01-01T09:00:00Z'),
      defaultWeekdays: [Weekday.MON],
      startsOn: new Date(futureStarts + 'T00:00:00Z'),
      timeZone: 'Asia/Kolkata',
    },
  })
  const batchExpired = await db.batch.create({
    data: {
      name: 'Expired Past Batch',
      level: Level.CLASS_12,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date('1970-01-01T10:00:00Z'),
      defaultEndTime: new Date('1970-01-01T11:00:00Z'),
      defaultWeekdays: [Weekday.TUE],
      startsOn: new Date(Date.UTC(2025, 0, 1)),
      endsOn: new Date(expiredEnds + 'T00:00:00Z'),
      timeZone: 'Asia/Kolkata',
    },
  })
  const sFutureOnly = await makeStudent('Future Only Student', Level.CLASS_11)
  const sExpiredOnly = await makeStudent('Expired Only Student', Level.CLASS_12)
  await db.enrollment.create({
    data: { studentId: sFutureOnly.id, batchId: batchFuture.id, selectedAt: longAgo, startsAt: longAgo },
  })
  await db.enrollment.create({
    data: { studentId: sExpiredOnly.id, batchId: batchExpired.id, selectedAt: longAgo, startsAt: longAgo },
  })

  // On refDate: future and expired batches + their students must NOT be counted!
  const kpiToday = await request(base, `/staff/overview?date=${refDate}`, { headers: admin.authHeader })
  assert.equal(kpiToday.status, 200)
  assert.equal(kpiToday.json.counts.activeBatchCount, 3, 'Only A, B, NY are running on refDate')
  assert.equal(kpiToday.json.counts.activeStudentCount, 4, 'Future/expired/archived students excluded on refDate')

  // On futureStarts: future batch IS running (4 batches, 5 students); expired stays excluded!
  const kpiFuture = await request(base, `/staff/overview?date=${futureStarts}`, { headers: admin.authHeader })
  assert.equal(kpiFuture.status, 200)
  assert.equal(kpiFuture.json.counts.activeBatchCount, 4, 'Future batch included when date >= startsOn')
  assert.equal(kpiFuture.json.counts.activeStudentCount, 5, 'Future student included when date >= startsOn')

  // On expiredEnds: expired batch IS running (4 batches, 5 students); future stays excluded!
  const kpiExpiredBoundary = await request(base, `/staff/overview?date=${expiredEnds}`, { headers: admin.authHeader })
  assert.equal(kpiExpiredBoundary.status, 200)
  assert.equal(kpiExpiredBoundary.json.counts.activeBatchCount, 4, 'Expired batch included on its exact endsOn boundary')
  assert.equal(kpiExpiredBoundary.json.counts.activeStudentCount, 5, 'Expired student included on its exact endsOn boundary')

  // On expiredEnds + 1: expired batch is excluded again!
  const kpiAfterExpired = await request(base, `/staff/overview?date=${addDaysUtc(expiredEnds, 1)}`, { headers: admin.authHeader })
  assert.equal(kpiAfterExpired.status, 200)
  assert.equal(kpiAfterExpired.json.counts.activeBatchCount, 3, 'Expired batch excluded after endsOn')
  assert.equal(kpiAfterExpired.json.counts.activeStudentCount, 4, 'Expired student excluded after endsOn')

  // With omitted date (evaluated per batch timeZone against now):
  // still excludes future, expired, and archived batches!
  const kpiNoDate = await request(base, '/staff/overview', { headers: admin.authHeader })
  assert.equal(kpiNoDate.status, 200)
  assert.equal(kpiNoDate.json.counts.activeBatchCount, 3)
  assert.equal(kpiNoDate.json.counts.activeStudentCount, 4)

  // Clean up: also verify empty running batches case on a date before 2025-01-01 (no running batches -> 0 students).
  const kpiPreHistory = await request(base, '/staff/overview?date=2024-06-01', { headers: admin.authHeader })
  assert.equal(kpiPreHistory.status, 200)
  assert.equal(kpiPreHistory.json.counts.activeBatchCount, 0)
  assert.equal(kpiPreHistory.json.counts.activeStudentCount, 0)
})
