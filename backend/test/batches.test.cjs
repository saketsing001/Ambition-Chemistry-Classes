const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { Role, Level, Medium, Weekday } = require('../dist/generated/prisma/client')
const contract = require('../contracts/openapi.json')

const AUTH_SECRET = randomBytes(32).toString('hex')
const SESSION_COOKIE = '__Host-ambition'

function digestSession(token) {
  return createHmac('sha256', AUTH_SECRET).update('local:session:' + token).digest('hex')
}

async function createAccountAndSession(db, role) {
  const now = new Date()
  const token = randomBytes(32).toString('base64url')
  const account = await db.account.create({
    data: {
      phoneLookup: randomBytes(16).toString('hex'),
      verifiedAt: now,
      grants: {
        create: { role, grantedAt: now },
      },
    },
    include: { grants: true },
  })
  const grant = account.grants[0]
  await db.authSession.create({
    data: {
      accountId: account.id,
      grantId: grant.id,
      role,
      tokenDigest: digestSession(token),
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    },
  })
  const staff = role === Role.ADMIN || role === Role.TEACHER
  const authHeader = staff
    ? { cookie: `${SESSION_COOKIE}=${token}` }
    : { authorization: `Bearer ${token}` }
  return { accountId: account.id, grantId: grant.id, token, authHeader }
}

