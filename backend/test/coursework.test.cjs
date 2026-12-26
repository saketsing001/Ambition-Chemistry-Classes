const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { CourseworkCountsService } = require('../dist/modules/coursework/coursework-counts.service')

test('coursework HTTP integration on disposable local PostgreSQL', async t => {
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
    OTP_INBOX_PORT: '14004',
    AUTH_SECRET: authSecret,
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })

  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const counts = app.get(CourseworkCountsService)
  const base = await app.getUrl() + '/v1'

  const mac = value => createHmac('sha256', authSecret).update('local:' + value).digest('hex')
  const now = new Date()
  const past = new Date(now.getTime() - 3_600_000)
  const future = new Date(now.getTime() + 86_400_000)
  const farFuture = new Date(now.getTime() + 7 * 86_400_000)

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
      principal: { accountId: account.id, grantId: account.grants[0].id, role, expiresAt: future, sessionId: account.id },
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
    }
  }

  const teacherA = await makeSession('TEACHER', '71')
  const studentA = await makeSession('STUDENT', '72')
  const studentB = await makeSession('STUDENT', '73')
  const guardian = await makeSession('GUARDIAN', '74')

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
  await db.teachingAssignment.create({ data: { teacherId: teacherA.accountId, batchId: batchA.id, grantedAt: past } })

  const sA = await db.student.create({ data: { accountId: studentA.accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' } })
  const sB = await db.student.create({ data: { accountId: studentB.accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' } })
  await db.enrollment.create({ data: { studentId: sA.id, batchId: batchA.id, selectedAt: past, startsAt: past } })
  await db.enrollment.create({ data: { studentId: sB.id, batchId: batchB.id, selectedAt: past, startsAt: past } })
  await db.guardianLink.create({ data: { studentId: sA.id, guardianId: guardian.accountId, relation: 'FATHER', verifiedAt: past } })

  const subAsset = await db.asset.create({
    data: {
      ownerId: studentA.accountId, purpose: 'SUBMISSION', storageKey: `submission/2026/12/${randomBytes(8).toString('hex')}.pdf`,
      mediaType: 'application/pdf', bytes: BigInt(100), validatedAt: past,
    },
  })

  const req = (method, path, user, body, headers = {}) => fetch(`${base}${path}`, {
    method,
    headers: { ...user.headers, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  await t.test('publishes assignments once, prevents duplicate submissions, completes and reconciles #16 counts', async () => {
    const r1 = await req('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'HW 1', instructions: 'Complete set 1', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'pg-asgn-0001' })
    assert.equal(r1.status, 201)
    const a1 = await r1.json()
    assert.equal(await db.notice.count({ where: { recipientId: studentA.accountId } }), 1)

    const r2 = await req('POST', `/staff/batches/${batchA.id}/assignments`, teacherA, {
      title: 'HW 2', instructions: 'Complete set 2', dueAt: future.toISOString(),
    })
    assert.equal(r2.status, 201)

    const subs = await Promise.all([
      req('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: subAsset.id }, { 'idempotency-key': 'pg-sub-0001' }),
      req('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: subAsset.id }, { 'idempotency-key': 'pg-sub-0001' }),
    ])
    assert.deepEqual(subs.map(r => r.status).sort(), [200, 201])
    assert.equal(await db.submission.count(), 1)
    assert.equal((await req('POST', `/assignments/${a1.id}/submissions`, guardian, { assetId: subAsset.id })).status, 403)
    assert.equal((await req('POST', `/assignments/${a1.id}/submissions`, studentB, { assetId: subAsset.id })).status, 404)

    // Reusing the same submission asset on another assignment returns 409 ASSET_ALREADY_USED.
    const r2Body = await r2.json()
    assert.equal((await req('POST', `/assignments/${r2Body.id}/submissions`, studentA, { assetId: subAsset.id })).status, 409)

    // Concurrent submissions with different keys return 200/201 + 409 (never 503).
    const subAsset2 = await db.asset.create({
      data: {
        ownerId: studentA.accountId, purpose: 'SUBMISSION', storageKey: `submission/2026/12/${randomBytes(8).toString('hex')}.pdf`,
        mediaType: 'application/pdf', bytes: BigInt(100), validatedAt: past,
      },
    })
    const subAsset3 = await db.asset.create({
      data: {
        ownerId: studentA.accountId, purpose: 'SUBMISSION', storageKey: `submission/2026/12/${randomBytes(8).toString('hex')}.pdf`,
        mediaType: 'application/pdf', bytes: BigInt(100), validatedAt: past,
      },
    })
    const race = await Promise.all([
      req('POST', `/assignments/${r2Body.id}/submissions`, studentA, { assetId: subAsset2.id }, { 'idempotency-key': 'pg-race-0001' }),
      req('POST', `/assignments/${r2Body.id}/submissions`, studentA, { assetId: subAsset3.id }, { 'idempotency-key': 'pg-race-0002' }),
    ])
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409])

    assert.equal((await req('PUT', `/staff/assignments/${a1.id}/submissions/${sA.id}/completion`, teacherA)).status, 200)
    assert.deepEqual(
      await counts.forStudent(guardian.principal, sA.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA.id }),
      { eligible: 2, submitted: 2, completed: 1 },
    )
  })
})
