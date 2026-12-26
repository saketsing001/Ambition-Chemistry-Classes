const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { NotificationsService } = require('../dist/modules/notifications/notifications.service')
const {
  announcementPublishedEvent,
  assignmentPublishedEvent,
  attendanceAbsentEvent,
  recordOutboxEvents,
} = require('../dist/modules/notifications/notification-events')

test('notifications HTTP integration on disposable local PostgreSQL', async t => {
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
  const authSecret = randomBytes(32).toString('hex')
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    NODE_ENV: 'test',
    OTP_PROVIDER: 'local',
    OTP_INBOX_PORT: '14003',
    AUTH_SECRET: authSecret,
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })

  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const notifications = app.get(NotificationsService)
  const base = await app.getUrl() + '/v1'

  const mac = value => createHmac('sha256', authSecret).update('local:' + value).digest('hex')
  const now = new Date()
  const past = new Date(now.getTime() - 60_000)
  const future = new Date(now.getTime() + 3_600_000)

  async function makeSession(role, suffix) {
    const token = randomBytes(32).toString('base64url')
    const account = await db.account.create({
      data: { phoneLookup: mac('phone:+120255501' + suffix), verifiedAt: past, grants: { create: { role, grantedAt: past } } },
      include: { grants: true },
    })
    await db.authSession.create({
      data: { accountId: account.id, grantId: account.grants[0].id, role, tokenDigest: mac('session:' + token), expiresAt: future },
    })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId: account.id,
      grantId: account.grants[0].id,
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
    }
  }

  const adminUser = await makeSession('ADMIN', '60')
  const teacherA = await makeSession('TEACHER', '61')
  const studentA = await makeSession('STUDENT', '62')
  const studentB = await makeSession('STUDENT', '63')
  const guardian = await makeSession('GUARDIAN', '64')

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

  async function enroll(accountId, batchId, name) {
    const existing = await db.student.findUnique({ where: { accountId } })
    const student = existing ?? await db.student.create({
      data: { accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' },
    })
    const enrollment = await db.enrollment.create({
      data: { studentId: student.id, batchId, selectedAt: past, startsAt: past },
    })
    return { student, enrollment }
  }

  const sA1 = await enroll(studentA.accountId, batchA.id, 'Student A')
  await enroll(studentA.accountId, batchB.id, 'Student A')
  await enroll(studentB.accountId, batchB.id, 'Student B')
  const link = await db.guardianLink.create({
    data: { studentId: sA1.student.id, guardianId: guardian.accountId, relation: 'FATHER', verifiedAt: past },
  })

  const session = await db.classSession.create({
    data: {
      batchId: batchA.id, startsAt: past, endsAt: future, closesAt: future, locationPolicyVersion: 'v1-test',
    },
  })
  await db.attendance.create({
    data: { sessionId: session.id, enrollmentId: sA1.enrollment.id, batchId: batchA.id, result: 'ABSENT' },
  })

  await t.test('concurrent dispatch deduplicates absence notices and revocation hides immediately', async () => {
    const absEvent = attendanceAbsentEvent(session.id, sA1.enrollment.id, past)
    await db.$transaction(tx => recordOutboxEvents(tx, [absEvent]))
    const ev = await db.outboxEvent.findUnique({ where: { eventKey: absEvent.eventKey } })
    await Promise.all([notifications.dispatchEvent(ev.id), notifications.dispatchEvent(ev.id)])
    assert.equal(await db.notice.count({ where: { eventId: ev.id } }), 3)

    const gBefore = await (await fetch(`${base}/me/notices`, { headers: guardian.headers })).json()
    assert.equal(gBefore.items.length, 1)

    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    const gAfter = await (await fetch(`${base}/me/notices`, { headers: guardian.headers })).json()
    assert.equal(gAfter.items.length, 0)
    assert.equal((await fetch(`${base}/me/notices/${ev.id}/read`, { method: 'PUT', headers: guardian.headers })).status, 404)
  })

  await t.test('overlapping announcement targets and assignment published deduplicate properly', async () => {
    const ann = await db.announcement.create({
      data: {
        authorId: adminUser.accountId,
        title: 'Notice Title',
        body: 'Notice Body',
        studentTargets: { create: [{ studentId: sA1.student.id }] },
        batchTargets: { create: [{ batchId: batchA.id }, { batchId: batchB.id }] },
      },
    })
    await db.$transaction(tx => recordOutboxEvents(tx, [announcementPublishedEvent(ann.id, now)]))
    const ev = await db.outboxEvent.findUnique({ where: { eventKey: `announcement_published:${ann.id}` } })
    const res = await notifications.dispatchEvent(ev.id)
    assert.deepEqual(res, { processed: true, createdCount: 2 })

    const asgn = await db.assignment.create({
      data: {
        batchId: batchA.id, authorId: teacherA.accountId, title: 'Homework 1',
        instructions: 'Solve all', publishedAt: past, dueAt: future,
      },
    })
    await db.$transaction(tx => recordOutboxEvents(tx, [assignmentPublishedEvent(asgn.id, now)]))
    const aEv = await db.outboxEvent.findUnique({ where: { eventKey: `assignment_published:${asgn.id}` } })
    assert.deepEqual(await notifications.dispatchEvent(aEv.id), { processed: true, createdCount: 1 })

    const read1 = await (await fetch(`${base}/me/notices/${aEv.id}/read`, { method: 'PUT', headers: studentA.headers })).json()
    const read2 = await (await fetch(`${base}/me/notices/${aEv.id}/read`, { method: 'PUT', headers: studentA.headers })).json()
    assert.equal(read1.readAt, read2.readAt)
    assert.equal((await fetch(`${base}/me/notices/${aEv.id}/read`, { method: 'PUT', headers: studentB.headers })).status, 404)
    assert.equal((await fetch(`${base}/me/notices/${randomUUID()}/read`, { method: 'PUT', headers: studentA.headers })).status, 404)
  })
})