async function issueNewGrantSession(db, accountId, role) {
  const now = new Date()
  const token = randomBytes(32).toString('base64url')
  const grant = await db.roleGrant.create({
    data: { accountId, role, grantedAt: now },
  })
  await db.authSession.create({
    data: {
      accountId,
      grantId: grant.id,
      role,
      tokenDigest: digestSession(token),
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    },
  })
  const staff = role === Role.ADMIN || role === Role.TEACHER
  const authHeader = staff
    ? { cookie: `${SESSION_COOKIE}=${token}` }
    : { authorization: `Bearer ${token}` }
  return { accountId, grantId: grant.id, token, authHeader }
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

const ONE_TIME_PLAN = {
  kind: 'ONE_TIME',
  totalPaise: '1500000',
  parts: [{ sequence: 1, amountPaise: '1500000', dueOn: '2027-01-11' }],
}

const INSTALLMENT_PLAN = {
  kind: 'INSTALLMENT',
  totalPaise: '1600000',
  parts: [
    { sequence: 2, amountPaise: '800000', dueOn: '2027-02-11' },
    { sequence: 1, amountPaise: '800000', dueOn: '2027-01-11' },
  ],
}

test('batches and scheduling HTTP integration on disposable local PostgreSQL', async t => {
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
    OTP_INBOX_PORT: '14002',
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

  const admin = await createAccountAndSession(db, Role.ADMIN)
  const teacherA = await createAccountAndSession(db, Role.TEACHER)
  const teacherB = await createAccountAndSession(db, Role.TEACHER)
  const studentEnrolled = await createAccountAndSession(db, Role.STUDENT)
  const studentPending = await createAccountAndSession(db, Role.STUDENT)
  const guardian = await createAccountAndSession(db, Role.GUARDIAN)

  // Public catalogue starts empty.
  const emptyList = await request(base, '/batches')
  assert.equal(emptyList.status, 200)
  assert.deepEqual(emptyList.json, [])

  const morningBatchInput = {
    name: '  Chemistry Morning Alpha  ',
    classLevel: '11th',
    medium: 'ENGLISH',
    defaultStartTime: '07:00',
    defaultEndTime: '08:00',
    defaultWeekdays: ['WED', 'MON', 'FRI'],
    startsOn: '2027-01-04',
    endsOn: '2027-01-29',
    timeZone: 'Asia/Kolkata',
    plans: [ONE_TIME_PLAN, INSTALLMENT_PLAN],
  }

  // Authz checks on batch writes.
  assert.equal((await request(base, '/staff/batches', { method: 'POST', body: morningBatchInput })).status, 401)
  assert.equal((await request(base, '/staff/batches', { method: 'POST', body: morningBatchInput, headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/batches', { method: 'POST', body: morningBatchInput, headers: studentEnrolled.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/batches', { method: 'POST', body: morningBatchInput, headers: guardian.authHeader })).status, 403)

  // Validation: structured timing, medium, weekdays, date ranges, unknown fields, and fee plans.
  const invalidBatches = [
    { ...morningBatchInput, timing: 'Mon/Wed/Fri 07:00-08:00' }, // legacy free-text rejected
    { ...morningBatchInput, archivedAt: '2027-01-01T00:00:00Z' },
    { ...morningBatchInput, name: '   ' },
    { ...morningBatchInput, classLevel: 'CLASS_11' },
    { ...morningBatchInput, medium: 'BENGALI' },
    { ...morningBatchInput, defaultStartTime: '7:00' },
    { ...morningBatchInput, defaultEndTime: '07:00' },
    { ...morningBatchInput, defaultEndTime: '06:30' },
    { ...morningBatchInput, defaultWeekdays: [] },
    { ...morningBatchInput, defaultWeekdays: ['MON', 'MON'] },
    { ...morningBatchInput, defaultWeekdays: ['MONDAY'] },
    { ...morningBatchInput, startsOn: '2027-02-30' },
    { ...morningBatchInput, endsOn: '2027-01-01' },
    { ...morningBatchInput, timeZone: 'Mars/Olympus_Mons' },
    { ...morningBatchInput, plans: [{ kind: 'ONE_TIME', totalPaise: 1500000, parts: [{ sequence: 1, amountPaise: '1500000', dueOn: '2027-01-11' }] }] },
    { ...morningBatchInput, plans: [{ kind: 'ONE_TIME', totalPaise: '1500000', parts: [{ sequence: 1, amountPaise: '1400000', dueOn: '2027-01-11' }] }] },
    { ...morningBatchInput, plans: [{ kind: 'ONE_TIME', totalPaise: '100', parts: [{ sequence: 1, amountPaise: '50', dueOn: '2027-01-11' }, { sequence: 2, amountPaise: '50', dueOn: '2027-02-11' }] }] },
    { ...morningBatchInput, plans: [{ kind: 'INSTALLMENT', totalPaise: '100', parts: [{ sequence: 1, amountPaise: '100', dueOn: '2027-01-11' }] }] },
    { ...morningBatchInput, plans: [{ kind: 'INSTALLMENT', totalPaise: '100', parts: [{ sequence: 1, amountPaise: '50', dueOn: '2027-01-11' }, { sequence: 3, amountPaise: '50', dueOn: '2027-02-11' }] }] },
    { ...morningBatchInput, plans: [{ kind: 'INSTALLMENT', totalPaise: '100', parts: [{ sequence: 1, amountPaise: '50', dueOn: '2027-02-11' }, { sequence: 2, amountPaise: '50', dueOn: '2027-01-11' }] }] },
    { ...morningBatchInput, plans: [ONE_TIME_PLAN, ONE_TIME_PLAN] },
  ]
  for (const payload of invalidBatches) {
    const res = await request(base, '/staff/batches', { method: 'POST', body: payload, headers: admin.authHeader })
    assert.equal(res.status, 400, `Expected 400 for invalid batch: ${JSON.stringify(payload)}`)
    assert.ok(res.json?.error?.code)
  }

  // Concurrent identical creates with Idempotency-Key create exactly one batch.
  const [c1, c2] = await Promise.all([
    request(base, '/staff/batches', { method: 'POST', body: morningBatchInput, headers: { ...admin.authHeader, 'idempotency-key': 'create-morning-1' } }),
    request(base, '/staff/batches', { method: 'POST', body: morningBatchInput, headers: { ...admin.authHeader, 'idempotency-key': 'create-morning-1' } }),
  ])
  assert.deepEqual([c1.status, c2.status].sort(), [200, 201])
  assert.equal(c1.json.id, c2.json.id)
  assert.equal(c1.json.name, 'Chemistry Morning Alpha')
  assert.equal(c1.json.medium, 'ENGLISH')
  assert.deepEqual(c1.json.defaultWeekdays, ['MON', 'WED', 'FRI'])
  assert.equal(c1.json.defaultStartTime, '07:00')
  assert.equal(c1.json.defaultEndTime, '08:00')
  assert.equal(c1.json.endsOn, '2027-01-29')
  assert.equal(await db.batch.count(), 1)

  const morningId = c1.json.id
  const originalInstallment = c1.json.plans.find(p => p.kind === 'INSTALLMENT')

  // Changed payload under same key conflicts.
  const keyConflict = await request(base, '/staff/batches', {
    method: 'POST',
    body: { ...morningBatchInput, name: 'Different' },
    headers: { ...admin.authHeader, 'idempotency-key': 'create-morning-1' },
  })
  assert.equal(keyConflict.status, 409)
  assert.equal(keyConflict.json.error.code, 'IDEMPOTENCY_CONFLICT')

  // Evening batch for SAME class level, Hindi medium, initially WITHOUT a fee plan (hidden from public catalogue!).
  const eveningNoPlan = await request(base, '/staff/batches', {
    method: 'POST',
    body: {
      name: 'Chemistry Evening Hindi',
      classLevel: '11th',
      medium: 'HINDI',
      defaultStartTime: '17:00',
      defaultEndTime: '18:00',
      defaultWeekdays: ['TUE', 'THU', 'SAT'],
      startsOn: '2027-01-01',
      timeZone: 'Asia/Kolkata',
    },
    headers: admin.authHeader,
  })
  assert.equal(eveningNoPlan.status, 201)
  const eveningId = eveningNoPlan.json.id
  assert.equal((await request(base, `/batches/${eveningId}`)).status, 404)
  assert.equal((await request(base, '/batches')).json.length, 1)

  // Add a fee plan to evening batch -> becomes visible publicly and filterable by medium.
  const eveningWithPlan = await request(base, `/staff/batches/${eveningId}`, {
    method: 'PATCH',
    body: { plans: [ONE_TIME_PLAN] },
    headers: admin.authHeader,
  })
  assert.equal(eveningWithPlan.status, 200)
  const publicAll = await request(base, '/batches')
  assert.equal(publicAll.status, 200)
  assert.equal(publicAll.json.length, 2)
  assert.deepEqual(
    Object.keys(publicAll.json[0]).sort(),
    ['classLevel', 'defaultEndTime', 'defaultStartTime', 'defaultWeekdays', 'endsOn', 'id', 'medium', 'name', 'startsOn', 'timeZone'],
  )
  const hindiOnly = await request(base, '/batches?classLevel=11th&medium=HINDI')
  assert.equal(hindiOnly.status, 200)
  assert.equal(hindiOnly.json.length, 1)
  assert.equal(hindiOnly.json[0].id, eveningId)
  assert.equal((await request(base, '/batches?medium=INVALID')).status, 400)

  // PATCH cross-field validation against persisted state.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { defaultStartTime: '08:30' }, headers: admin.authHeader })).status,
    400,
  )
  assert.equal(
    (await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { endsOn: '2027-01-02' }, headers: admin.authHeader })).status,
    400,
  )

  // Fee plan versioning retires v1 without modifying it.
  const patchPlanRes = await request(base, `/staff/batches/${morningId}`, {
    method: 'PATCH',
    body: {
      plans: [
        {
          kind: 'INSTALLMENT',
          totalPaise: '1800000',
          parts: [
            { sequence: 1, amountPaise: '600000', dueOn: '2027-01-11' },
            { sequence: 2, amountPaise: '600000', dueOn: '2027-02-11' },
            { sequence: 3, amountPaise: '600000', dueOn: '2027-03-11' },
          ],
        },
      ],
    },
    headers: admin.authHeader,
  })
  assert.equal(patchPlanRes.status, 200)
  const oldPlan = await db.feePlan.findUnique({ where: { id: originalInstallment.id }, include: { parts: true } })
  assert.ok(oldPlan.retiredAt instanceof Date)
  assert.equal(oldPlan.totalPaise.toString(), '1600000')
  assert.equal(oldPlan.parts.length, 2)
  const morningDetail = await request(base, `/batches/${morningId}`)
  assert.equal(morningDetail.status, 200)
  assert.equal(morningDetail.json.plans.find(p => p.kind === 'INSTALLMENT').version, 2)

  // Archive/restore visibility.
  assert.equal((await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { archived: true }, headers: admin.authHeader })).status, 200)
  assert.equal((await request(base, `/batches/${morningId}`)).status, 404)
  assert.equal((await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { archived: false }, headers: admin.authHeader })).status, 200)
  assert.equal((await request(base, `/batches/${morningId}`)).status, 200)

  // Assign teacherA to BOTH morning and evening batches (teacherB stays unassigned!).
  await db.teachingAssignment.createMany({
    data: [
      { teacherId: teacherA.accountId, batchId: morningId },
      { teacherId: teacherA.accountId, batchId: eveningId },
    ],
  })

  // Unassigned teacherB cannot manage or view batch schedules.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions`, { headers: teacherB.authHeader })).status,
    403,
  )
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions/bulk`, {
      method: 'POST',
      body: { from: '2027-01-01', to: '2027-01-31' },
      headers: teacherB.authHeader,
    })).status,
    403,
  )

  // Student and guardian cannot hit staff scheduling routes.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions`, { headers: studentEnrolled.authHeader })).status,
    403,
  )
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions`, { headers: guardian.authHeader })).status,
    403,
  )

  // TeacherA cannot assign teacherB to a session.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions/bulk`, {
      method: 'POST',
      body: { from: '2027-01-04', to: '2027-01-06', teacherId: teacherB.accountId },
      headers: teacherA.authHeader,
    })).status,
    403,
  )

  // Bulk monthly generation by assigned teacherA:
  // Morning batch runs 2027-01-04 .. 2027-01-29, MON/WED/FRI -> 12 matching weekdays.
  // Requesting full month Jan 1 - Jan 31: Fri Jan 1 is out of range (skippedOutOfRangeDates: 1).
  // Excluding Wed Jan 13 (holiday) -> skippedHolidayDates: 1, createdCount: 11!
  const bulkBody = {
    from: '2027-01-01',
    to: '2027-01-31',
    excludeDates: ['2027-01-13'],
  }
  const [b1, b2] = await Promise.all([
    request(base, `/staff/batches/${morningId}/sessions/bulk`, {
      method: 'POST',
      body: bulkBody,
      headers: { ...teacherA.authHeader, 'idempotency-key': 'jan-bulk-morning' },
    }),
    request(base, `/staff/batches/${morningId}/sessions/bulk`, {
      method: 'POST',
      body: bulkBody,
      headers: { ...teacherA.authHeader, 'idempotency-key': 'jan-bulk-morning' },
    }),
  ])
  assert.deepEqual([b1.status, b2.status].sort(), [200, 201])
  assert.equal(b1.json.createdCount, 11)
  assert.equal(b1.json.skippedOutOfRangeDates, 1)
  assert.equal(b1.json.skippedHolidayDates, 1)
  assert.equal(b1.json.sessions[0].teacherId, teacherA.accountId)
  // 2027-01-04 07:00 IST == 2027-01-04T01:30:00.000Z
  assert.equal(b1.json.sessions[0].startsAt, '2027-01-04T01:30:00.000Z')
  assert.equal(b1.json.sessions[0].endsAt, '2027-01-04T02:30:00.000Z')
  assert.equal(b1.json.sessions[0].closesAt, '2027-01-04T02:30:00.000Z')
  assert.equal(await db.classSession.count({ where: { batchId: morningId } }), 11)

  // Duplicate bulk generation WITHOUT matching idempotency key rolls back completely (zero partial rows!).
  const partialOverlap = await request(base, `/staff/batches/${morningId}/sessions/bulk`, {
    method: 'POST',
    body: {
      from: '2027-01-12',
      to: '2027-01-16',
      weekdays: ['TUE', 'WED', 'THU', 'FRI'], // Tue/Wed(holiday)/Thu are free, Fri Jan 15 already exists!
    },
    headers: teacherA.authHeader,
  })
  assert.equal(partialOverlap.status, 409)
  assert.equal(partialOverlap.json.error.code, 'BATCH_SCHEDULE_CONFLICT')
  assert.equal(await db.classSession.count({ where: { batchId: morningId } }), 11)

  // Staff list with date filters (in Asia/Kolkata local dates).
  const weekSessions = await request(base, `/staff/batches/${morningId}/sessions?from=2027-01-04&until=2027-01-08`, {
    headers: teacherA.authHeader,
  })
  assert.equal(weekSessions.status, 200)
  assert.equal(weekSessions.json.items.length, 3)

  // Multiple non-overlapping & BACK-TO-BACK sessions on the same day for the same batch succeed!
  const backToBack = await request(base, `/staff/batches/${morningId}/sessions`, {
    method: 'POST',
    body: {
      startsAt: '2027-01-04T02:30:00Z', // exactly when 07:00-08:00 IST ends!
      endsAt: '2027-01-04T03:30:00Z',
      closesAt: '2027-01-04T03:45:00Z', // separate attendance verification window
    },
    headers: teacherA.authHeader,
  })
  assert.equal(backToBack.status, 201)
  assert.equal(backToBack.json.closesAt, '2027-01-04T03:45:00.000Z')

  // Overlapping extra session on same batch is rejected.
  const batchOverlap = await request(base, `/staff/batches/${morningId}/sessions`, {
    method: 'POST',
    body: {
      startsAt: '2027-01-04T03:00:00Z',
      endsAt: '2027-01-04T04:00:00Z',
    },
    headers: teacherA.authHeader,
  })
  assert.equal(batchOverlap.status, 409)
  assert.equal(batchOverlap.json.error.code, 'BATCH_SCHEDULE_CONFLICT')

  // Concurrent teacher double-booking across TWO DIFFERENT batches:
  // PostgreSQL GiST exclusion constraint allows EXACTLY ONE and rejects the other with 409 TEACHER_SCHEDULE_CONFLICT!
  const [tRace1, tRace2] = await Promise.all([
    request(base, `/staff/batches/${morningId}/sessions`, {
      method: 'POST',
      body: {
        startsAt: '2027-01-05T05:00:00Z',
        endsAt: '2027-01-05T06:00:00Z',
        teacherId: teacherA.accountId,
      },
      headers: admin.authHeader,
    }),
    request(base, `/staff/batches/${eveningId}/sessions`, {
      method: 'POST',
      body: {
        startsAt: '2027-01-05T05:30:00Z',
        endsAt: '2027-01-05T06:30:00Z',
        teacherId: teacherA.accountId,
      },
      headers: admin.authHeader,
    }),
  ])
  const raceStatuses = [tRace1.status, tRace2.status].sort()
  assert.deepEqual(raceStatuses, [201, 409])
  const raceLoser = tRace1.status === 409 ? tRace1 : tRace2
  assert.equal(raceLoser.json.error.code, 'TEACHER_SCHEDULE_CONFLICT')

  // Teacher back-to-back across TWO DIFFERENT batches succeeds!
  const teacherBackToBack = await request(base, `/staff/batches/${eveningId}/sessions`, {
    method: 'POST',
    body: {
      startsAt: '2027-01-04T03:30:00Z', // immediately after morning extra session ends!
      endsAt: '2027-01-04T04:30:00Z',
      teacherId: teacherA.accountId,
    },
    headers: admin.authHeader,
  })
  assert.equal(teacherBackToBack.status, 201)

  // Unassigned teacherB gets 404 on single-session edit/cancel to conceal cross-batch existence.
  const targetSessionId = b1.json.sessions[0].id
  assert.equal(
    (await request(base, `/staff/sessions/${targetSessionId}`, {
      method: 'PATCH',
      body: { startsAt: '2027-01-04T04:30:00Z', endsAt: '2027-01-04T05:30:00Z' },
      headers: teacherB.authHeader,
    })).status,
    404,
  )
  assert.equal(
    (await request(base, `/staff/sessions/${targetSessionId}/cancel`, { method: 'POST', headers: teacherB.authHeader })).status,
    404,
  )

  // Reschedule session -> sets rescheduledAt & emits SESSION_RESCHEDULED outbox event.
  const rescheduled = await request(base, `/staff/sessions/${targetSessionId}`, {
    method: 'PATCH',
    body: {
      startsAt: '2027-01-04T04:30:00Z',
      endsAt: '2027-01-04T05:30:00Z',
    },
    headers: teacherA.authHeader,
  })
  assert.equal(rescheduled.status, 200)
  assert.ok(rescheduled.json.rescheduledAt)
  assert.equal(rescheduled.json.closesAt, '2027-01-04T05:30:00.000Z')
  assert.equal(
    await db.outboxEvent.count({ where: { kind: 'SESSION_RESCHEDULED', sourceRef: 'session:' + targetSessionId } }),
    1,
  )

  // Cancel session -> soft cancel preserves row, emits ONE outbox event, re-cancel is idempotent, slot freed for new session!
  const cancelled = await request(base, `/staff/sessions/${targetSessionId}/cancel`, {
    method: 'POST',
    headers: teacherA.authHeader,
  })
  assert.equal(cancelled.status, 200)
  assert.ok(cancelled.json.cancelledAt)
  const reCancelled = await request(base, `/staff/sessions/${targetSessionId}/cancel`, {
    method: 'POST',
    headers: teacherA.authHeader,
  })
  assert.equal(reCancelled.status, 200)
  assert.equal(
    await db.outboxEvent.count({ where: { kind: 'SESSION_CANCELLED', sourceRef: 'session:' + targetSessionId } }),
    1,
  )
  // Cannot PATCH a cancelled session.
  assert.equal(
    (await request(base, `/staff/sessions/${targetSessionId}`, {
      method: 'PATCH',
      body: { startsAt: '2027-01-04T06:00:00Z', endsAt: '2027-01-04T07:00:00Z' },
      headers: admin.authHeader,
    })).status,
    409,
  )
  // Freed slot can now be scheduled cleanly!
  const refill = await request(base, `/staff/batches/${morningId}/sessions`, {
    method: 'POST',
    body: {
      startsAt: '2027-01-04T04:30:00Z',
      endsAt: '2027-01-04T05:30:00Z',
    },
    headers: admin.authHeader,
  })
  assert.equal(refill.status, 201)

  // Closed & attendance-bearing sessions cannot be edited or cancelled.
  const closedSession = b1.json.sessions[1]
  await db.classSession.update({ where: { id: closedSession.id }, data: { closedAt: new Date('2027-01-06T03:00:00Z') } })
  assert.equal(
    (await request(base, `/staff/sessions/${closedSession.id}`, {
      method: 'PATCH',
      body: { startsAt: '2027-01-06T04:00:00Z', endsAt: '2027-01-06T05:00:00Z' },
      headers: admin.authHeader,
    })).status,
    409,
  )
  assert.equal(
    (await request(base, `/staff/sessions/${closedSession.id}/cancel`, { method: 'POST', headers: admin.authHeader })).status,
    409,
  )

  // Student enrollment setup (v3 schema: Account.name + Enrollment.startsAt null = pending selection).
  await db.account.update({ where: { id: studentPending.accountId }, data: { name: 'Pending Student' } })
  const pendingProfile = await db.student.create({
    data: { accountId: studentPending.accountId, fatherName: 'Parent P', level: Level.CLASS_11 },
  })
  const pendingEnrollment = await db.enrollment.create({
    data: { studentId: pendingProfile.id, batchId: morningId, startsAt: null },
  })

  await db.account.update({ where: { id: studentEnrolled.accountId }, data: { name: 'Enrolled Student' } })
  const enrolledProfile = await db.student.create({
    data: { accountId: studentEnrolled.accountId, fatherName: 'Parent E', level: Level.CLASS_11 },
  })
  const enrollment = await db.enrollment.create({
    data: {
      studentId: enrolledProfile.id,
      batchId: morningId,
      startsAt: new Date('2027-01-04T00:00:00Z'),
    },
  })

  // DB trigger must still reject attendance on a pending (unactivated) enrollment.
  await assert.rejects(
    db.attendance.create({
      data: {
        sessionId: b1.json.sessions[2].id,
        enrollmentId: pendingEnrollment.id,
        batchId: morningId,
        result: 'ABSENT',
      },
    }),
  )

  // Record an attendance row on session[2] -> must block cancel & reschedule!
  const attendedSession = b1.json.sessions[2]
  const evidence = await db.asset.create({
    data: {
      ownerId: studentEnrolled.accountId,
      purpose: 'ATTENDANCE',
      storageKey: 'test/' + randomBytes(8).toString('hex'),
      mediaType: 'image/jpeg',
      bytes: 1024n,
      captureId: randomBytes(16).toString('hex').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'),
      captureIssuedAt: new Date('2027-01-08T01:30:00Z'),
    },
  })
  await db.attendance.create({
    data: {
      sessionId: attendedSession.id,
      enrollmentId: enrollment.id,
      batchId: morningId,
      result: 'PRESENT',
      evidenceId: evidence.id,
    },
  })
  assert.equal(
    (await request(base, `/staff/sessions/${attendedSession.id}/cancel`, { method: 'POST', headers: admin.authHeader })).status,
    409,
  )
  assert.equal(
    (await request(base, `/staff/sessions/${attendedSession.id}`, {
      method: 'PATCH',
      body: { teacherId: null },
      headers: admin.authHeader,
    })).status,
    409,
  )

  // GET /v1/me/sessions access control:
  assert.equal((await request(base, '/me/sessions')).status, 401)
  assert.equal((await request(base, '/me/sessions', { headers: guardian.authHeader })).status, 403)
  assert.equal((await request(base, '/me/sessions', { headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, '/me/sessions', { headers: admin.authHeader })).status, 403)

  // Pending student sees empty schedule and 404 when probing morningId.
  const pendingList = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-31', { headers: studentPending.authHeader })
  assert.equal(pendingList.status, 200)
  assert.deepEqual(pendingList.json.items, [])
  assert.equal(
    (await request(base, `/me/sessions?batchId=${morningId}`, { headers: studentPending.authHeader })).status,
    404,
  )

  // Enrolled student sees upcoming non-cancelled sessions only, with no internal fields.
  const studentList = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-08', { headers: studentEnrolled.authHeader })
  assert.equal(studentList.status, 200)
  assert.ok(studentList.json.items.length >= 3)
  assert.ok(studentList.json.items.every(s => s.cancelledAt === null))
  assert.equal(studentList.json.items.some(s => s.id === targetSessionId), false)
  assert.deepEqual(
    Object.keys(studentList.json.items[0]).sort(),
    ['batchId', 'batchName', 'cancelledAt', 'classLevel', 'closesAt', 'endsAt', 'id', 'medium', 'startsAt', 'timeZone'],
  )
  // Unenrolled evening batch returns 404.
  assert.equal(
    (await request(base, `/me/sessions?batchId=${eveningId}`, { headers: studentEnrolled.authHeader })).status,
    404,
  )

  // Invalid ISO timestamps must be rejected instead of silently normalized by JS Date.
  const invalidInstants = [
    ['2027-02-30T10:00:00Z', '2027-02-30T11:00:00Z'],
    ['2027-04-31T10:00:00Z', '2027-04-31T11:00:00Z'],
    ['2026-02-29T10:00:00Z', '2026-02-29T11:00:00Z'], // non-leap year
    ['2027-13-01T10:00:00Z', '2027-13-01T11:00:00Z'],
    ['2027-01-11T25:00:00Z', '2027-01-11T26:00:00Z'],
    ['2027-01-11T10:60:00Z', '2027-01-11T11:00:00Z'],
    ['2027-01-11T10:00:60Z', '2027-01-11T11:00:00Z'],
    ['2027-01-11T10:00:00+25:00', '2027-01-11T11:00:00+25:00'],
    ['2027-01-11T10:00:00+05:99', '2027-01-11T11:00:00+05:99'],
  ]
  for (const [startsAt, endsAt] of invalidInstants) {
    const res = await request(base, `/staff/batches/${eveningId}/sessions`, {
      method: 'POST',
      body: { startsAt, endsAt },
      headers: admin.authHeader,
    })
    assert.equal(res.status, 400, `Expected 400 for invalid timestamp ${startsAt}`)
  }

  // Valid leap-day timestamp with offset parses cleanly.
  const leapSession = await request(base, `/staff/batches/${eveningId}/sessions`, {
    method: 'POST',
    body: {
      startsAt: '2028-02-29T17:00:00+05:30',
      endsAt: '2028-02-29T18:00:00+05:30',
    },
    headers: admin.authHeader,
  })
  assert.equal(leapSession.status, 201)
  assert.equal(leapSession.json.startsAt, '2028-02-29T11:30:00.000Z')

  // Batch startsOn/endsOn changes must not strand existing scheduled, closed, or attendance-bearing sessions.
  const shrinkStart = await request(base, `/staff/batches/${morningId}`, {
    method: 'PATCH',
    body: { startsOn: '2027-01-10' },
    headers: admin.authHeader,
  })
  assert.equal(shrinkStart.status, 409)
  assert.equal(shrinkStart.json.error.code, 'BATCH_DATES_CONFLICT')

  const shrinkEnd = await request(base, `/staff/batches/${morningId}`, {
    method: 'PATCH',
    body: { endsOn: '2027-01-15' },
    headers: admin.authHeader,
  })
  assert.equal(shrinkEnd.status, 409)
  assert.equal(shrinkEnd.json.error.code, 'BATCH_DATES_CONFLICT')

  // Expanding endsOn and restoring it while still covering all sessions succeeds.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { endsOn: '2027-02-28' }, headers: admin.authHeader })).status,
    200,
  )
  assert.equal(
    (await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { endsOn: '2027-01-29' }, headers: admin.authHeader })).status,
    200,
  )

  // Additional enrollment-state authorization tests for GET /v1/me/sessions:
  // 1) Withdrawn selection (startsAt null, closedAt set) -> denied ([] / 404).
  const studentWithdrawn = await createAccountAndSession(db, Role.STUDENT)
  await db.account.update({ where: { id: studentWithdrawn.accountId }, data: { name: 'Withdrawn Student' } })
  const withdrawnProfile = await db.student.create({
    data: { accountId: studentWithdrawn.accountId, fatherName: 'Parent W', level: Level.CLASS_11 },
  })
  await db.enrollment.create({
    data: { studentId: withdrawnProfile.id, batchId: morningId, startsAt: null, closedAt: new Date('2027-01-02T00:00:00Z') },
  })
  const withdrawnList = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-31', { headers: studentWithdrawn.authHeader })
  assert.equal(withdrawnList.status, 200)
  assert.deepEqual(withdrawnList.json.items, [])
  assert.equal((await request(base, `/me/sessions?batchId=${morningId}`, { headers: studentWithdrawn.authHeader })).status, 404)

  // 2) Future enrollment (starts 2027-01-15) -> hides earlier sessions, shows sessions on/after 2027-01-15.
  const studentFuture = await createAccountAndSession(db, Role.STUDENT)
  await db.account.update({ where: { id: studentFuture.accountId }, data: { name: 'Future Student' } })
  const futureProfile = await db.student.create({
    data: { accountId: studentFuture.accountId, fatherName: 'Parent F', level: Level.CLASS_11 },
  })
  await db.enrollment.create({
    data: { studentId: futureProfile.id, batchId: morningId, startsAt: new Date('2027-01-15T00:00:00Z') },
  })
  const futureList = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-20', { headers: studentFuture.authHeader })
  assert.equal(futureList.status, 200)
  assert.ok(futureList.json.items.length > 0)
  assert.ok(futureList.json.items.every(s => new Date(s.startsAt) >= new Date('2027-01-15T00:00:00Z')))

  // 3) Expired enrollment (2027-01-04 .. 2027-01-10) -> empty/404 after expiry, historical range shows only in-period sessions.
  const studentExpired = await createAccountAndSession(db, Role.STUDENT)
  await db.account.update({ where: { id: studentExpired.accountId }, data: { name: 'Expired Student' } })
  const expiredProfile = await db.student.create({
    data: { accountId: studentExpired.accountId, fatherName: 'Parent X', level: Level.CLASS_11 },
  })
  await db.enrollment.create({
    data: {
      studentId: expiredProfile.id,
      batchId: morningId,
      startsAt: new Date('2027-01-04T00:00:00Z'),
      endsAt: new Date('2027-01-10T00:00:00Z'),
    },
  })
  const afterExpiry = await request(base, '/me/sessions?from=2027-01-15T00:00:00Z', { headers: studentExpired.authHeader })
  assert.equal(afterExpiry.status, 200)
  assert.deepEqual(afterExpiry.json.items, [])
  assert.equal((await request(base, `/me/sessions?batchId=${morningId}&from=2027-01-15T00:00:00Z`, { headers: studentExpired.authHeader })).status, 404)
  const historicalExpired = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-31', { headers: studentExpired.authHeader })
  assert.equal(historicalExpired.status, 200)
  assert.ok(historicalExpired.json.items.length > 0)
  assert.ok(historicalExpired.json.items.every(s => new Date(s.startsAt) < new Date('2027-01-10T00:00:00Z')))

  // 4) Activated enrollment with closedAt set (choice closed on activation) still grants access while endsAt is open.
  const studentActivatedClosed = await createAccountAndSession(db, Role.STUDENT)
  await db.account.update({ where: { id: studentActivatedClosed.accountId }, data: { name: 'Activated Closed' } })
  const activatedProfile = await db.student.create({
    data: { accountId: studentActivatedClosed.accountId, fatherName: 'Parent C', level: Level.CLASS_11 },
  })
  await db.enrollment.create({
    data: {
      studentId: activatedProfile.id,
      batchId: morningId,
      startsAt: new Date('2027-01-04T00:00:00Z'),
      closedAt: new Date('2027-01-04T00:00:00Z'),
    },
  })
  const activatedList = await request(base, '/me/sessions?from=2027-01-04&until=2027-01-08', { headers: studentActivatedClosed.authHeader })
  assert.equal(activatedList.status, 200)
  assert.ok(activatedList.json.items.length >= 3)

  // A single dashboard save grants batch access and schedules actual, independently editable classes.
  const inactiveTeacher = await createAccountAndSession(db, Role.TEACHER)
  await db.roleGrant.update({ where: { id: inactiveTeacher.grantId }, data: { revokedAt: new Date() } })
  assert.equal((await request(base, '/staff/teachers')).status, 401)
  assert.equal((await request(base, '/staff/teachers', { headers: teacherA.authHeader })).status, 403)
  const directory = await request(base, '/staff/teachers', { headers: admin.authHeader })
  assert.equal(directory.status, 200)
  assert.deepEqual(directory.json.items.map(t => t.id).sort(), [teacherA.accountId, teacherB.accountId].sort())
  for (const teacher of directory.json.items) assert.deepEqual(Object.keys(teacher).sort(), ['id', 'name'])

  const initial = {
    ...morningBatchInput,
    name: 'January weekday group',
    teacherIds: [teacherA.accountId, teacherB.accountId],
    initialSchedule: { until: '2027-01-08', excludeDates: ['2027-01-06'] },
  }
  const saveInitial = (body, key) => request(base, '/staff/batches', {
    method: 'POST', body, headers: { ...admin.authHeader, 'idempotency-key': key },
  })
  const assignmentCount = await db.teachingAssignment.count()
  for (const change of [
    { teacherIds: [inactiveTeacher.accountId] },
    { teacherIds: [teacherA.accountId, admin.accountId] },
    { teacherIds: [teacherA.accountId, teacherA.accountId] },
    { initialSchedule: { until: '2027-01-30' } },
    { initialSchedule: { until: '2027-01-03' } },
    { initialSchedule: { until: '2027-01-04', excludeDates: ['2027-01-04'] } },
    { initialSchedule: { until: '2027-01-08', excludeDates: ['2027-01-09'] } },
    { initialSchedule: { from: '2027-01-03', until: '2027-01-08' } },
    { initialSchedule: { from: '2027-01-07', until: '2027-01-06' } },
    { endsOn: null, initialSchedule: { until: '2028-01-05' } },
  ]) {
    assert.equal((await saveInitial({ ...initial, ...change }, 'create-with-classes')).status, 400)
    assert.equal(await db.batch.count({ where: { name: initial.name } }), 0)
    assert.equal(await db.teachingAssignment.count(), assignmentCount)
  }
  const saved = await saveInitial(initial, 'create-with-classes')
  assert.equal(saved.status, 201)
  const newId = saved.json.id
  const retry = await saveInitial({ ...initial, teacherIds: [...initial.teacherIds].reverse() }, 'create-with-classes')
  assert.equal(retry.status, 200)
  assert.equal(retry.json.id, newId)
  assert.equal((await saveInitial({ ...initial, teacherIds: [] }, 'create-with-classes')).status, 409)
  assert.equal((await saveInitial({ ...initial, initialSchedule: { until: '2027-01-08' } }, 'create-with-classes')).status, 409)
  assert.equal(await db.teachingAssignment.count({ where: { batchId: newId } }), 2)
  const sessionList = await request(base, `/staff/batches/${newId}/sessions`, { headers: teacherB.authHeader })
  assert.equal(sessionList.status, 200)
  assert.deepEqual(sessionList.json.items.map(s => [s.startsAt, s.endsAt, s.teacherId]), [
    ['2027-01-04T01:30:00.000Z', '2027-01-04T02:30:00.000Z', null],
    ['2027-01-08T01:30:00.000Z', '2027-01-08T02:30:00.000Z', null],
  ])

  const term = await saveInitial({
    ...initial, name: 'Full term', endsOn: '2027-04-30',
    initialSchedule: { from: '2027-01-11', until: '2027-04-30' },
  }, 'create-full-term')
  assert.equal(term.status, 201)
  const termRows = await db.classSession.findMany({ where: { batchId: term.json.id }, orderBy: { startsAt: 'asc' } })
  assert.equal(termRows.length, 48)
  assert.equal(termRows[0].startsAt.toISOString(), '2027-01-11T01:30:00.000Z')
  assert.equal(termRows.at(-1).startsAt.toISOString(), '2027-04-30T01:30:00.000Z')

  // Both batch teachers can manage the same classes. A stale, locked or foreign
  // row must roll back the entire selection, including audit and outbox writes.
  const cancelGroup = (sessions, key = 'cancel-selection', headers = teacherB.authHeader) =>
    request(base, `/staff/batches/${term.json.id}/sessions/cancel`, {
      method: 'POST',
      body: { sessions: sessions.map(({ id, startsAt, endsAt }) => ({ id, startsAt, endsAt })) },
      headers: { ...headers, 'idempotency-key': key },
    })
  const [first, second, locked] = termRows
  assert.equal((await cancelGroup([], 'empty')).status, 400)
  assert.equal((await cancelGroup([first, first])).status, 400)
  assert.equal((await cancelGroup([first, sessionList.json.items[0]])).status, 404)
  assert.equal((await cancelGroup([first, { ...second, endsAt: first.endsAt }])).status, 409)
  assert.equal((await cancelGroup([first], 'bad-role', studentEnrolled.authHeader)).status, 403)
  const outsider = await createAccountAndSession(db, Role.TEACHER)
  assert.equal((await cancelGroup([first], 'outsider', outsider.authHeader)).status, 403)
  await db.classSession.update({ where: { id: locked.id }, data: { closedAt: locked.endsAt } })
  assert.equal((await cancelGroup([first, locked])).status, 409)
  assert.equal(await db.classSession.count({ where: { batchId: term.json.id, cancelledAt: { not: null } } }), 0)
  const cancellations = await Promise.all([cancelGroup([first, second]), cancelGroup([second, first])])
  for (const result of cancellations) {
    assert.equal(result.status, 200)
    assert.equal(result.json.cancelledCount, 2)
  }
  assert.equal((await cancelGroup([termRows[3]])).status, 409)
  assert.equal(await db.classSession.count({ where: { batchId: term.json.id, cancelledAt: { not: null } } }), 2)
  for (const id of [first.id, second.id]) {
    assert.equal(await db.outboxEvent.count({ where: { eventKey: 'session_cancelled:' + id } }), 1)
    assert.equal(await db.auditEntry.count({ where: { action: 'SESSION_CANCELLED', subjectRef: 'session:' + id } }), 1)
  }

  // Idempotency replay MUST reject same account/role/key under a NEW grantId after revocation!
  await db.roleGrant.update({ where: { id: admin.grantId }, data: { revokedAt: new Date() } })
  // Revoked grant is immediately rejected with 401.
  assert.equal(
    (await request(base, `/staff/batches/${morningId}`, { method: 'PATCH', body: { name: 'After Revoke' }, headers: admin.authHeader })).status,
    401,
  )
  // Same account receives a brand-new ADMIN RoleGrant and tries to replay 'create-morning-1' with identical payload!
  const reGrantedAdmin = await issueNewGrantSession(db, admin.accountId, Role.ADMIN)
  const crossGrantReplay = await request(base, '/staff/batches', {
    method: 'POST',
    body: morningBatchInput,
    headers: { ...reGrantedAdmin.authHeader, 'idempotency-key': 'create-morning-1' },
  })
  assert.equal(crossGrantReplay.status, 409)
  assert.equal(crossGrantReplay.json.error.code, 'IDEMPOTENCY_CONFLICT')

  // Revoking teacherA's TeachingAssignment immediately blocks access.
  await db.teachingAssignment.updateMany({
    where: { teacherId: teacherA.accountId, batchId: morningId },
    data: { revokedAt: new Date() },
  })
  assert.equal(
    (await request(base, `/staff/batches/${morningId}/sessions`, { headers: teacherA.authHeader })).status,
    403,
  )
})
