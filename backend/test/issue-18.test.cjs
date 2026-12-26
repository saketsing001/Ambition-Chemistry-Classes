const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { mkdtemp, readdir, rm } = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { AttendanceClosureService } = require('../dist/modules/attendance/attendance-closure.service')
const { CourseworkCountsService } = require('../dist/modules/coursework/coursework-counts.service')
const { NotificationsService } = require('../dist/modules/notifications/notifications.service')
const { AudienceResolverService } = require('../dist/modules/notifications/audience-resolver.service')

const PDF_BYTES = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('fictional coursework payload')])

async function listFiles(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await listFiles(full))
    else out.push(full)
  }
  return out
}

async function waitForCleanup(storageDir, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const files = await listFiles(storageDir)
    if (files.length === 0) return files
    await new Promise(r => setTimeout(r, 25))
  }
  return listFiles(storageDir)
}

function sortedRecipients(notices) {
  return notices.map(n => `${n.recipientId}:${n.role}`).sort()
}

test('Issue #18 Day 4 cross-module verification on disposable local PostgreSQL', async t => {
  const adminDb = new PrismaService()
  const dbName = 'ambition_auth_test_' + randomBytes(8).toString('hex')
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'ambition-i18-pg-'))
  const prevEnv = { ...process.env }
  await adminDb.$executeRawUnsafe('CREATE DATABASE ' + dbName)
  let app
  t.after(async () => {
    await app?.close()
    await rm(storageDir, { recursive: true, force: true })
    await adminDb.$executeRawUnsafe('DROP DATABASE ' + dbName)
    await adminDb.$disconnect()
    for (const key of Object.keys(process.env)) delete process.env[key]
    Object.assign(process.env, prevEnv)
  })

  const url = new URL(process.env.DATABASE_URL)
  url.pathname = '/' + dbName
  const authSecret = randomBytes(32).toString('hex')
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    NODE_ENV: 'test',
    OTP_PROVIDER: 'local',
    OTP_INBOX_PORT: '14005',
    AUTH_SECRET: authSecret,
    FILE_STORAGE_PROVIDER: 'local',
    LOCAL_STORAGE_DIR: storageDir,
    FILE_MAX_COURSEWORK_BYTES: '4096',
    ATTENDANCE_POLICIES_JSON: JSON.stringify({
      'v1-test': { latitude: 0, longitude: 0, openOffsetMinutes: -15, closeOffsetMinutes: 15 },
    }),
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })

  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const counts = app.get(CourseworkCountsService)
  const closure = app.get(AttendanceClosureService)
  const notifications = app.get(NotificationsService)
  const resolver = app.get(AudienceResolverService)
  const base = await app.getUrl() + '/v1'

  const mac = value => createHmac('sha256', authSecret).update('local:' + value).digest('hex')
  const now = new Date()
  const past = new Date(now.getTime() - 3_600_000)
  const future = new Date(now.getTime() + 86_400_000)
  const farFuture = new Date(now.getTime() + 7 * 86_400_000)

  async function makeSession(role, suffix, opts = {}) {
    const token = randomBytes(32).toString('base64url')
    const account = await db.account.create({
      data: {
        phoneLookup: mac('phone:+120255501' + suffix),
        verifiedAt: past,
        disabledAt: opts.disabled ? now : null,
        grants: { create: { role, grantedAt: past } },
      },
      include: { grants: true },
    })
    const authSession = await db.authSession.create({
      data: { accountId: account.id, grantId: account.grants[0].id, role, tokenDigest: mac('session:' + token), expiresAt: future },
    })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId: account.id,
      principal: { accountId: account.id, grantId: account.grants[0].id, role, expiresAt: future, sessionId: authSession.id },
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
    }
  }

  const adminUser = await makeSession('ADMIN', '80')
  const disabledAdmin = await makeSession('ADMIN', '87', { disabled: true })
  const teacherA = await makeSession('TEACHER', '81')
  const teacherB = await makeSession('TEACHER', '82')
  const studentA = await makeSession('STUDENT', '83')
  const studentB = await makeSession('STUDENT', '84')
  const pending = await makeSession('STUDENT', '85')
  const guardian = await makeSession('GUARDIAN', '86')
  const revokedGuardian = await makeSession('GUARDIAN', '88')

  const batchA = await db.batch.create({
    data: {
      name: 'Batch A', level: 'CLASS_12', medium: 'ENGLISH',
      defaultStartTime: new Date('1970-01-01T09:00:00Z'), defaultEndTime: new Date('1970-01-01T10:00:00Z'),
      defaultWeekdays: ['MON'], startsOn: new Date('2026-12-01'), timeZone: 'Asia/Kolkata',
    },
  })
  const batchB = await db.batch.create({
    data: {
      name: 'Batch B', level: 'CLASS_12', medium: 'ENGLISH',
      defaultStartTime: new Date('1970-01-01T11:00:00Z'), defaultEndTime: new Date('1970-01-01T12:00:00Z'),
      defaultWeekdays: ['TUE'], startsOn: new Date('2026-12-01'), timeZone: 'Asia/Kolkata',
    },
  })
  await db.teachingAssignment.createMany({
    data: [
      { teacherId: teacherA.accountId, batchId: batchA.id, grantedAt: past },
      { teacherId: teacherB.accountId, batchId: batchB.id, grantedAt: past },
    ],
  })

  const sA = await db.student.create({ data: { accountId: studentA.accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' } })
  const sB = await db.student.create({ data: { accountId: studentB.accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' } })
  const sP = await db.student.create({ data: { accountId: pending.accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' } })
  await db.enrollment.createMany({
    data: [
      { studentId: sA.id, batchId: batchA.id, selectedAt: past, startsAt: past },
      { studentId: sA.id, batchId: batchB.id, selectedAt: past, startsAt: past },
      { studentId: sB.id, batchId: batchB.id, selectedAt: past, startsAt: past },
    ],
  })
  const link = await db.guardianLink.create({ data: { studentId: sA.id, guardianId: guardian.accountId, relation: 'FATHER', verifiedAt: past } })
  await db.guardianLink.create({ data: { studentId: sA.id, guardianId: revokedGuardian.accountId, relation: 'MOTHER', verifiedAt: past, revokedAt: now } })
  void disabledAdmin

  const upload = (user, purpose, body) =>
    fetch(`${base}/assets?purpose=${purpose}`, {
      method: 'POST', headers: { ...user.headers, 'content-type': 'application/pdf' }, body,
    })
  const jsonReq = (method, p, user, body, headers = {}) => fetch(`${base}${p}`, {
    method,
    headers: { ...user.headers, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  await t.test('interrupted upload, unauthorized download, coursework counts and notification retry on real PG', async () => {
    // Interrupted upload cleanup.
    const parsed = new URL(`${base}/assets?purpose=SUBMISSION`)
    await new Promise((resolve, reject) => {
      const socket = net.connect(Number(parsed.port), '127.0.0.1', () => {
        socket.write(
          `POST ${parsed.pathname}${parsed.search} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${parsed.port}\r\n` +
          `Authorization: ${studentA.headers.authorization}\r\n` +
          `Content-Type: application/pdf\r\nContent-Length: 500\r\n\r\n`
        )
        socket.write(PDF_BYTES)
        setTimeout(() => { socket.destroy(); resolve() }, 50)
      })
      socket.on('error', reject)
    })
    assert.deepEqual(await waitForCleanup(storageDir), [])
    assert.equal(await db.asset.count(), 0)

    // Spoofed file rejected.
    assert.equal((await upload(studentA, 'SUBMISSION', Buffer.from('<script>alert(1)</script>'))).status, 400)
    assert.equal(await db.asset.count(), 0)

    const mat = await (await upload(teacherA, 'MATERIAL', PDF_BYTES)).json()
    assert.equal((await jsonReq('POST', `/staff/batches/${batchA.id}/materials`, teacherA, { title: 'Notes', assetId: mat.id })).status, 201)
    const okDownload = await fetch(`${base}/assets/${mat.id}/content`, { headers: studentA.headers })
    assert.equal(okDownload.status, 200)
    assert.equal(okDownload.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(okDownload.headers.get('cache-control'), 'private, no-store')
    assert.equal(okDownload.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.equal((await fetch(`${base}/assets/${mat.id}/content`, { headers: studentB.headers })).status, 404)
    assert.equal((await fetch(`${base}/assets/${mat.id}/content`, { headers: pending.headers })).status, 404)
    assert.equal((await fetch(`${base}/assets/${mat.id}/content`, { headers: teacherB.headers })).status, 404)
    assert.equal((await fetch(`${base}/assets/${mat.id}/content`, { headers: guardian.headers })).status, 404)

    // Past deadline rejected on publish.
    assert.equal((await jsonReq('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'Past HW', instructions: 'Invalid', dueAt: past.toISOString(),
    })).status, 400)

    const a1 = await (await jsonReq('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'HW 1', instructions: 'Set 1', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-pg-a1' })).json()
    const a2 = await (await jsonReq('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'HW 2', instructions: 'Set 2', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-pg-a2' })).json()
    const a3 = await (await jsonReq('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'HW 3', instructions: 'Set 3', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-pg-a3' })).json()

    const s1 = await (await upload(studentA, 'SUBMISSION', PDF_BYTES)).json()
    const s2 = await (await upload(studentA, 'SUBMISSION', PDF_BYTES)).json()
    const s3 = await (await upload(studentA, 'SUBMISSION', PDF_BYTES)).json()
    const sBAsset = await (await upload(studentB, 'SUBMISSION', PDF_BYTES)).json()
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, guardian, { assetId: s1.id })).status, 403)
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentB, { assetId: sBAsset.id })).status, 404)

    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: s1.id }, { 'idempotency-key': 'i18-pg-s1' })).status, 201)
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: s1.id }, { 'idempotency-key': 'i18-pg-s1' })).status, 200)
    assert.equal((await jsonReq('POST', `/assignments/${a2.id}/submissions`, studentA, { assetId: s2.id }, { 'idempotency-key': 'i18-pg-s2' })).status, 201)
    assert.equal((await fetch(`${base}/assets/${s1.id}/content`, { headers: studentB.headers })).status, 404)
    assert.equal((await fetch(`${base}/assets/${s1.id}/content`, { headers: guardian.headers })).status, 404)

    // Asset reuse & late submission checks.
    assert.equal((await jsonReq('POST', `/assignments/${a3.id}/submissions`, studentA, { assetId: s1.id })).status, 409)
    await db.assignment.update({ where: { id: a3.id }, data: { publishedAt: new Date(past.getTime() - 1000), dueAt: past } })
    assert.equal((await jsonReq('POST', `/assignments/${a3.id}/submissions`, studentA, { assetId: s3.id })).status, 409)
    await db.assignment.update({ where: { id: a3.id }, data: { cancelledAt: now } })

    assert.deepEqual(
      await counts.forStudent(studentA.principal, sA.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA.id }),
      { eligible: 2, submitted: 2, completed: 0 },
    )
    const c1 = await (await jsonReq('PUT', `/staff/assignments/${a1.id}/submissions/${sA.id}/completion`, teacherA)).json()
    const c2 = await (await jsonReq('PUT', `/staff/assignments/${a1.id}/submissions/${sA.id}/completion`, teacherA)).json()
    assert.equal(c1.completedAt, c2.completedAt)
    for (const viewer of [studentA, guardian, teacherA, adminUser]) {
      assert.deepEqual(
        await counts.forStudent(viewer.principal, sA.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA.id }),
        { eligible: 2, submitted: 2, completed: 1 },
      )
    }
    assert.deepEqual(
      await counts.forStudent(studentA.principal, sA.id, {
        from: new Date(farFuture.getTime() + 1000),
        until: new Date(farFuture.getTime() + 2000),
        asOf: new Date(farFuture.getTime() + 2000),
        batchId: batchA.id,
      }),
      { eligible: 0, submitted: 0, completed: 0 },
    )

    // Verify atomic ASSIGNMENT_PUBLISHED notices for studentA only.
    const asgnEvs = await db.outboxEvent.findMany({ where: { kind: 'ASSIGNMENT_PUBLISHED' } })
    assert.equal(asgnEvs.length, 3)
    for (const ev of asgnEvs) {
      assert.deepEqual(await notifications.dispatchEvent(ev.id), { processed: false, createdCount: 0 })
      const evNotices = await db.notice.findMany({ where: { eventId: ev.id } })
      assert.deepEqual(sortedRecipients(evNotices), [`${studentA.accountId}:STUDENT`])
    }

    // Overlapping announcement + HTTP replay + exact recipients.
    const annRes = await jsonReq('POST', '/staff/announcements', adminUser, {
      title: 'Exam Info', body: 'Schedule soon', studentIds: [sA.id, sP.id], batchIds: [batchA.id, batchB.id],
    }, { 'idempotency-key': 'i18-pg-ann' })
    assert.equal(annRes.status, 201)
    const ann = await annRes.json()
    assert.equal((await jsonReq('POST', '/staff/announcements', adminUser, {
      title: 'Exam Info', body: 'Schedule soon', studentIds: [sA.id, sP.id], batchIds: [batchA.id, batchB.id],
    }, { 'idempotency-key': 'i18-pg-ann' })).status, 200)
    const annEv = await db.outboxEvent.findUnique({ where: { eventKey: `announcement_published:${ann.id}` } })
    assert.deepEqual(await notifications.dispatchEvent(annEv.id), { processed: true, createdCount: 3 })
    assert.deepEqual(await notifications.dispatchEvent(annEv.id), { processed: false, createdCount: 0 })
    assert.deepEqual(
      sortedRecipients(await db.notice.findMany({ where: { eventId: annEv.id } })),
      [
        `${pending.accountId}:STUDENT`,
        `${studentA.accountId}:STUDENT`,
        `${studentB.accountId}:STUDENT`,
      ].sort(),
    )

    // Absence closure (double-close) + transient failure retry + exact recipients + live revocation.
    const sess = await db.classSession.create({
      data: {
        batchId: batchA.id, startsAt: new Date(past.getTime() + 60_000),
        endsAt: new Date(past.getTime() + 120_000), closesAt: new Date(past.getTime() + 120_000),
        locationPolicyVersion: 'v1-test',
      },
    })
    assert.deepEqual(await closure.close(sess.id), { eligible: 1, present: 0, absent: 1 })
    assert.deepEqual(await closure.close(sess.id), { eligible: 1, present: 0, absent: 1 })
    const absEv = await db.outboxEvent.findFirst({ where: { kind: 'ATTENDANCE_ABSENT' } })

    const orig = resolver.resolveRecipients.bind(resolver)
    resolver.resolveRecipients = async () => { throw new Error('simulated outage') }
    assert.deepEqual(await notifications.processPendingOutbox(10), { processed: 0, failed: 1 })
    const failedEv = await db.outboxEvent.findUnique({ where: { id: absEv.id } })
    assert.equal(failedEv.attempts, 1)
    assert.equal(failedEv.processedAt, null)
    assert.equal(await db.notice.count({ where: { eventId: absEv.id } }), 0)

    resolver.resolveRecipients = orig
    await db.outboxEvent.update({ where: { id: absEv.id }, data: { availableAt: past } })
    assert.deepEqual(await notifications.processPendingOutbox(10), { processed: 1, failed: 0 })
    assert.deepEqual(await notifications.dispatchEvent(absEv.id), { processed: false, createdCount: 0 })
    assert.deepEqual(
      sortedRecipients(await db.notice.findMany({ where: { eventId: absEv.id } })),
      [
        `${adminUser.accountId}:ADMIN`,
        `${guardian.accountId}:GUARDIAN`,
        `${studentA.accountId}:STUDENT`,
      ].sort(),
    )

    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    assert.equal((await (await jsonReq('GET', '/me/notices', guardian)).json()).items.length, 0)
    assert.equal((await jsonReq('PUT', `/me/notices/${absEv.id}/read`, guardian)).status, 404)
  })
})
