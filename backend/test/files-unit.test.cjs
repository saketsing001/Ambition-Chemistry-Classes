const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, readdir, rm, stat } = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')
const { FilesConfig, LocalPrivateStorage } = require('../dist/modules/files/storage')
const { FilesService } = require('../dist/modules/files/files.service')
const { isValidStorageKey } = require('../dist/modules/files/validation')

const PDF_BYTES = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('fictional chemistry notes')])
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpeg-payload-sample')])
const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('png-payload-sample'),
])
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 sample-data'),
])

function createMockDb() {
  const state = {
    students: new Map(),
    enrollments: [],
    teachingAssignments: [],
    assets: new Map(),
    materials: [],
    assignments: [],
    submissions: [],
    attendances: [],
    requestKeys: new Map(),
    failNextAssetCreate: false,
  }
  const matchesDate = (value, filter) => {
    if (!filter) return true
    if (filter.not === null && value === null) return false
    if (filter.lte && (!(value instanceof Date) || value > filter.lte)) return false
    if (filter.gt && (!(value instanceof Date) || value <= filter.gt)) return false
    return true
  }
  const rkKey = ({ accountId, role, operation, key }) => `${accountId}|${role}|${operation}|${key}`
  const api = {
    state,
    $executeRaw: async () => 0,
    $transaction: async fn => fn(api),
    student: {
      findUnique: async ({ where }) => state.students.get(where.accountId) ?? null,
    },
    enrollment: {
      findFirst: async ({ where }) =>
        state.enrollments.find(e =>
          e.studentId === where.studentId &&
          matchesDate(e.startsAt, where.startsAt) &&
          (e.endsAt === null || e.endsAt > where.OR[1].endsAt.gt)
        ) ?? null,
      findMany: async ({ where }) =>
        state.enrollments.filter(e =>
          e.studentId === where.studentId &&
          matchesDate(e.startsAt, where.startsAt) &&
          (e.endsAt === null || e.endsAt > where.OR[1].endsAt.gt)
        ),
    },
    teachingAssignment: {
      findMany: async ({ where }) =>
        state.teachingAssignments.filter(t =>
          t.teacherId === where.teacherId &&
          (where.revokedAt === null ? t.revokedAt === null : true) &&
          matchesDate(t.grantedAt, where.grantedAt)
        ),
    },
    asset: {
      create: async ({ data }) => {
        if (state.failNextAssetCreate) {
          state.failNextAssetCreate = false
          throw new Error('simulated db write failure')
        }
        const row = { ...data, createdAt: new Date(), purgedAt: data.purgedAt ?? null }
        state.assets.set(row.id, row)
        return row
      },
      findUnique: async ({ where }) => state.assets.get(where.id) ?? null,
    },
    material: {
      findFirst: async ({ where }) =>
        state.materials.find(m =>
          m.assetId === where.assetId &&
          (!where.batchId || where.batchId.in.includes(m.batchId)) &&
          matchesDate(m.publishedAt, where.publishedAt)
        ) ?? null,
    },
    assignment: {
      findFirst: async ({ where }) =>
        state.assignments.find(a =>
          a.assetId === where.assetId &&
          (!where.batchId || where.batchId.in.includes(a.batchId)) &&
          matchesDate(a.publishedAt, where.publishedAt) &&
          (where.cancelledAt === null ? a.cancelledAt === null : true)
        ) ?? null,
    },
    submission: {
      findFirst: async ({ where }) =>
        state.submissions.find(s =>
          s.assetId === where.assetId &&
          (!where.batchId || where.batchId.in.includes(s.batchId))
        ) ?? null,
    },
    attendance: {
      findFirst: async ({ where }) =>
        state.attendances.find(a =>
          a.evidenceId === where.evidenceId &&
          (!where.batchId || where.batchId.in.includes(a.batchId))
        ) ?? null,
    },
    requestKey: {
      findUnique: async ({ where }) => state.requestKeys.get(rkKey(where.accountId_role_operation_key)) ?? null,
      create: async ({ data }) => {
        state.requestKeys.set(rkKey(data), { ...data })
        return data
      },
      delete: async ({ where }) => {
        state.requestKeys.delete(rkKey(where.accountId_role_operation_key))
      },
    },
  }
  return api
}

