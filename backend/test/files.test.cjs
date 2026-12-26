const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { mkdtemp, readdir, rm } = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { FilesService } = require('../dist/modules/files/files.service')

const PDF_BYTES = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('fictional chemistry notes')])
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fictional-selfie-bytes')])

async function listFilesRecursive(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await listFilesRecursive(full))
    else out.push(full)
  }
  return out
}

test('private files HTTP integration on disposable local PostgreSQL', async t => {
  const admin = new PrismaService()
  const dbName = 'ambition_auth_test_' + randomBytes(8).toString('hex')
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'ambition-files-pg-'))
  await admin.$executeRawUnsafe('CREATE DATABASE ' + dbName)
  let app
  t.after(async () => {
    await app?.close()
    await rm(storageDir, { recursive: true, force: true })
    await admin.$executeRawUnsafe('DROP DATABASE ' + dbName)
    await admin.$disconnect()
  })

  const url = new URL(process.env.DATABASE_URL)
  url.pathname = '/' + dbName
  const authSecret = randomBytes(32).toString('hex')
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    NODE_ENV: 'test',
    OTP_PROVIDER: 'local',
    OTP_INBOX_PORT: '14002',
    AUTH_SECRET: authSecret,
    FILE_STORAGE_PROVIDER: 'local',
    LOCAL_STORAGE_DIR: storageDir,
    FILE_MAX_ATTENDANCE_BYTES: '2048',
    FILE_MAX_COURSEWORK_BYTES: '4096',
    ATTENDANCE_RETENTION_DAYS: '30',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })

  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const filesService = app.get(FilesService)
  const base = await app.getUrl() + '/v1'

  const mac = value => createHmac('sha256', authSecret).update('local:' + value).digest('hex')
  const now = new Date()
  const past = new Date(now.getTime() - 60_000)
  const future = new Date(now.getTime() + 3_600_000)

  async function makeSession(role, phoneSuffix) {
    const phone = '+120255501' + phoneSuffix
    const token = randomBytes(32).toString('base64url')
    const account = await db.account.create({
      data: { phoneLookup: mac('phone:' + phone), verifiedAt: now, grants: { create: { role } } },
      include: { grants: true },
    })
    await db.authSession.create({
      data: {
        accountId: account.id,
        grantId: account.grants[0].id,
        role,
        tokenDigest: mac('session:' + token),
        expiresAt: future,
      },
    })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId: account.id,
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
    }
  }

  function createBatch(name, level, hour) {
    return db.batch.create({
      data: {
        name, level, medium: 'ENGLISH', startsOn: new Date('2026-12-01'), timeZone: 'Asia/Kolkata',
        defaultStartTime: new Date(Date.UTC(1970, 0, 1, hour)),
        defaultEndTime: new Date(Date.UTC(1970, 0, 1, hour + 1)),
        defaultWeekdays: ['MON', 'WED', 'FRI'],
      },
    })
  }
  const batchA = await createBatch('Batch A', 'CLASS_12', 7)
  const batchB = await createBatch('Batch B', 'CLASS_11', 17)

  const adminUser = await makeSession('ADMIN', '50')
  const teacherA = await makeSession('TEACHER', '51')
  const teacherB = await makeSession('TEACHER', '52')
  const studentA1 = await makeSession('STUDENT', '53')
  const studentA2 = await makeSession('STUDENT', '54')
  const studentB = await makeSession('STUDENT', '55')
  const pendingStudent = await makeSession('STUDENT', '56')
  const guardian = await makeSession('GUARDIAN', '57')

  await db.teachingAssignment.createMany({
    data: [
      { teacherId: teacherA.accountId, batchId: batchA.id, grantedAt: past },
      { teacherId: teacherB.accountId, batchId: batchB.id, grantedAt: past },
    ],
  })

  async function enroll(accountId, batch, name, startsAt = past) {
    await db.account.update({ where: { id: accountId }, data: { name } })
    const student = await db.student.create({
      data: { accountId, fatherName: 'Fictional Parent', level: batch.level },
    })
    const enrollment = await db.enrollment.create({
      data: { studentId: student.id, batchId: batch.id, selectedAt: past, startsAt },
    })
    return { student, enrollment }
  }

  const a1 = await enroll(studentA1.accountId, batchA, 'Student A1')
  await enroll(studentA2.accountId, batchA, 'Student A2')
  await enroll(studentB.accountId, batchB, 'Student B')
  await enroll(pendingStudent.accountId, batchA, 'Pending student', null)
  await db.guardianLink.create({ data: { studentId: a1.student.id, guardianId: guardian.accountId, relation: 'OTHER', verifiedAt: past } })

  const upload = (user, purpose, mediaType, body, extra = {}) =>
    fetch(`${base}/assets?purpose=${purpose}`, {
      method: 'POST', headers: { ...user.headers, 'content-type': mediaType, ...extra }, body,
    })
  const download = (user, id) => fetch(`${base}/assets/${id}/content`, { headers: user.headers })

  await t.test('concurrent idempotent uploads persist one Asset row and one stored object', async () => {
    const key = 'pg-idem-key-0001'
    const results = await Promise.all([
      upload(teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES, { 'idempotency-key': key }),
      upload(teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES, { 'idempotency-key': key }),
    ])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 201])
    const ids = await Promise.all(results.map(async r => (await r.json()).id))
    assert.equal(ids[0], ids[1])
    assert.equal(await db.asset.count(), 1)
    assert.equal((await listFilesRecursive(storageDir)).length, 1)

    const materialAssetId = ids[0]
    await db.material.create({
      data: { batchId: batchA.id, authorId: teacherA.accountId, title: 'Notes 1', assetId: materialAssetId, publishedAt: past },
    })
    assert.equal((await download(studentA1, materialAssetId)).status, 200)
    assert.equal((await download(studentB, materialAssetId)).status, 404)
    assert.equal((await download(pendingStudent, materialAssetId)).status, 404)
    assert.equal((await download(teacherB, materialAssetId)).status, 404)
    assert.equal((await download(guardian, materialAssetId)).status, 404)
  })

  await t.test('attendance capture constraints, purpose separation and guardian denial', async () => {
    const res = await upload(studentA1, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)
    assert.equal(res.status, 201)
    const att = await res.json()
    assert.ok(att.captureId && att.captureIssuedAt)

    const session = await db.classSession.create({
      data: { batchId: batchA.id, startsAt: past, endsAt: future, closesAt: future, locationPolicyVersion: 'v1-test' },
    })
    await db.attendance.create({
      data: { sessionId: session.id, enrollmentId: a1.enrollment.id, batchId: batchA.id, result: 'PRESENT', evidenceId: att.id },
    })
    assert.equal((await download(studentA1, att.id)).status, 200)
    assert.equal((await download(teacherA, att.id)).status, 200)
    assert.equal((await download(adminUser, att.id)).status, 200)
    assert.equal((await download(teacherB, att.id)).status, 404)
    assert.equal((await download(studentA2, att.id)).status, 404)
    assert.equal((await download(guardian, att.id)).status, 404)

    await assert.rejects(() => db.$transaction(tx => filesService.assertAssetUsable(tx, {
      assetId: att.id, ownerId: studentA1.accountId, expectedPurpose: 'SUBMISSION',
    })), err => err.getStatus() === 400 && err.getResponse().error.code === 'WRONG_FILE_PURPOSE')
  })

  await t.test('interrupted upload leaves no DB row and no staged file', async () => {
    const countBefore = await db.asset.count()
    const filesBefore = (await listFilesRecursive(storageDir)).length
    const parsed = new URL(`${base}/assets?purpose=SUBMISSION`)
    await new Promise((resolve, reject) => {
      const socket = net.connect(Number(parsed.port), '127.0.0.1', () => {
        socket.write(
          `POST ${parsed.pathname}${parsed.search} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${parsed.port}\r\n` +
          `Authorization: ${studentA1.headers.authorization}\r\n` +
          `Content-Type: application/pdf\r\n` +
          `Content-Length: 500\r\n\r\n`
        )
        socket.write(PDF_BYTES)
        setTimeout(() => { socket.destroy(); resolve() }, 50)
      })
      socket.on('error', reject)
    })
    await new Promise(r => setTimeout(r, 80))
    assert.equal(await db.asset.count(), countBefore)
    assert.equal((await listFilesRecursive(storageDir)).length, filesBefore)
    assert.equal((await download(adminUser, randomUUID())).status, 404)
  })
})
