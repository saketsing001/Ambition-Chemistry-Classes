const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { GuardianRelation, Level, Medium, Role, Weekday } = require('../dist/generated/prisma/client')
const contract = require('../contracts/openapi.json')

const AUTH_SECRET = randomBytes(32).toString('hex')
const SESSION_COOKIE = '__Host-ambition'

function mac(value) {
  return createHmac('sha256', AUTH_SECRET).update('local:' + value).digest('hex')
}

async function createAccountAndSession(db, role, options = {}) {
  const now = new Date()
  const token = randomBytes(32).toString('base64url')
  const phoneLookup = options.phone ? mac('phone:' + options.phone) : randomBytes(16).toString('hex')
  const account = await db.account.create({
    data: {
      name: options.name ?? null,
      email: options.email ?? null,
      phoneLookup,
      phoneProtected: options.phoneProtected ?? null,
      verifiedAt: now,
      grants: {
        create: { role, grantedAt: now },
      },
    },
    include: { grants: true },
  })
  const grant = account.grants[0]
  const session = await db.authSession.create({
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
  return { accountId: account.id, grantId: grant.id, sessionId: session.id, token, authHeader }
}

async function createStudentFixture(db, data) {
  const account = await db.account.create({
    data: {
      name: data.name,
      email: data.email ?? null,
      phoneLookup: data.phone ? mac('phone:' + data.phone) : randomBytes(16).toString('hex'),
      phoneProtected: Buffer.from('ciphertext-should-never-leak'),
      verifiedAt: new Date(),
      grants: { create: { role: Role.STUDENT } },
    },
  })
  return db.student.create({
    data: {
      accountId: account.id,
      fatherName: data.fatherName ?? 'Fictional Father',
      level: data.level,
      dateOfBirth: data.dateOfBirth ?? null,
      schoolName: data.schoolName ?? null,
      addressProtected: Buffer.from('protected-address-should-never-leak'),
      proposedGuardianName: data.proposedGuardianName ?? null,
      proposedGuardianContact: Buffer.from('protected-guardian-contact-should-never-leak'),
      registeredAt: data.registeredAt,
    },
  })
}

async function request(base, path, options = {}) {
  const res = await fetch(base + path, {
    ...options,
    headers: { ...(options.headers || {}) },
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  return { status: res.status, json, headers: res.headers }
}

test('directory and roster HTTP integration on disposable local PostgreSQL', async t => {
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
    OTP_INBOX_PORT: '14003',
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

  const admin = await createAccountAndSession(db, Role.ADMIN, { name: 'Admin Demo' })
  const teacherA = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher A' })
  const teacherB = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher B' })
  const teacherUnassigned = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher Unassigned' })
  const studentRole = await createAccountAndSession(db, Role.STUDENT, { name: 'Student Role' })
  const guardianRole = await createAccountAndSession(db, Role.GUARDIAN, { name: 'Guardian Role' })
  const expiredAdmin = await createAccountAndSession(db, Role.ADMIN, {
    name: 'Expired Admin',
    createdAt: new Date(Date.now() - 120_000),
    expiresAt: new Date(Date.now() - 60_000),
  })
  const revokedAdmin = await createAccountAndSession(db, Role.ADMIN, {
    name: 'Revoked Admin',
    createdAt: new Date(Date.now() - 60_000),
    revokedAt: new Date(Date.now() - 10_000),
  })

  // Unauthenticated, non-staff, expired, and revoked session checks.
  assert.equal((await request(base, '/staff/students')).status, 401)
  assert.equal((await request(base, '/staff/students', { headers: expiredAdmin.authHeader })).status, 401)
  assert.equal((await request(base, '/staff/students', { headers: revokedAdmin.authHeader })).status, 401)
  assert.equal((await request(base, '/staff/students', { headers: studentRole.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/students', { headers: guardianRole.authHeader })).status, 403)

  // Empty directory returns empty items and zero total.
  const emptyDir = await request(base, '/staff/students', { headers: admin.authHeader })
  assert.equal(emptyDir.status, 200)
  assert.deepEqual(emptyDir.json, { items: [], nextCursor: null, total: 0 })

  // Batches: batch1 (11th ENGLISH), batch2 (12th HINDI), emptyBatch (Dropper ENGLISH).
  const batch1 = await db.batch.create({
    data: {
      name: 'Morning Alpha',
      level: Level.CLASS_11,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 7, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 8, 0)),
      defaultWeekdays: [Weekday.MON, Weekday.WED, Weekday.FRI],
      startsOn: new Date(Date.UTC(2026, 11, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })
  const batch2 = await db.batch.create({
    data: {
      name: 'Evening Beta',
      level: Level.CLASS_12,
      medium: Medium.HINDI,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 17, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 18, 0)),
      defaultWeekdays: [Weekday.TUE, Weekday.THU, Weekday.SAT],
      startsOn: new Date(Date.UTC(2026, 11, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })
  const emptyBatch = await db.batch.create({
    data: {
      name: 'Dropper Empty',
      level: Level.DROPPER,
      medium: Medium.ENGLISH,
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, 10, 0)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, 11, 0)),
      defaultWeekdays: [Weekday.MON, Weekday.FRI],
      startsOn: new Date(Date.UTC(2026, 11, 1)),
      timeZone: 'Asia/Kolkata',
    },
  })

  await db.teachingAssignment.createMany({
    data: [
      { teacherId: teacherA.accountId, batchId: batch1.id },
      { teacherId: teacherB.accountId, batchId: batch2.id },
    ],
  })

  const nowMs = Date.now()
  const day = 86_400_000
  const baseReg = Date.parse('2026-12-01T00:00:00.000Z')

  const sRegistered = await createStudentFixture(db, {
    name: 'Riya Registered',
    email: 'riya@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 1 * day),
  })
  const sPending = await createStudentFixture(db, {
    name: 'Pranav Pending',
    email: 'pranav@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 2 * day),
  })
  const sWithdrawn = await createStudentFixture(db, {
    name: 'Waqar Withdrawn',
    email: 'waqar@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 3 * day),
  })
  const sUpcoming = await createStudentFixture(db, {
    name: 'Uday Upcoming',
    email: 'uday@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 4 * day),
  })
  const sActive = await createStudentFixture(db, {
    name: 'Aarav Active',
    email: 'aarav.secret@example.test',
    phone: '+12025550155',
    fatherName: 'Rajesh Sharma',
    level: Level.CLASS_11,
    dateOfBirth: new Date(Date.UTC(2010, 4, 12)),
    schoolName: 'Sample Public School',
    proposedGuardianName: 'Rajesh Sharma',
    registeredAt: new Date(baseReg + 5 * day),
  })
  const sActiveBoundary = await createStudentFixture(db, {
    name: 'Anaya Boundary',
    email: 'anaya@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 6 * day),
  })
  const sExpired = await createStudentFixture(db, {
    name: 'Eshan Expired',
    email: 'eshan@example.test',
    level: Level.CLASS_11,
    registeredAt: new Date(baseReg + 7 * day),
  })
  const sMulti = await createStudentFixture(db, {
    name: 'Meera Multi',
    email: 'meera@example.test',
    phone: '+12025550166',
    level: Level.CLASS_12,
    registeredAt: new Date(baseReg + 8 * day),
  })
  const sBatch2Only = await createStudentFixture(db, {
    name: 'Kabir BatchTwo',
    email: 'kabir.private@example.test',
    phone: '+12025550177',
    level: Level.CLASS_12,
    registeredAt: new Date(baseReg + 9 * day),
  })

  // Verified + revoked guardian links on sActive.
  const verifiedGuardianAcc = await db.account.create({
    data: { name: 'Rajesh Verified', email: 'parent.verified@example.test', phoneLookup: randomBytes(16).toString('hex'), verifiedAt: new Date() },
  })
  const revokedGuardianAcc = await db.account.create({
    data: { name: 'Revoked Guardian', email: 'parent.revoked@example.test', phoneLookup: randomBytes(16).toString('hex'), verifiedAt: new Date() },
  })
  await db.guardianLink.createMany({
    data: [
      { studentId: sActive.id, guardianId: verifiedGuardianAcc.id, relation: GuardianRelation.FATHER, verifiedAt: new Date(nowMs - 5 * day) },
      { studentId: sActive.id, guardianId: revokedGuardianAcc.id, relation: GuardianRelation.OTHER, verifiedAt: new Date(nowMs - 10 * day), revokedAt: new Date(nowMs - 1 * day) },
    ],
  })

  // Enrollment records across every lifecycle state.
  await db.enrollment.createMany({
    data: [
      // Pending
      { studentId: sPending.id, batchId: batch1.id, startsAt: null, closedAt: null, selectedAt: new Date(nowMs - 3 * day) },
      // Withdrawn
      { studentId: sWithdrawn.id, batchId: batch1.id, startsAt: null, closedAt: new Date(nowMs - 2 * day), selectedAt: new Date(nowMs - 4 * day) },
      // Upcoming
      { studentId: sUpcoming.id, batchId: batch1.id, startsAt: new Date(nowMs + 5 * day), endsAt: null, selectedAt: new Date(nowMs - 2 * day) },
      // Active with closedAt populated (choice closed on activation — MUST remain ACTIVE!)
      { studentId: sActive.id, batchId: batch1.id, startsAt: new Date(nowMs - 5 * day), closedAt: new Date(nowMs - 5 * day), endsAt: null, selectedAt: new Date(nowMs - 6 * day) },
      // Active with future endsAt
      { studentId: sActiveBoundary.id, batchId: batch1.id, startsAt: new Date(nowMs - 2 * day), endsAt: new Date(nowMs + 10 * day), selectedAt: new Date(nowMs - 3 * day) },
      // Expired (ended in the past)
      { studentId: sExpired.id, batchId: batch1.id, startsAt: new Date(nowMs - 20 * day), endsAt: new Date(nowMs - 1 * day), selectedAt: new Date(nowMs - 21 * day) },
      // Multi-enrollment student: EXPIRED in batch1 + ACTIVE in batch2
      { studentId: sMulti.id, batchId: batch1.id, startsAt: new Date(nowMs - 30 * day), endsAt: new Date(nowMs - 5 * day), selectedAt: new Date(nowMs - 31 * day) },
      { studentId: sMulti.id, batchId: batch2.id, startsAt: new Date(nowMs - 3 * day), endsAt: null, selectedAt: new Date(nowMs - 4 * day) },
      // Batch2 only
      { studentId: sBatch2Only.id, batchId: batch2.id, startsAt: new Date(nowMs - 1 * day), endsAt: null, selectedAt: new Date(nowMs - 2 * day) },
    ],
  })

  // === DIRECTORY TESTS ===
  const allAdmin = await request(base, '/staff/students', { headers: admin.authHeader })
  assert.equal(allAdmin.status, 200)
  assert.equal(allAdmin.json.total, 9)
  assert.equal(allAdmin.json.items.length, 9)
  assert.equal(allAdmin.json.nextCursor, null)
  // Newest registration first.
  assert.equal(allAdmin.json.items[0].id, sBatch2Only.id)
  assert.equal(allAdmin.json.items[8].id, sRegistered.id)
  // Multi-enrollment student appears exactly once with primary status ACTIVE (batch2).
  const multiRows = allAdmin.json.items.filter(item => item.id === sMulti.id)
  assert.equal(multiRows.length, 1)
  assert.equal(multiRows[0].enrollmentStatus, 'ACTIVE')
  assert.equal(multiRows[0].batch.id, batch2.id)

  // Pagination across 3 pages (limit=3) produces zero duplicates or skips and consistent total.
  const seenIds = []
  let cursor = null
  for (let page = 0; page < 3; page++) {
    const qs = cursor ? `?limit=3&cursor=${encodeURIComponent(cursor)}` : '?limit=3'
    const res = await request(base, '/staff/students' + qs, { headers: admin.authHeader })
    assert.equal(res.status, 200)
    assert.equal(res.json.total, 9)
    assert.equal(res.json.items.length, 3)
    seenIds.push(...res.json.items.map(i => i.id))
    cursor = res.json.nextCursor
  }
  assert.equal(cursor, null)
  assert.equal(new Set(seenIds).size, 9)

  // Independent & combined filters.
  const statusActive = await request(base, '/staff/students?status=ACTIVE', { headers: admin.authHeader })
  assert.equal(statusActive.status, 200)
  assert.equal(statusActive.json.total, 4) // sActive, sActiveBoundary, sMulti, sBatch2Only

  const statusExpiredGlobal = await request(base, '/staff/students?status=EXPIRED', { headers: admin.authHeader })
  assert.equal(statusExpiredGlobal.json.total, 1) // ONLY sExpired (sMulti is ACTIVE overall!)
  assert.equal(statusExpiredGlobal.json.items[0].id, sExpired.id)

  const statusExpiredBatch1 = await request(base, `/staff/students?batchId=${batch1.id}&status=EXPIRED`, { headers: admin.authHeader })
  assert.equal(statusExpiredBatch1.json.total, 2) // sExpired AND sMulti (both EXPIRED inside batch1!)

  assert.equal((await request(base, '/staff/students?status=REGISTERED', { headers: admin.authHeader })).json.items[0].id, sRegistered.id)
  assert.equal((await request(base, '/staff/students?status=PENDING', { headers: admin.authHeader })).json.items[0].id, sPending.id)
  assert.equal((await request(base, '/staff/students?status=WITHDRAWN', { headers: admin.authHeader })).json.items[0].id, sWithdrawn.id)
  assert.equal((await request(base, '/staff/students?status=UPCOMING', { headers: admin.authHeader })).json.items[0].id, sUpcoming.id)

  // Search by name, email, and exact E.164 phoneLookup (Admin).
  assert.equal((await request(base, '/staff/students?search=aarav', { headers: admin.authHeader })).json.items[0].id, sActive.id)
  assert.equal((await request(base, '/staff/students?search=aarav.secret@example.test', { headers: admin.authHeader })).json.items[0].id, sActive.id)
  assert.equal((await request(base, '/staff/students?search=' + encodeURIComponent('+12025550155'), { headers: admin.authHeader })).json.items[0].id, sActive.id)
  const combined = await request(base, `/staff/students?classLevel=11th&batchId=${batch1.id}&status=ACTIVE&search=boundary`, { headers: admin.authHeader })
  assert.equal(combined.json.total, 1)
  assert.equal(combined.json.items[0].id, sActiveBoundary.id)

  // Invalid query parameters rejected with 400.
  for (const qs of [
    '?limit=0',
    '?limit=101',
    '?limit=abc',
    '?status=BOGUS',
    '?classLevel=CLASS_11',
    '?batchId=not-a-uuid',
    '?cursor=invalid-cursor',
    '?search=' + 'a'.repeat(101),
  ]) {
    assert.equal((await request(base, '/staff/students' + qs, { headers: admin.authHeader })).status, 400, `Expected 400 for ${qs}`)
  }

  // === STUDENT PROFILE TESTS ===
  const adminProfile = await request(base, `/staff/students/${sActive.id}`, { headers: admin.authHeader })
  assert.equal(adminProfile.status, 200)
  assert.equal(adminProfile.json.name, 'Aarav Active')
  assert.equal(adminProfile.json.email, 'aarav.secret@example.test')
  assert.equal(adminProfile.json.dateOfBirth, '2010-05-12')
  assert.equal(adminProfile.json.schoolName, 'Sample Public School')
  assert.equal(adminProfile.json.proposedGuardianName, 'Rajesh Sharma')
  // Only active verified guardian link returned (revoked excluded).
  assert.equal(adminProfile.json.guardians.length, 1)
  assert.equal(adminProfile.json.guardians[0].name, 'Rajesh Verified')
  assert.equal(adminProfile.json.guardians[0].relation, 'FATHER')
  // Sensitive fields never exposed.
  const rawAdminProfile = JSON.stringify(adminProfile.json)
  for (const forbidden of ['phoneLookup', 'phoneProtected', 'addressProtected', 'proposedGuardianContact', 'verifiedAt', 'disabledAt', 'accountId']) {
    assert.equal(rawAdminProfile.includes(forbidden), false, `Forbidden field leaked: ${forbidden}`)
  }

  // TeacherA viewing sMulti (EXPIRED in batch1, ACTIVE in batch2) is denied (404) because TeacherA only sees ACTIVE students in assigned batches!
  assert.equal((await request(base, `/staff/students/${sMulti.id}`, { headers: teacherA.authHeader })).status, 404)
  // TeacherA viewing pending/withdrawn/upcoming/expired students in batch1 is also denied (404).
  for (const nonActive of [sPending, sWithdrawn, sUpcoming, sExpired]) {
    assert.equal((await request(base, `/staff/students/${nonActive.id}`, { headers: teacherA.authHeader })).status, 404)
  }

  // TeacherB (assigned to batch2) viewing sMulti sees ONLY batch2 (ACTIVE) and NO restricted fields.
  const teacherMultiProfile = await request(base, `/staff/students/${sMulti.id}`, { headers: teacherB.authHeader })
  assert.equal(teacherMultiProfile.status, 200)
  assert.equal(teacherMultiProfile.json.email, null)
  assert.equal(teacherMultiProfile.json.enrollmentStatus, 'ACTIVE')
  assert.equal(teacherMultiProfile.json.enrollments.length, 1)
  assert.equal(teacherMultiProfile.json.enrollments[0].batch.id, batch2.id)
  assert.equal('dateOfBirth' in teacherMultiProfile.json, false)
  assert.equal('schoolName' in teacherMultiProfile.json, false)
  assert.equal('proposedGuardianName' in teacherMultiProfile.json, false)

  // TeacherA viewing sActive sees guardian name & relation, NOT guardian email.
  const teacherActiveProfile = await request(base, `/staff/students/${sActive.id}`, { headers: teacherA.authHeader })
  assert.equal(teacherActiveProfile.status, 200)
  assert.equal('email' in teacherActiveProfile.json.guardians[0], false)

  // Unassigned / unrelated student profile returns 404; invalid UUID returns 400.
  assert.equal((await request(base, `/staff/students/${sBatch2Only.id}`, { headers: teacherA.authHeader })).status, 404)
  assert.equal((await request(base, `/staff/students/${sRegistered.id}`, { headers: teacherA.authHeader })).status, 404)
  assert.equal((await request(base, '/staff/students/00000000-0000-4000-8000-000000000999', { headers: admin.authHeader })).status, 404)
  assert.equal((await request(base, '/staff/students/not-a-uuid', { headers: admin.authHeader })).status, 400)

  // === TEACHER DIRECTORY SCOPE & ZERO-LEAKAGE TESTS ===
  const teacherADir = await request(base, '/staff/students', { headers: teacherA.authHeader })
  assert.equal(teacherADir.status, 200)
  // TeacherA sees ONLY ACTIVE enrollments in batch1: sActive + sActiveBoundary = 2!
  assert.equal(teacherADir.json.total, 2)
  assert.deepEqual(new Set(teacherADir.json.items.map(i => i.id)), new Set([sActive.id, sActiveBoundary.id]))
  assert.ok(teacherADir.json.items.every(i => i.email === null && i.enrollmentStatus === 'ACTIVE'))
  // Non-ACTIVE status filters return 0 for Teachers.
  for (const st of ['PENDING', 'WITHDRAWN', 'UPCOMING', 'EXPIRED', 'REGISTERED']) {
    const res = await request(base, `/staff/students?status=${st}`, { headers: teacherA.authHeader })
    assert.equal(res.status, 200)
    assert.equal(res.json.total, 0, `Expected 0 for teacher filtering status=${st}`)
  }

  // Searching unrelated student's name/email/phone reveals nothing.
  for (const q of ['Kabir', 'kabir.private@example.test', '+12025550177', 'aarav.secret@example.test', '+12025550155']) {
    const leak = await request(base, '/staff/students?search=' + encodeURIComponent(q), { headers: teacherA.authHeader })
    assert.equal(leak.status, 200)
    assert.equal(leak.json.total, 0, `Unexpected search leak for "${q}"`)
  }

  // Unassigned teacher sees empty directory and 403 on batch filter / roster.
  assert.deepEqual((await request(base, '/staff/students', { headers: teacherUnassigned.authHeader })).json, { items: [], nextCursor: null, total: 0 })
  assert.equal((await request(base, `/staff/students?batchId=${batch1.id}`, { headers: teacherUnassigned.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/students?batchId=${batch2.id}`, { headers: teacherA.authHeader })).status, 403)

  // === ROSTER TESTS ===
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster`)).status, 401)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster`, { headers: studentRole.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster`, { headers: guardianRole.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch2.id}/roster`, { headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, '/staff/batches/00000000-0000-4000-8000-000000000999/roster', { headers: admin.authHeader })).status, 404)

  // Strictly ACTIVE enrollments only on batch1: sActive (with closedAt set) + sActiveBoundary = 2!
  const rosterP1 = await request(base, `/staff/batches/${batch1.id}/roster?limit=1`, { headers: teacherA.authHeader })
  assert.equal(rosterP1.status, 200)
  assert.equal(rosterP1.json.batch.id, batch1.id)
  assert.equal(rosterP1.json.total, 2)
  assert.equal(rosterP1.json.items.length, 1)
  assert.ok(rosterP1.json.nextCursor)
  assert.equal(rosterP1.json.items[0].email, null)

  const rosterP2 = await request(base, `/staff/batches/${batch1.id}/roster?limit=1&cursor=${encodeURIComponent(rosterP1.json.nextCursor)}`, { headers: teacherA.authHeader })
  assert.equal(rosterP2.status, 200)
  assert.equal(rosterP2.json.total, 2)
  assert.equal(rosterP2.json.items.length, 1)
  assert.equal(rosterP2.json.nextCursor, null)
  assert.deepEqual(
    new Set([rosterP1.json.items[0].studentId, rosterP2.json.items[0].studentId]),
    new Set([sActive.id, sActiveBoundary.id]),
  )

  // Roster search: Admin can search email/phone; Teacher cannot probe email.
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster?search=aarav.secret@example.test`, { headers: admin.authHeader })).json.total, 1)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster?search=aarav.secret@example.test`, { headers: teacherA.authHeader })).json.total, 0)

  // Empty batch returns 0 enrolled students.
  const emptyRoster = await request(base, `/staff/batches/${emptyBatch.id}/roster`, { headers: admin.authHeader })
  assert.equal(emptyRoster.status, 200)
  assert.equal(emptyRoster.json.batch.id, emptyBatch.id)
  assert.deepEqual(emptyRoster.json.items, [])
  assert.equal(emptyRoster.json.total, 0)
  assert.equal(emptyRoster.json.nextCursor, null)

  // Revoking teacherA's assignment immediately denies roster and profile access.
  await db.teachingAssignment.updateMany({
    where: { teacherId: teacherA.accountId, batchId: batch1.id },
    data: { revokedAt: new Date() },
  })
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster`, { headers: teacherA.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/students/${sActive.id}`, { headers: teacherA.authHeader })).status, 404)
  assert.deepEqual((await request(base, '/staff/students', { headers: teacherA.authHeader })).json, { items: [], nextCursor: null, total: 0 })

  // === QA COVERAGE-GAP REGRESSION TESTS ===
  // 1) Duplicate query params rejected with 400.
  for (const qs of ['?limit=1&limit=2', '?search=a&search=b', '?status=ACTIVE&status=PENDING', '?cursor=a&cursor=b']) {
    assert.equal((await request(base, '/staff/students' + qs, { headers: admin.authHeader })).status, 400, `Expected 400 for ${qs}`)
  }

  // 2) Malformed / non-canonical cursor returns 400 INVALID_CURSOR (including bad UUID and padding).
  const validCursor = Buffer.from(JSON.stringify({ ts: new Date(baseReg).toISOString(), id: sActive.id })).toString('base64url')
  const badUuidCursor = Buffer.from(JSON.stringify({ ts: new Date(baseReg).toISOString(), id: 'not-a-uuid' })).toString('base64url')
  const extraKeyCursor = Buffer.from(JSON.stringify({ ts: new Date(baseReg).toISOString(), id: sActive.id, extra: 1 })).toString('base64url')
  for (const c of [validCursor + '===', badUuidCursor, extraKeyCursor]) {
    const res = await request(base, `/staff/students?cursor=${encodeURIComponent(c)}`, { headers: admin.authHeader })
    assert.equal(res.status, 400)
    assert.equal(res.json.error.code, 'INVALID_CURSOR')
  }

  // 3) Cache-Control: no-store & CSRF cross-site check.
  const ccRes = await request(base, '/staff/students', { headers: admin.authHeader })
  assert.equal(ccRes.headers.get('cache-control'), 'no-store')
  const csrfRes = await request(base, '/staff/students', { headers: { ...admin.authHeader, 'sec-fetch-site': 'cross-site' } })
  assert.equal(csrfRes.status, 403)

  // 4) Roster phone search parity (Admin matches, Teacher gets 0).
  const teacherC = await createAccountAndSession(db, Role.TEACHER, { name: 'Teacher C' })
  await db.teachingAssignment.createMany({
    data: [
      { teacherId: teacherC.accountId, batchId: batch1.id },
      { teacherId: teacherC.accountId, batchId: batch2.id },
    ],
  })
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster?search=` + encodeURIComponent('+12025550155'), { headers: admin.authHeader })).json.total, 1)
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster?search=` + encodeURIComponent('+12025550155'), { headers: teacherC.authHeader })).json.total, 0)

  // 5) Partial multi-batch revocation: revoking batch1 leaves batch2 accessible to teacherC.
  await db.teachingAssignment.updateMany({
    where: { teacherId: teacherC.accountId, batchId: batch1.id },
    data: { revokedAt: new Date() },
  })
  assert.equal((await request(base, `/staff/batches/${batch1.id}/roster`, { headers: teacherC.authHeader })).status, 403)
  assert.equal((await request(base, `/staff/batches/${batch2.id}/roster`, { headers: teacherC.authHeader })).status, 200)
  assert.equal((await request(base, `/staff/students/${sBatch2Only.id}`, { headers: teacherC.authHeader })).status, 200)
  assert.equal((await request(base, `/staff/students/${sActive.id}`, { headers: teacherC.authHeader })).status, 404)

  // 6) Edge filters: status=REGISTERED with batchId, Teacher status=REGISTERED, whitespace search, limit=100.
  assert.equal((await request(base, `/staff/students?batchId=${batch1.id}&status=REGISTERED`, { headers: admin.authHeader })).json.total, 0)
  assert.equal((await request(base, '/staff/students?status=REGISTERED', { headers: teacherC.authHeader })).json.total, 0)
  assert.equal((await request(base, '/staff/students?search=%20%20%20&limit=100', { headers: admin.authHeader })).json.total, 9)

  // 7) Tie-breaker pagination when multiple students share the exact same registeredAt.
  const sameTime = new Date('2026-12-20T12:00:00.000Z')
  await createStudentFixture(db, { name: 'Tie One', level: Level.DROPPER, registeredAt: sameTime })
  await createStudentFixture(db, { name: 'Tie Two', level: Level.DROPPER, registeredAt: sameTime })
  await createStudentFixture(db, { name: 'Tie Three', level: Level.DROPPER, registeredAt: sameTime })
  const tieSeen = []
  let tieCursor = null
  for (let i = 0; i < 3; i++) {
    const qs = tieCursor ? `?classLevel=Dropper&limit=1&cursor=${encodeURIComponent(tieCursor)}` : '?classLevel=Dropper&limit=1'
    const res = await request(base, '/staff/students' + qs, { headers: admin.authHeader })
    assert.equal(res.status, 200)
    assert.equal(res.json.total, 3)
    assert.equal(res.json.items.length, 1)
    tieSeen.push(res.json.items[0].id)
    tieCursor = res.json.nextCursor
  }
  assert.equal(tieCursor, null)
  assert.equal(new Set(tieSeen).size, 3)
})

test('directory.utils lifecycle boundaries, precedence, and OTP_PROVIDER guard', () => {
  const { classifyEnrollment, pickPrimaryEnrollment, computePhoneLookupForSearch } = require('../dist/modules/directory/directory.utils')
  const now = new Date('2027-01-10T10:00:00.000Z')

  assert.equal(classifyEnrollment({ startsAt: now, endsAt: null, closedAt: null }, now), 'ACTIVE')
  assert.equal(classifyEnrollment({ startsAt: new Date('2027-01-01T00:00:00Z'), endsAt: now, closedAt: null }, now), 'EXPIRED')
  assert.equal(classifyEnrollment({ startsAt: new Date('2027-01-10T10:00:01Z'), endsAt: null, closedAt: null }, now), 'UPCOMING')
  assert.equal(classifyEnrollment({ startsAt: null, endsAt: null, closedAt: null }, now), 'PENDING')
  assert.equal(classifyEnrollment({ startsAt: null, endsAt: null, closedAt: now }, now), 'WITHDRAWN')
  assert.equal(classifyEnrollment({ startsAt: now, endsAt: null, closedAt: now }, now), 'ACTIVE')

  const base = { selectedAt: now, endsAt: null, closedAt: null }
  assert.equal(pickPrimaryEnrollment([
    { ...base, id: '1', startsAt: null, closedAt: now },
    { ...base, id: '2', startsAt: new Date('2027-01-01T00:00:00Z'), endsAt: now },
  ], now).status, 'EXPIRED')
  assert.equal(pickPrimaryEnrollment([
    { ...base, id: '1', startsAt: new Date('2027-01-01T00:00:00Z'), endsAt: now },
    { ...base, id: '2', startsAt: null, closedAt: null },
  ], now).status, 'PENDING')
  assert.equal(pickPrimaryEnrollment([
    { ...base, id: '1', startsAt: null, closedAt: null },
    { ...base, id: '2', startsAt: new Date('2027-01-11T00:00:00Z') },
  ], now).status, 'UPCOMING')

  const prevMode = process.env.OTP_PROVIDER
  const prevSecret = process.env.AUTH_SECRET
  try {
    process.env.AUTH_SECRET = 'a'.repeat(64)
    process.env.OTP_PROVIDER = 'invalid_mode'
    assert.equal(computePhoneLookupForSearch('+12025550155'), null)
    process.env.OTP_PROVIDER = 'disabled'
    assert.equal(computePhoneLookupForSearch('+12025550155'), null)
    process.env.OTP_PROVIDER = 'local'
    assert.match(computePhoneLookupForSearch('+12025550155'), /^[0-9a-f]{64}$/)
    process.env.OTP_PROVIDER = 'sms'
    assert.match(computePhoneLookupForSearch('+12025550155'), /^[0-9a-f]{64}$/)
  } finally {
    process.env.OTP_PROVIDER = prevMode
    process.env.AUTH_SECRET = prevSecret
  }
})