async function listFilesRecursive(dir) {
  const results = []
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...await listFilesRecursive(full))
    } else {
      results.push(full)
    }
  }
  return results
}

test('storage config enforces safe defaults and rejects unsafe local paths', async () => {
  const prev = { ...process.env }
  try {
    delete process.env.FILE_STORAGE_PROVIDER
    delete process.env.LOCAL_STORAGE_DIR
    assert.equal(new FilesConfig().mode, 'disabled')

    process.env.FILE_STORAGE_PROVIDER = 'local'
    process.env.NODE_ENV = 'production'
    process.env.LOCAL_STORAGE_DIR = path.join(os.tmpdir(), 'ambition-prod-denied')
    assert.throws(() => new FilesConfig().storage(), /development and test/)

    process.env.NODE_ENV = 'test'
    process.env.LOCAL_STORAGE_DIR = 'relative/path'
    assert.throws(() => new FilesConfig().storage(), /absolute path/)

    process.env.LOCAL_STORAGE_DIR = path.join(os.tmpdir(), 'app', 'public', 'uploads')
    assert.throws(() => new FilesConfig().storage(), /public or build directory/)

    process.env.LOCAL_STORAGE_DIR = path.join(os.tmpdir(), 'app', 'dist', 'uploads')
    assert.throws(() => new FilesConfig().storage(), /public or build directory/)

    process.env.FILE_STORAGE_PROVIDER = 'unknown-vendor'
    assert.throws(() => new FilesConfig().storage(), /Invalid FILE_STORAGE_PROVIDER/)
  } finally {
    for (const key of Object.keys(process.env)) delete process.env[key]
    Object.assign(process.env, prev)
  }
})

