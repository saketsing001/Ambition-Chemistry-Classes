const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { FilePurpose, GuardianRelation, Level, Medium, Result, Role, Weekday } = require('../dist/generated/prisma/client')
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
      createdAt: options.createdAt ?? now,
      expiresAt: options.expiresAt ?? new Date(now.getTime() + 60 * 60 * 1000),
      revokedAt: options.revokedAt ?? null,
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
  const grant = await db.roleGrant.create({ data: { accountId, role, grantedAt: now } })
  await db.authSession.create({
    data: {
      accountId,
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

test('attendance reads and announcements HTTP integration on disposable local PostgreSQL', async t => {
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
    OTP_INBOX_PORT: '14004',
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

  const now = new Date()
  const day = 86_400_000

  const admin = await createAccountAndSession(db, Role.ADMIN, { name: 'Admin Ops' })
  const teacherA = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher A' })
  const teacherB = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher B' })
  const guardianLinked = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian Linked' })
  const guardianRevoked = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian Revoked' })
  const guardianOther = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian Other' })

  const s1Session = await createAccountAndSession(db, Role.STUDENT, { name: 'Aarav Present' })
  const s2Session = await createAccountAndSession(db, Role.STUDENT, { name: 'Bhavna Absent' })
  const s3Session = await createAccountAndSession(db, Role.STUDENT, { name: 'Chirag Unmarked' })
  const sPendingSession = await createAccountAndSession(db, Role.STUDENT, { name: 'Pending Student' })
  const sExpiredSession = await createAccountAndSession(db, Role.STUDENT, { name: 'Expired Student' })

  const batch1 = await db.batch.create({
    data: {
      name: 'Morning Chemistry',
      level: Level.CLASS_11,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 7, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 8, 0)),
      defaultWeekdays: [Weekday.MON, Weekday.WED, Weekday.FRI],
      startsOn: new Date(Date.UTC(2026, 0, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })
  const batchArchived = await db.batch.create({
    data: {
      name: 'Archived Batch',
      level: Level.CLASS_12,
      medium: Medium.HINDI,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 17, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 18, 0)),
      defaultWeekdays: [Weekday.TUE, Weekday.THU],
      startsOn: new Date(Date.UTC(2026, 0, 1)),
      timeZone: 'Asia/Kolkata',
      archivedAt: new Date(now.getTime() - day),
    },
  })

  await db.teachingAssignment.create({ data: { teacherId: teacherA.accountId, batchId: batch1.id } })

  const s1 = await db.student.create({ data: { accountId: s1Session.accountId, fatherName: 'F1', level: Level.CLASS_11 } })
  const s2 = await db.student.create({ data: { accountId: s2Session.accountId, fatherName: 'F2', level: Level.CLASS_11 } })
  const s3 = await db.student.create({ data: { accountId: s3Session.accountId, fatherName: 'F3', level: Level.CLASS_11 } })
  const sPending = await db.student.create({ data: { accountId: sPendingSession.accountId, fatherName: 'FP', level: Level.CLASS_11 } })
  const sExpired = await db.student.create({ data: { accountId: sExpiredSession.accountId, fatherName: 'FX', level: Level.CLASS_11 } })

  await db.guardianLink.createMany({
    data: [
      { studentId: s1.id, guardianId: guardianLinked.accountId, relation: GuardianRelation.FATHER, verifiedAt: new Date(now.getTime() - 10 * day) },
      { studentId: s1.id, guardianId: guardianRevoked.accountId, relation: GuardianRelation.OTHER, verifiedAt: new Date(now.getTime() - 20 * day), revokedAt: new Date(now.getTime() - day) },
    ],
  })

  // Active enrollments for s1, s2, s3; Pending for sPending; Expired (+ rejoined gap test on s1 later!)
  const e1Old = await db.enrollment.create({
    data: { studentId: s1.id, batchId: batch1.id, startsAt: new Date('2026-11-01T00:00:00Z'), endsAt: new Date('2026-11-10T00:00:00Z') },
  })
  const e1 = await db.enrollment.create({
    data: { studentId: s1.id, batchId: batch1.id, selectedAt: new Date('2026-11-30T00:00:00Z'), startsAt: new Date('2026-12-01T00:00:00Z'), closedAt: new Date('2026-12-01T00:00:00Z') },
  })
  const e2 = await db.enrollment.create({
    data: { studentId: s2.id, batchId: batch1.id, startsAt: new Date('2026-12-01T00:00:00Z') },
  })
  const e3 = await db.enrollment.create({
    data: { studentId: s3.id, batchId: batch1.id, startsAt: new Date('2026-12-01T00:00:00Z') },
  })
  await db.enrollment.create({
    data: { studentId: sPending.id, batchId: batch1.id, startsAt: null },
  })
  await db.enrollment.create({
    data: { studentId: sExpired.id, batchId: batch1.id, startsAt: new Date('2026-11-01T00:00:00Z'), endsAt: new Date('2026-11-20T00:00:00Z') },
  })

  // Sessions:
  // - 2026-11-05 (inside e1Old): CLOSED, s1 PRESENT
  // - 2026-11-15 (inside s1 gap!): CLOSED (must NOT appear for s1!)
  // - 2026-12-10 local IST morning (07:00 IST = 01:30Z): CLOSED -> s1 PRESENT, s2 ABSENT, s3 UNMARKED
  // - 2026-12-10 local IST afternoon (14:00 IST = 08:30Z): CANCELLED (must NOT count in totals or student history!)
  // - 2026-12-10 local IST evening (16:00 IST = 10:30Z): OPEN -> all 3 UNMARKED
  // - 2026-12-10T19:00:00Z == 2026-12-11 00:30 IST (tests IST timezone day boundary!)
  const sessOld = await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-11-05T01:30:00Z'), endsAt: new Date('2026-11-05T02:30:00Z'), closesAt: new Date('2026-11-05T02:30:00Z'), closedAt: new Date('2026-11-05T02:35:00Z'), locationPolicyVersion: 'v1' },
  })
  await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-11-15T01:30:00Z'), endsAt: new Date('2026-11-15T02:30:00Z'), closesAt: new Date('2026-11-15T02:30:00Z'), closedAt: new Date('2026-11-15T02:35:00Z'), locationPolicyVersion: 'v1' },
  })
  const sessMorning = await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-12-10T01:30:00Z'), endsAt: new Date('2026-12-10T02:30:00Z'), closesAt: new Date('2026-12-10T02:30:00Z'), closedAt: new Date('2026-12-10T02:35:00Z'), locationPolicyVersion: 'v1' },
  })
  const sessCancelled = await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-12-10T08:30:00Z'), endsAt: new Date('2026-12-10T09:30:00Z'), closesAt: new Date('2026-12-10T09:30:00Z'), cancelledAt: new Date('2026-12-10T07:00:00Z'), locationPolicyVersion: 'v1' },
  })
  const sessOpen = await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-12-10T10:30:00Z'), endsAt: new Date('2026-12-10T11:30:00Z'), closesAt: new Date('2026-12-10T11:30:00Z'), locationPolicyVersion: 'v1' },
  })
  const sessNextIstDay = await db.classSession.create({
    data: { batchId: batch1.id, startsAt: new Date('2026-12-10T19:00:00Z'), endsAt: new Date('2026-12-10T20:00:00Z'), closesAt: new Date('2026-12-10T20:00:00Z'), locationPolicyVersion: 'v1' },
  })

  // Evidence assets (must NEVER appear in attendance read responses!).
  const evOld = await db.asset.create({
    data: { ownerId: s1Session.accountId, purpose: FilePurpose.ATTENDANCE, storageKey: 'private/' + randomBytes(8).toString('hex'), mediaType: 'image/jpeg', bytes: 1024n, captureId: randomUUID(), captureIssuedAt: new Date('2026-11-05T01:30:00Z') },
  })
  const evMorning = await db.asset.create({
    data: { ownerId: s1Session.accountId, purpose: FilePurpose.ATTENDANCE, storageKey: 'private/' + randomBytes(8).toString('hex'), mediaType: 'image/jpeg', bytes: 1024n, captureId: randomUUID(), captureIssuedAt: new Date('2026-12-10T01:30:00Z') },
  })
  await db.attendance.createMany({
    data: [
      { sessionId: sessOld.id, enrollmentId: e1Old.id, batchId: batch1.id, result: Result.PRESENT, evidenceId: evOld.id },
      { sessionId: sessMorning.id, enrollmentId: e1.id, batchId: batch1.id, result: Result.PRESENT, evidenceId: evMorning.id },
      { sessionId: sessMorning.id, enrollmentId: e2.id, batchId: batch1.id, result: Result.ABSENT },
      // e3 intentionally unmarked!
    ],
  })

  // === 1. STAFF BATCH-BY-DATE ATTENDANCE ===
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`)).status, 401)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: s1Session.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: guardianLinked.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: teacherB.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2027-02-30`, { headers: teacherA.authHeader })).status, 400)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance`, { headers: teacherA.authHeader })).status, 400)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10&date=2026-12-11`, { headers: teacherA.authHeader })).status, 400)
  assert.equal((await request(base, `/staff/batches/${randomUUID()}/attendance?date=2026-12-10`, { headers: admin.authHeader })).status, 404)

  const emptyDay = await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-09`, { headers: teacherA.authHeader })
  assert.equal(emptyDay.status, 200)
  assert.deepEqual(emptyDay.json.sessions, [])

  const dec10 = await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: teacherA.authHeader })
  assert.equal(dec10.status, 200)
  assert.equal(dec10.headers.get('cache-control'), 'no-store')
  // sessMorning, sessCancelled, sessOpen — NOT sessNextIstDay (which is 2026-12-11 IST!).
  assert.equal(dec10.json.sessions.length, 3)
  const rawDec10 = JSON.stringify(dec10.json)
  for (const forbidden of ['evidenceId', 'storageKey', 'captureId', 'latitude', 'longitude', evMorning.id]) {
    assert.equal(rawDec10.includes(forbidden), false, `Sensitive field leaked: ${forbidden}`)
  }

  const morning = dec10.json.sessions[0]
  assert.equal(morning.sessionId, sessMorning.id)
  assert.equal(morning.state, 'CLOSED')
  assert.deepEqual(morning.totals, { eligible: 3, present: 1, absent: 1, unmarked: 1 })
  assert.deepEqual(
    morning.students.map(s => [s.studentId, s.status]),
    [[s1.id, 'PRESENT'], [s2.id, 'ABSENT'], [s3.id, 'UNMARKED']],
  )

  const cancelled = dec10.json.sessions[1]
  assert.equal(cancelled.sessionId, sessCancelled.id)
  assert.equal(cancelled.state, 'CANCELLED')
  assert.deepEqual(cancelled.totals, { eligible: 0, present: 0, absent: 0, unmarked: 0 })
  assert.deepEqual(cancelled.students, [])

  const openSess = dec10.json.sessions[2]
  assert.equal(openSess.sessionId, sessOpen.id)
  assert.equal(openSess.state, 'OPEN')
  assert.deepEqual(openSess.totals, { eligible: 3, present: 0, absent: 0, unmarked: 3 })

  // Verify IST boundary session shows up on 2026-12-11!
  const dec11 = await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-11`, { headers: admin.authHeader })
  assert.equal(dec11.status, 200)
  assert.equal(dec11.json.sessions.length, 1)
  assert.equal(dec11.json.sessions[0].sessionId, sessNextIstDay.id)

  // === 2. STUDENT ATTENDANCE HISTORY ===
  // Access controls
  assert.equal((await request(base, `/students/${s1.id}/attendance`)).status, 401)
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: s2Session.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: guardianOther.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: guardianRevoked.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: teacherB.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${s1.id}/attendance?batchId=${batch1.id}`, { headers: teacherB.authHeader })).status, 403)
  // TeacherA cannot see expired-only or pending students (strict ACTIVE-only rule from #8!).
  assert.equal((await request(base, `/students/${sExpired.id}/attendance`, { headers: teacherA.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${sPending.id}/attendance`, { headers: teacherA.authHeader })).status, 404)

  // Student self, linked guardian, and admin see the EXACT same totals across rejoined periods (gap & cancelled excluded!).
  // Eligible for s1: sessOld (PRESENT), sessMorning (PRESENT), sessOpen (UNMARKED), sessNextIstDay (UNMARKED) = 4 total!
  for (const caller of [s1Session, guardianLinked, admin]) {
    const res = await request(base, `/students/${s1.id}/attendance?batchId=${batch1.id}`, { headers: caller.authHeader })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(res.json.totals, { eligible: 4, present: 2, absent: 0, unmarked: 2 })
    assert.equal(res.json.items.length, 4)
    const raw = JSON.stringify(res.json)
    for (const forbidden of ['evidenceId', 'storageKey', 'captureId', 'accountId']) {
      assert.equal(raw.includes(forbidden), false)
    }
  }

  // TeacherA (ACTIVE enrollment e1 only — NOT historical e1Old!) sees the 3 sessions covered by e1.
  const teacherHist = await request(base, `/students/${s1.id}/attendance?batchId=${batch1.id}`, { headers: teacherA.authHeader })
  assert.equal(teacherHist.status, 200)
  assert.deepEqual(teacherHist.json.totals, { eligible: 3, present: 1, absent: 0, unmarked: 2 })

  // Pagination across pages keeps totals consistent and zero duplicates/skips.
  const histSeen = []
  let histCursor = null
  for (let i = 0; i < 4; i++) {
    const qs = histCursor ? `?limit=1&cursor=${encodeURIComponent(histCursor)}` : '?limit=1'
    const res = await request(base, `/students/${s1.id}/attendance` + qs, { headers: s1Session.authHeader })
    assert.equal(res.status, 200)
    assert.deepEqual(res.json.totals, { eligible: 4, present: 2, absent: 0, unmarked: 2 })
    assert.equal(res.json.items.length, 1)
    histSeen.push(res.json.items[0].sessionId)
    histCursor = res.json.nextCursor
  }
  assert.equal(histCursor, null)
  assert.equal(new Set(histSeen).size, 4)

  // Invalid date range & malformed cursor
  assert.equal((await request(base, `/students/${s1.id}/attendance?from=2026-12-15&until=2026-12-10`, { headers: admin.authHeader })).status, 400)
  assert.equal((await request(base, `/students/${s1.id}/attendance?cursor=bad===`, { headers: admin.authHeader })).status, 400)

  // === 3. ADMIN ANNOUNCEMENTS ===
  const validAnnouncement = {
    title: '  Holiday Notice  ',
    body: 'Coaching remains closed this Sunday.',
    studentIds: [s1.id, s1.id], // overlaps batch1 active member + duplicate UUID!
    batchIds: [batch1.id],
  }

  // Authorization checks
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: validAnnouncement })).status, 401)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: validAnnouncement, headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: validAnnouncement, headers: s1Session.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: validAnnouncement, headers: guardianLinked.authHeader })).status, 403)

  // Validation checks
  for (const bad of [
    { title: '   ', body: 'msg', batchIds: [batch1.id] },
    { title: 'Hi', body: '   ', batchIds: [batch1.id] },
    { title: 'Hi', body: 'msg' },
    { title: 'Hi', body: 'msg', studentIds: [], batchIds: [] },
    { title: 'Hi', body: 'msg', batchIds: [batch1.id], extra: true },
    { title: 'Hi', body: 'msg', studentIds: ['not-a-uuid'] },
  ]) {
    assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: bad, headers: admin.authHeader })).status, 400)
  }

  // Atomic rollback on invalid student or archived batch target!
  assert.equal(
    (await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Bad', body: 'msg', studentIds: [s1.id, randomUUID()], batchIds: [batch1.id] }, headers: admin.authHeader })).status,
    400,
  )
  assert.equal(
    (await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Bad', body: 'msg', batchIds: [batch1.id, batchArchived.id] }, headers: admin.authHeader })).status,
    400,
  )
  assert.equal(await db.announcement.count(), 0)
  assert.equal(await db.outboxEvent.count({ where: { kind: 'ANNOUNCEMENT_PUBLISHED' } }), 0)
  assert.equal(await db.auditEntry.count({ where: { action: 'ANNOUNCEMENT_CREATED' } }), 0)

  // Concurrent idempotent creates (reordered targets still match fingerprint!).
  const [a1, a2] = await Promise.all([
    request(base, '/staff/announcements', {
      method: 'POST',
      body: { ...validAnnouncement, studentIds: [s1.id, s2.id] },
      headers: { ...admin.authHeader, 'idempotency-key': 'ann-holiday-1' },
    }),
    request(base, '/staff/announcements', {
      method: 'POST',
      body: { ...validAnnouncement, studentIds: [s2.id, s1.id] },
      headers: { ...admin.authHeader, 'idempotency-key': 'ann-holiday-1' },
    }),
  ])
  assert.deepEqual([a1.status, a2.status].sort(), [200, 201])
  assert.equal(a1.json.id, a2.json.id)
  assert.equal(a1.json.title, 'Holiday Notice')
  assert.equal(a1.json.studentTargetCount, 2)
  assert.equal(a1.json.batchTargetCount, 1)
  // s1, s2, s3 are ACTIVE in batch1; s1 & s2 overlap studentIds; sPending & sExpired NOT active -> distinct = 3!
  assert.equal(a1.json.distinctActiveAudienceCount, 3)
  assert.equal(await db.announcement.count(), 1)
  assert.equal(await db.studentTarget.count({ where: { announcementId: a1.json.id } }), 2)
  assert.equal(await db.batchTarget.count({ where: { announcementId: a1.json.id } }), 1)
  assert.equal(await db.outboxEvent.count({ where: { kind: 'ANNOUNCEMENT_PUBLISHED', sourceRef: 'announcement:' + a1.json.id } }), 1)
  assert.equal(await db.auditEntry.count({ where: { action: 'ANNOUNCEMENT_CREATED', subjectRef: 'announcement:' + a1.json.id } }), 1)

  // Conflicting payload under same key -> 409.
  assert.equal(
    (await request(base, '/staff/announcements', {
      method: 'POST',
      body: { ...validAnnouncement, title: 'Different Title' },
      headers: { ...admin.authHeader, 'idempotency-key': 'ann-holiday-1' },
    })).status,
    409,
  )

  // Cross-grant replay must fail with 409!
  await db.roleGrant.update({ where: { id: admin.grantId }, data: { revokedAt: new Date() } })
  const reGrantedAdmin = await issueNewGrantSession(db, admin.accountId, Role.ADMIN)
  assert.equal(
    (await request(base, '/staff/announcements', {
      method: 'POST',
      body: { ...validAnnouncement, studentIds: [s1.id, s2.id] },
      headers: { ...reGrantedAdmin.authHeader, 'idempotency-key': 'ann-holiday-1' },
    })).status,
    409,
  )

  // Revoking teacherA's TeachingAssignment immediately blocks attendance reads.
  await db.teachingAssignment.updateMany({ where: { teacherId: teacherA.accountId, batchId: batch1.id }, data: { revokedAt: new Date() } })
  const revokedRes = await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: teacherA.authHeader })
  assert.equal(revokedRes.status, 403)
  assert.equal(revokedRes.headers.get('cache-control'), 'no-store')
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: teacherA.authHeader })).status, 404)

  // === 4. QA REGRESSION TESTS (M1, M2, M3 & key coverage gaps) ===
  // M1: NUL bytes in announcement title/body return 400 INVALID_INPUT (not 503).
  for (const nulBody of [
    { title: 'Hi\u0000There', body: 'ok', batchIds: [batch1.id] },
    { title: 'Hi', body: 'ok\u0000msg', batchIds: [batch1.id] },
  ]) {
    const nulRes = await request(base, '/staff/announcements', { method: 'POST', body: nulBody, headers: reGrantedAdmin.authHeader })
    assert.equal(nulRes.status, 400)
    assert.equal(nulRes.json.error.code, 'INVALID_INPUT')
    assert.equal(nulRes.headers.get('cache-control'), 'no-store')
  }

  // Announcement validation boundaries (lengths, target caps, invalid Idempotency-Key).
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: { title: 'a'.repeat(161), body: 'msg', batchIds: [batch1.id] }, headers: reGrantedAdmin.authHeader })).status, 400)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Hi', body: 'b'.repeat(4001), batchIds: [batch1.id] }, headers: reGrantedAdmin.authHeader })).status, 400)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Hi', body: 'msg', batchIds: [batch1.id] }, headers: { ...reGrantedAdmin.authHeader, 'idempotency-key': '' } })).status, 400)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Hi', body: 'msg', batchIds: [batch1.id] }, headers: { ...reGrantedAdmin.authHeader, 'idempotency-key': 'bad key with spaces' } })).status, 400)
  assert.equal((await request(base, '/staff/announcements', { method: 'POST', body: { title: 'Hi', body: 'msg', batchIds: [batch1.id] }, headers: { ...reGrantedAdmin.authHeader, 'idempotency-key': 'k'.repeat(129) } })).status, 400)

  // M3: Direct targeting of non-active (pending) student counts in distinctActiveAudienceCount.
  const directPending = await request(base, '/staff/announcements', {
    method: 'POST',
    body: { title: 'Fee Reminder', body: 'Please complete verification.', studentIds: [sPending.id] },
    headers: reGrantedAdmin.authHeader,
  })
  assert.equal(directPending.status, 201)
  assert.equal(directPending.json.distinctActiveAudienceCount, 1)

  // M2: DST spring-forward midnight (America/Havana 2026-03-08 skips 00:00 -> 01:00).
  const batchDst = await db.batch.create({
    data: {
      name: 'Havana DST Batch',
      level: Level.CLASS_11,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 9, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 10, 0)),
      defaultWeekdays: [Weekday.SUN],
      startsOn: new Date(Date.UTC(2026, 0, 1)),
      timeZone: 'America/Havana',
    },
  })
  const sessDst = await db.classSession.create({
    data: {
      batchId: batchDst.id,
      startsAt: new Date('2026-03-08T13:00:00Z'), // 09:00 CDT
      endsAt: new Date('2026-03-08T14:00:00Z'),
      closesAt: new Date('2026-03-08T14:00:00Z'),
      locationPolicyVersion: 'v1',
    },
  })
  const dstPrev = await request(base, `/staff/batches/${batchDst.id}/attendance?date=2026-03-07`, { headers: reGrantedAdmin.authHeader })
  assert.equal(dstPrev.status, 200)
  assert.equal(dstPrev.json.sessions.length, 0)
  const dstDay = await request(base, `/staff/batches/${batchDst.id}/attendance?date=2026-03-08`, { headers: reGrantedAdmin.authHeader })
  assert.equal(dstDay.status, 200)
  assert.equal(dstDay.json.sessions.length, 1)
  assert.equal(dstDay.json.sessions[0].sessionId, sessDst.id)

  // Future TeachingAssignment.grantedAt & future GuardianLink.verifiedAt must not grant access.
  const teacherFuture = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher Future' })
  await db.teachingAssignment.create({ data: { teacherId: teacherFuture.accountId, batchId: batch1.id, grantedAt: new Date(now.getTime() + day) } })
  assert.equal((await request(base, `/staff/batches/${batch1.id}/attendance?date=2026-12-10`, { headers: teacherFuture.authHeader })).status, 403)
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: teacherFuture.authHeader })).status, 404)

  const guardianFuture = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian Future' })
  await db.guardianLink.create({ data: { studentId: s1.id, guardianId: guardianFuture.accountId, relation: GuardianRelation.OTHER, verifiedAt: new Date(now.getTime() + day) } })
  assert.equal((await request(base, `/students/${s1.id}/attendance`, { headers: guardianFuture.authHeader })).status, 404)

  // Multi-batch teacher isolation: s1 active in unassigned batch1 AND assigned batchDst.
  await db.enrollment.create({ data: { studentId: s1.id, batchId: batchDst.id, startsAt: new Date('2026-03-01T00:00:00Z') } })
  await db.teachingAssignment.create({ data: { teacherId: teacherB.accountId, batchId: batchDst.id } })
  const multiBatchRes = await request(base, `/students/${s1.id}/attendance`, { headers: teacherB.authHeader })
  assert.equal(multiBatchRes.status, 200)
  assert.deepEqual(multiBatchRes.json.items.map(i => i.batchId), [batchDst.id])
  assert.equal((await request(base, `/students/${s1.id}/attendance?batchId=${batch1.id}`, { headers: teacherB.authHeader })).status, 403)

  // WITHDRAWN & UPCOMING students are excluded for Teacher.
  const sWithdrawnSession = await createAccountAndSession(db, Role.STUDENT, { name: 'Withdrawn Student' })
  const sUpcomingSession = await createAccountAndSession(db, Role.STUDENT, { name: 'Upcoming Student' })
  const sWithdrawn = await db.student.create({ data: { accountId: sWithdrawnSession.accountId, fatherName: 'FW', level: Level.CLASS_11 } })
  const sUpcoming = await db.student.create({ data: { accountId: sUpcomingSession.accountId, fatherName: 'FU', level: Level.CLASS_11 } })
  await db.enrollment.create({ data: { studentId: sWithdrawn.id, batchId: batchDst.id, startsAt: null, selectedAt: new Date('2026-03-01T00:00:00Z'), closedAt: new Date('2026-03-02T00:00:00Z') } })
  await db.enrollment.create({ data: { studentId: sUpcoming.id, batchId: batchDst.id, startsAt: new Date(now.getTime() + 10 * day) } })
  assert.equal((await request(base, `/students/${sWithdrawn.id}/attendance`, { headers: teacherB.authHeader })).status, 404)
  assert.equal((await request(base, `/students/${sUpcoming.id}/attendance`, { headers: teacherB.authHeader })).status, 404)
})