test('storage key validator rejects path traversal and raw filenames', async () => {
  assert.equal(isValidStorageKey(`material/2026/12/${randomUUID()}.pdf`), true)
  assert.equal(isValidStorageKey('../secret.pdf'), false)
  assert.equal(isValidStorageKey(`material/2026/12/../${randomUUID()}.pdf`), false)
  assert.equal(isValidStorageKey('material/2026/12/student-homework.pdf'), false)
  assert.equal(isValidStorageKey(`material\\2026\\12\\${randomUUID()}.pdf`), false)
  assert.equal(isValidStorageKey(`material/2026/12/${randomUUID()}.exe`), false)
  assert.equal(isValidStorageKey(`material/2026/12/${randomUUID()}.pdf\0.png`), false)

  const dir = await mkdtemp(path.join(os.tmpdir(), 'ambition-storage-key-'))
  try {
    const storage = new LocalPrivateStorage(dir)
    await storage.onModuleInit()
    await assert.rejects(() => storage.openRead('../etc/passwd'), err => err.getStatus() === 400)
    await assert.rejects(() => storage.createWriteSession('material/2026/12/raw.pdf'), err => err.getStatus() === 400)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('private files HTTP behavior with disabled storage returns 503', async t => {
  const prev = { ...process.env }
  process.env.NODE_ENV = 'test'
  process.env.FILE_STORAGE_PROVIDER = 'disabled'
  let app
  t.after(async () => {
    await app?.close()
    for (const key of Object.keys(process.env)) delete process.env[key]
    Object.assign(process.env, prev)
  })
  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl() + '/v1'
  const identity = app.get(IdentityService)
  const adminToken = 'a'.repeat(43)
  identity.authenticate = async token => {
    if (token === adminToken) {
      return {
        accountId: randomUUID(), role: 'ADMIN', expiresAt: new Date(Date.now() + 60000),
        sessionId: randomUUID(), grantId: randomUUID(),
      }
    }
    throw new Error('unexpected')
  }
  const res = await fetch(base + '/assets?purpose=MATERIAL', {
    method: 'POST',
    headers: { cookie: `__Host-ambition=${adminToken}`, 'content-type': 'application/pdf' },
    body: PDF_BYTES,
  })
  assert.equal(res.status, 503)
  assert.equal((await res.json()).error.code, 'FILE_STORAGE_UNAVAILABLE')
})

test('private files upload, validation, interruption cleanup, RBAC and cross-batch isolation', async t => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'ambition-files-test-'))
  const prev = { ...process.env }
  Object.assign(process.env, {
    NODE_ENV: 'test',
    FILE_STORAGE_PROVIDER: 'local',
    LOCAL_STORAGE_DIR: storageDir,
    FILE_MAX_ATTENDANCE_BYTES: '2048',
    FILE_MAX_COURSEWORK_BYTES: '4096',
    ATTENDANCE_RETENTION_DAYS: '30',
  })

  const mockDb = createMockDb()
  const now = new Date()
  const past = new Date(now.getTime() - 60_000)

  const batchA = randomUUID()
  const batchB = randomUUID()

  const actors = {
    admin: {
      token: 'A'.repeat(43), isStaff: true,
      principal: { accountId: randomUUID(), role: 'ADMIN', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    teacherA: {
      token: 'B'.repeat(43), isStaff: true,
      principal: { accountId: randomUUID(), role: 'TEACHER', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    teacherB: {
      token: 'C'.repeat(43), isStaff: true,
      principal: { accountId: randomUUID(), role: 'TEACHER', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    teacherRevoked: {
      token: 'D'.repeat(43), isStaff: true,
      principal: { accountId: randomUUID(), role: 'TEACHER', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    studentA1: {
      token: 'E'.repeat(43), isStaff: false,
      principal: { accountId: randomUUID(), role: 'STUDENT', registrationStatus: 'REGISTERED', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    studentA2: {
      token: 'F'.repeat(43), isStaff: false,
      principal: { accountId: randomUUID(), role: 'STUDENT', registrationStatus: 'REGISTERED', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    studentB: {
      token: 'G'.repeat(43), isStaff: false,
      principal: { accountId: randomUUID(), role: 'STUDENT', registrationStatus: 'REGISTERED', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    pendingStudent: {
      token: 'H'.repeat(43), isStaff: false,
      principal: { accountId: randomUUID(), role: 'STUDENT', registrationStatus: 'PENDING', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
    guardian: {
      token: 'I'.repeat(43), isStaff: false,
      principal: { accountId: randomUUID(), role: 'GUARDIAN', expiresAt: new Date(now.getTime() + 600000), sessionId: randomUUID(), grantId: randomUUID() },
    },
  }

  const studentIds = {
    studentA1: randomUUID(),
    studentA2: randomUUID(),
    studentB: randomUUID(),
  }
  mockDb.state.students.set(actors.studentA1.principal.accountId, { id: studentIds.studentA1 })
  mockDb.state.students.set(actors.studentA2.principal.accountId, { id: studentIds.studentA2 })
  mockDb.state.students.set(actors.studentB.principal.accountId, { id: studentIds.studentB })

  mockDb.state.enrollments.push(
    { id: randomUUID(), studentId: studentIds.studentA1, batchId: batchA, startsAt: past, endsAt: null },
    { id: randomUUID(), studentId: studentIds.studentA2, batchId: batchA, startsAt: past, endsAt: null },
    { id: randomUUID(), studentId: studentIds.studentB, batchId: batchB, startsAt: past, endsAt: null },
  )
  mockDb.state.teachingAssignments.push(
    { id: randomUUID(), teacherId: actors.teacherA.principal.accountId, batchId: batchA, grantedAt: past, revokedAt: null },
    { id: randomUUID(), teacherId: actors.teacherB.principal.accountId, batchId: batchB, grantedAt: past, revokedAt: null },
    { id: randomUUID(), teacherId: actors.teacherRevoked.principal.accountId, batchId: batchA, grantedAt: past, revokedAt: now },
  )

  let app
  t.after(async () => {
    await app?.close()
    await rm(storageDir, { recursive: true, force: true })
    for (const key of Object.keys(process.env)) delete process.env[key]
    Object.assign(process.env, prev)
  })

  app = await createApp()
  const db = app.get(PrismaService)
  Object.assign(db, mockDb)

  const tokenMap = new Map(Object.values(actors).map(a => [a.token, a.principal]))
  const identity = app.get(IdentityService)
  identity.authenticate = async token => {
    const found = tokenMap.get(token)
    if (!found) {
      const { HttpException } = require('@nestjs/common')
      throw new HttpException({ error: { code: 'INVALID_SESSION', message: 'Please sign in again.' } }, 401)
    }
    return found
  }

  await app.listen(0, '127.0.0.1')
  const baseUrl = await app.getUrl() + '/v1'
  const filesService = app.get(FilesService)

  const authHeader = actor =>
    actor.isStaff ? { cookie: `__Host-ambition=${actor.token}` } : { authorization: `Bearer ${actor.token}` }

  const upload = (actor, purpose, mediaType, body, extraHeaders = {}) =>
    fetch(`${baseUrl}/assets?purpose=${purpose}`, {
      method: 'POST',
      headers: { ...authHeader(actor), 'content-type': mediaType, ...extraHeaders },
      body,
    })

  const download = (actor, id) =>
    fetch(`${baseUrl}/assets/${id}/content`, { headers: authHeader(actor) })

  let materialAssetId
  let draftMaterialId
  let assignmentAssetId
  let cancelledAssignmentAssetId
  let submissionAssetId
  let attendanceAssetId

  await t.test('rejects unauthenticated, wrong role, pending student and revoked teacher uploads', async () => {
    assert.equal((await fetch(`${baseUrl}/assets?purpose=MATERIAL`, {
      method: 'POST', headers: { 'content-type': 'application/pdf' }, body: PDF_BYTES,
    })).status, 401)
    assert.equal((await upload(actors.guardian, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)).status, 403)
    assert.equal((await upload(actors.guardian, 'SUBMISSION', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.guardian, 'MATERIAL', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.studentA1, 'MATERIAL', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.studentA1, 'ASSIGNMENT', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.teacherA, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)).status, 403)
    assert.equal((await upload(actors.teacherA, 'SUBMISSION', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.admin, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)).status, 403)
    assert.equal((await upload(actors.pendingStudent, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)).status, 403)
    assert.equal((await upload(actors.pendingStudent, 'SUBMISSION', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal((await upload(actors.teacherRevoked, 'MATERIAL', 'application/pdf', PDF_BYTES)).status, 403)
    assert.equal(mockDb.state.assets.size, 0)
  })

  await t.test('validates purpose, media type, magic bytes and file size limits', async () => {
    assert.equal((await upload(actors.teacherA, 'UNKNOWN', 'application/pdf', PDF_BYTES)).status, 400)
    assert.equal((await fetch(`${baseUrl}/assets?purpose=MATERIAL&purpose=ATTENDANCE`, {
      method: 'POST', headers: { ...authHeader(actors.teacherA), 'content-type': 'application/pdf' }, body: PDF_BYTES,
    })).status, 400)
    // Attendance rejects PDF.
    assert.equal((await upload(actors.studentA1, 'ATTENDANCE', 'application/pdf', PDF_BYTES)).status, 400)
    // Spoofed magic bytes (HTML disguised as JPEG, PNG disguised as PDF).
    assert.equal((await upload(actors.studentA1, 'ATTENDANCE', 'image/jpeg', Buffer.from('<script>alert(1)</script>'))).status, 400)
    assert.equal((await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PNG_BYTES)).status, 400)
    // Empty file.
    assert.equal((await upload(actors.teacherA, 'MATERIAL', 'application/pdf', Buffer.alloc(0))).status, 400)
    // Oversize attendance (> 2048 bytes) and oversize material (> 4096 bytes).
    const bigJpeg = Buffer.concat([JPEG_BYTES, Buffer.alloc(2100, 0x41)])
    const bigPdf = Buffer.concat([PDF_BYTES, Buffer.alloc(4200, 0x42)])
    assert.equal((await upload(actors.studentA1, 'ATTENDANCE', 'image/jpeg', bigJpeg)).status, 413)
    assert.equal((await upload(actors.teacherA, 'MATERIAL', 'application/pdf', bigPdf)).status, 413)
    // Chunked oversize upload without Content-Length header.
    const parsedUrl = new URL(`${baseUrl}/assets?purpose=ATTENDANCE`)
    const chunkedStatus = await new Promise((resolve, reject) => {
      const socket = net.connect(Number(parsedUrl.port), '127.0.0.1', () => {
        socket.write(
          `POST ${parsedUrl.pathname}${parsedUrl.search} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${parsedUrl.port}\r\n` +
          `Authorization: Bearer ${actors.studentA1.token}\r\n` +
          `Content-Type: image/jpeg\r\n` +
          `Transfer-Encoding: chunked\r\n` +
          `Connection: close\r\n\r\n`
        )
        const hex = bigJpeg.length.toString(16)
        socket.write(`${hex}\r\n`)
        socket.write(bigJpeg)
        socket.write(`\r\n0\r\n\r\n`)
      })
      let data = ''
      socket.on('data', chunk => { data += chunk.toString('utf8') })
      socket.on('end', () => resolve(Number(data.match(/HTTP\/1\.1 (\d+)/)?.[1])))
      socket.on('error', reject)
    })
    assert.equal(chunkedStatus, 413)
    assert.equal(mockDb.state.assets.size, 0)
    assert.deepEqual(await listFilesRecursive(storageDir), [])
  })

  await t.test('cleans up interrupted upload and DB write failure without orphan files', async () => {
    const parsedUrl = new URL(`${baseUrl}/assets?purpose=MATERIAL`)
    await new Promise((resolve, reject) => {
      const socket = net.connect(Number(parsedUrl.port), '127.0.0.1', () => {
        socket.write(
          `POST ${parsedUrl.pathname}${parsedUrl.search} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${parsedUrl.port}\r\n` +
          `Cookie: __Host-ambition=${actors.teacherA.token}\r\n` +
          `Content-Type: application/pdf\r\n` +
          `Content-Length: 500\r\n\r\n`
        )
        socket.write(PDF_BYTES)
        setTimeout(() => {
          socket.destroy()
          resolve()
        }, 50)
      })
      socket.on('error', reject)
    })
    // Wait briefly for server close cleanup.
    await new Promise(r => setTimeout(r, 80))
    assert.equal(mockDb.state.assets.size, 0)
    assert.deepEqual(await listFilesRecursive(storageDir), [])

    // Simulate DB failure after file commit -> must delete stored object.
    mockDb.state.failNextAssetCreate = true
    const failed = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES)
    assert.equal(failed.status, 503)
    assert.equal(mockDb.state.assets.size, 0)
    assert.deepEqual(await listFilesRecursive(storageDir), [])
  })

  await t.test('uploads valid PDF, JPEG, PNG and WebP and hides raw storage keys', async () => {
    const matRes = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES)
    assert.equal(matRes.status, 201)
    assert.equal(matRes.headers.get('cache-control'), 'no-store')
    const mat = await matRes.json()
    assert.deepEqual(Object.keys(mat).sort(), ['bytes', 'id', 'mediaType', 'purpose', 'validatedAt'])
    assert.equal(mat.storageKey, undefined)
    materialAssetId = mat.id
    mockDb.state.materials.push({ id: randomUUID(), batchId: batchA, assetId: materialAssetId, publishedAt: past })

    const draftRes = await upload(actors.teacherA, 'MATERIAL', 'image/png', PNG_BYTES)
    assert.equal(draftRes.status, 201)
    draftMaterialId = (await draftRes.json()).id
    mockDb.state.materials.push({ id: randomUUID(), batchId: batchA, assetId: draftMaterialId, publishedAt: null })

    const asgnRes = await upload(actors.admin, 'ASSIGNMENT', 'image/webp', WEBP_BYTES)
    assert.equal(asgnRes.status, 201)
    assignmentAssetId = (await asgnRes.json()).id
    mockDb.state.assignments.push({ id: randomUUID(), batchId: batchA, assetId: assignmentAssetId, publishedAt: past, cancelledAt: null })

    const cancelledRes = await upload(actors.admin, 'ASSIGNMENT', 'application/pdf', PDF_BYTES)
    assert.equal(cancelledRes.status, 201)
    cancelledAssignmentAssetId = (await cancelledRes.json()).id
    mockDb.state.assignments.push({ id: randomUUID(), batchId: batchA, assetId: cancelledAssignmentAssetId, publishedAt: past, cancelledAt: now })

    const subRes = await upload(actors.studentA1, 'SUBMISSION', 'application/pdf', PDF_BYTES)
    assert.equal(subRes.status, 201)
    submissionAssetId = (await subRes.json()).id
    mockDb.state.submissions.push({ assignmentId: randomUUID(), enrollmentId: randomUUID(), batchId: batchA, assetId: submissionAssetId })

    const attRes = await upload(actors.studentA1, 'ATTENDANCE', 'image/jpeg', JPEG_BYTES)
    assert.equal(attRes.status, 201)
    const att = await attRes.json()
    assert.deepEqual(Object.keys(att).sort(), ['bytes', 'captureId', 'captureIssuedAt', 'id', 'mediaType', 'purpose', 'validatedAt'])
    assert.ok(mockDb.state.assets.get(att.id).purgeAfter instanceof Date)
    attendanceAssetId = att.id
    mockDb.state.attendances.push({ sessionId: randomUUID(), enrollmentId: randomUUID(), batchId: batchA, evidenceId: attendanceAssetId })
  })

  await t.test('enforces idempotency replay and conflict without leaking duplicate files', async () => {
    const key = 'idem-upload-0001'
    const filesBefore = (await listFilesRecursive(storageDir)).length
    const first = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES, { 'idempotency-key': key })
    assert.equal(first.status, 201)
    const firstBody = await first.json()
    assert.equal((await listFilesRecursive(storageDir)).length, filesBefore + 1)

    const replay = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES, { 'idempotency-key': key })
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).id, firstBody.id)
    assert.equal((await listFilesRecursive(storageDir)).length, filesBefore + 1)

    const conflict = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', Buffer.concat([PDF_BYTES, Buffer.from('diff')]), { 'idempotency-key': key })
    assert.equal(conflict.status, 409)
    assert.equal((await listFilesRecursive(storageDir)).length, filesBefore + 1)

    const badKey = await upload(actors.teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES, { 'idempotency-key': 'bad' })
    assert.equal(badKey.status, 400)
  })

  await t.test('enforces download authorization, safe headers and cross-batch isolation', async () => {
    // Published material in Batch A.
    const ok = await download(actors.studentA1, materialAssetId)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('content-type'), 'application/pdf')
    assert.equal(ok.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(ok.headers.get('cache-control'), 'private, no-store')
    assert.equal(ok.headers.get('content-disposition'), `attachment; filename="asset-${materialAssetId}.pdf"`)
    assert.equal(ok.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PDF_BYTES)

    assert.equal((await download(actors.teacherA, materialAssetId)).status, 200)
    assert.equal((await download(actors.admin, materialAssetId)).status, 200)
    assert.equal((await download(actors.studentB, materialAssetId)).status, 404)
    assert.equal((await download(actors.pendingStudent, materialAssetId)).status, 404)
    assert.equal((await download(actors.teacherB, materialAssetId)).status, 404)
    assert.equal((await download(actors.teacherRevoked, materialAssetId)).status, 404)
    assert.equal((await download(actors.guardian, materialAssetId)).status, 404)

    // Unpublished draft material: author & teacher A & admin OK; students denied.
    assert.equal((await download(actors.teacherA, draftMaterialId)).status, 200)
    assert.equal((await download(actors.studentA1, draftMaterialId)).status, 404)
    assert.equal((await download(actors.teacherB, draftMaterialId)).status, 404)

    // Published assignment: student A1 & teacher A & admin OK; others denied.
    assert.equal((await download(actors.studentA1, assignmentAssetId)).status, 200)
    assert.equal((await download(actors.teacherA, assignmentAssetId)).status, 200)
    assert.equal((await download(actors.studentB, assignmentAssetId)).status, 404)
    assert.equal((await download(actors.pendingStudent, assignmentAssetId)).status, 404)
    assert.equal((await download(actors.guardian, assignmentAssetId)).status, 404)

    // Cancelled assignment: staff OK, students denied.
    assert.equal((await download(actors.studentA1, cancelledAssignmentAssetId)).status, 404)
    assert.equal((await download(actors.teacherA, cancelledAssignmentAssetId)).status, 200)

    // Student submission: owner, assigned teacher & admin OK; classmate, batch B, revoked teacher, guardian denied.
    assert.equal((await download(actors.studentA1, submissionAssetId)).status, 200)
    assert.equal((await download(actors.teacherA, submissionAssetId)).status, 200)
    assert.equal((await download(actors.admin, submissionAssetId)).status, 200)
    assert.equal((await download(actors.studentA2, submissionAssetId)).status, 404)
    assert.equal((await download(actors.studentB, submissionAssetId)).status, 404)
    assert.equal((await download(actors.teacherB, submissionAssetId)).status, 404)
    assert.equal((await download(actors.teacherRevoked, submissionAssetId)).status, 404)
    assert.equal((await download(actors.guardian, submissionAssetId)).status, 404)

    // Attendance photo: owner, assigned teacher & admin OK; guardian, classmate, batch B, revoked teacher denied.
    assert.equal((await download(actors.studentA1, attendanceAssetId)).status, 200)
    assert.equal((await download(actors.teacherA, attendanceAssetId)).status, 200)
    assert.equal((await download(actors.admin, attendanceAssetId)).status, 200)
    assert.equal((await download(actors.studentA2, attendanceAssetId)).status, 404)
    assert.equal((await download(actors.teacherB, attendanceAssetId)).status, 404)
    assert.equal((await download(actors.teacherRevoked, attendanceAssetId)).status, 404)
    assert.equal((await download(actors.guardian, attendanceAssetId)).status, 404)

    // Invalid UUID and non-existent asset.
    assert.equal((await download(actors.admin, 'not-a-uuid')).status, 400)
    assert.equal((await download(actors.admin, randomUUID())).status, 404)
  })

  await t.test('assertAssetUsable separates purposes and owners and hides purged assets', async () => {
    const ref = await filesService.assertAssetUsable(mockDb, {
      assetId: attendanceAssetId, ownerId: actors.studentA1.principal.accountId, expectedPurpose: 'ATTENDANCE',
    })
    assert.equal(ref.purpose, 'ATTENDANCE')
    assert.ok(ref.captureId)

    await assert.rejects(() => filesService.assertAssetUsable(mockDb, {
      assetId: attendanceAssetId, ownerId: actors.studentA1.principal.accountId, expectedPurpose: 'SUBMISSION',
    }), err => err.getStatus() === 400 && err.getResponse().error.code === 'WRONG_FILE_PURPOSE')

    await assert.rejects(() => filesService.assertAssetUsable(mockDb, {
      assetId: submissionAssetId, ownerId: actors.studentA1.principal.accountId, expectedPurpose: 'MATERIAL',
    }), err => err.getStatus() === 400 && err.getResponse().error.code === 'WRONG_FILE_PURPOSE')

    await assert.rejects(() => filesService.assertAssetUsable(mockDb, {
      assetId: submissionAssetId, ownerId: actors.studentA2.principal.accountId, expectedPurpose: 'SUBMISSION',
    }), err => err.getStatus() === 404)

    // Mark purged -> download and reuse must deny.
    mockDb.state.assets.get(submissionAssetId).purgedAt = new Date()
    assert.equal((await download(actors.studentA1, submissionAssetId)).status, 404)
    await assert.rejects(() => filesService.assertAssetUsable(mockDb, {
      assetId: submissionAssetId, ownerId: actors.studentA1.principal.accountId, expectedPurpose: 'SUBMISSION',
    }), err => err.getStatus() === 404)
  })

  await t.test('local storage directory uses nested private keys only', async () => {
    const stored = await listFilesRecursive(storageDir)
    assert.ok(stored.length >= 6)
    for (const filePath of stored) {
      const info = await stat(filePath)
      assert.equal(info.isFile(), true)
      assert.equal(filePath.includes('.staging'), false)
    }
  })
})
