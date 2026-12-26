const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, readdir, rm } = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')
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

function createCrossModuleMockDb() {
  const state = {
    accounts: new Map(),
    roleGrants: [],
    batches: new Map(),
    teachingAssignments: [],
    students: [],
    enrollments: [],
    guardianLinks: [],
    assets: new Map(),
    materials: [],
    assignments: [],
    submissions: [],
    classSessions: [],
    attendances: [],
    announcements: [],
    outboxEvents: new Map(),
    notices: new Map(),
    requestKeys: new Map(),
    auditEntries: [],
  }

  const activeRange = (row, at) => row.startsAt && row.startsAt <= at && (row.endsAt === null || row.endsAt > at)
  const rkKey = ({ accountId, role, operation, key }) => `${accountId}|${role}|${operation}|${key}`
  const noticeKey = (e, r, role) => `${e}|${r}|${role}`

  const db = {
    state,
    $executeRaw: async () => 0,
    $queryRaw: async (...args) => {
      const sql = Array.isArray(args[0]) ? args[0].join('?') : String(args[0] ?? '')
      if (sql.includes('"ClassSession"')) {
        const id = args[1]
        const found = state.classSessions.find(s => s.id === id)
        return found ? [found] : []
      }
      return []
    },
    $transaction: async fn => fn(db),
    batch: {
      findUnique: async ({ where }) => state.batches.get(where.id) ?? null,
      count: async ({ where }) =>
        where.id.in.filter(id => {
          const b = state.batches.get(id)
          return b && (where.archivedAt === null ? b.archivedAt === null : true)
        }).length,
    },
    roleGrant: {
      findMany: async ({ where }) => state.roleGrants.filter(g => {
        const acc = state.accounts.get(g.accountId)
        if (!acc || acc.disabledAt !== null || !acc.verifiedAt) return false
        if (where.accountId?.in && !where.accountId.in.includes(g.accountId)) return false
        if (where.role && g.role !== where.role) return false
        if (where.revokedAt === null && g.revokedAt !== null) return false
        if (where.grantedAt?.lte && g.grantedAt > where.grantedAt.lte) return false
        return true
      }),
    },
    teachingAssignment: {
      findFirst: async ({ where }) => state.teachingAssignments.find(t =>
        t.teacherId === where.teacherId && t.batchId === where.batchId &&
        t.revokedAt === null && t.grantedAt <= where.grantedAt.lte
      ) ?? null,
      findMany: async ({ where }) => state.teachingAssignments.filter(t =>
        t.teacherId === where.teacherId && t.revokedAt === null && t.grantedAt <= where.grantedAt.lte
      ),
    },
    student: {
      findUnique: async ({ where }) => where.accountId
        ? state.students.find(s => s.accountId === where.accountId) ?? null
        : state.students.find(s => s.id === where.id) ?? null,
      findMany: async ({ where }) => state.students.filter(s => where.id.in.includes(s.id)),
      count: async ({ where }) => state.students.filter(s => where.id.in.includes(s.id)).length,
    },
    guardianLink: {
      findFirst: async ({ where }) => state.guardianLinks.find(l =>
        l.studentId === where.studentId && l.guardianId === where.guardianId &&
        l.revokedAt === null && l.verifiedAt <= where.verifiedAt.lte
      ) ?? null,
      findMany: async ({ where }) => state.guardianLinks.filter(l =>
        l.studentId === where.studentId && l.revokedAt === null && l.verifiedAt <= where.verifiedAt.lte
      ),
    },
    enrollment: {
      findFirst: async ({ where }) => state.enrollments.find(e =>
        e.studentId === where.studentId &&
        (!where.batchId || e.batchId === where.batchId) &&
        activeRange(e, where.startsAt.lte)
      ) ?? null,
      findMany: async ({ where }) => state.enrollments
        .filter(e => {
          if (where.studentId && e.studentId !== where.studentId) return false
          if (where.batchId?.in && !where.batchId.in.includes(e.batchId)) return false
          if (typeof where.batchId === 'string' && e.batchId !== where.batchId) return false
          if (where.startsAt?.lte && !activeRange(e, where.startsAt.lte)) return false
          if (where.startsAt?.not === null && e.startsAt === null) return false
          if (where.marks?.none?.sessionId) {
            const marked = state.attendances.some(a => a.sessionId === where.marks.none.sessionId && a.enrollmentId === e.id)
            if (marked) return false
          }
          return true
        })
        .map(e => ({ ...e, batch: state.batches.get(e.batchId), student: state.students.find(s => s.id === e.studentId) })),
    },
    classSession: {
      findUnique: async ({ where }) => state.classSessions.find(s => s.id === where.id) ?? null,
      update: async ({ where, data }) => {
        const s = state.classSessions.find(x => x.id === where.id)
        Object.assign(s, data)
        return s
      },
    },
    attendance: {
      createMany: async ({ data }) => {
        for (const item of data) state.attendances.push({ ...item })
        return { count: data.length }
      },
      findUnique: async ({ where }) => {
        const found = state.attendances.find(a =>
          a.sessionId === where.sessionId_enrollmentId.sessionId &&
          a.enrollmentId === where.sessionId_enrollmentId.enrollmentId
        )
        if (!found) return null
        const enrollment = state.enrollments.find(e => e.id === found.enrollmentId)
        return { ...found, enrollment: { ...enrollment, student: state.students.find(s => s.id === enrollment.studentId) } }
      },
      findFirst: async ({ where }) => state.attendances.find(a =>
        a.evidenceId === where.evidenceId && (!where.batchId || where.batchId.in.includes(a.batchId))
      ) ?? null,
      groupBy: async ({ where }) => {
        const matching = state.attendances.filter(a => a.sessionId === where.sessionId)
        const counts = new Map()
        for (const row of matching) counts.set(row.result, (counts.get(row.result) ?? 0) + 1)
        return [...counts.entries()].map(([result, _count]) => ({ result, _count }))
      },
    },
    asset: {
      create: async ({ data }) => {
        const row = { ...data, createdAt: new Date(), purgedAt: data.purgedAt ?? null }
        state.assets.set(row.id, row)
        return row
      },
      findUnique: async ({ where }) => state.assets.get(where.id) ?? null,
    },
    material: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), ...data }
        state.materials.push(row)
        return row
      },
      findUnique: async ({ where }) => state.materials.find(m => m.id === where.id) ?? null,
      findFirst: async ({ where }) => state.materials.find(m =>
        m.assetId === where.assetId &&
        (!where.batchId || where.batchId.in.includes(m.batchId)) &&
        (!where.publishedAt || (m.publishedAt && m.publishedAt <= where.publishedAt.lte))
      ) ?? null,
      findMany: async ({ where, take }) => state.materials
        .filter(m => m.batchId === where.batchId && m.publishedAt && m.publishedAt <= where.publishedAt.lte)
        .slice(0, take),
    },
    assignment: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), cancelledAt: null, ...data }
        state.assignments.push(row)
        return row
      },
      findUnique: async ({ where }) => state.assignments.find(a => a.id === where.id) ?? null,
      findFirst: async ({ where }) => state.assignments.find(a =>
        a.assetId === where.assetId &&
        (!where.batchId || where.batchId.in.includes(a.batchId)) &&
        (!where.publishedAt || (a.publishedAt && a.publishedAt <= where.publishedAt.lte)) &&
        (where.cancelledAt === null ? a.cancelledAt === null : true)
      ) ?? null,
      findMany: async ({ where, take }) => state.assignments
        .filter(a => {
          if (where.batchId?.in && !where.batchId.in.includes(a.batchId)) return false
          if (typeof where.batchId === 'string' && a.batchId !== where.batchId) return false
          if (where.publishedAt && (!a.publishedAt || a.publishedAt > where.publishedAt.lte)) return false
          if (where.cancelledAt === null && a.cancelledAt !== null) return false
          if (where.AND) {
            for (const c of where.AND) {
              if (c.dueAt?.gte && a.dueAt < c.dueAt.gte) return false
              if (c.dueAt?.lt && a.dueAt >= c.dueAt.lt) return false
              if (c.dueAt?.lte && a.dueAt > c.dueAt.lte) return false
            }
          }
          return true
        })
        .slice(0, take ?? state.assignments.length),
    },
    submission: {
      create: async ({ data }) => {
        const row = { completedAt: null, reviewerId: null, ...data }
        state.submissions.push(row)
        return row
      },
      findUnique: async ({ where }) => {
        const { assignmentId, enrollmentId } = where.assignmentId_enrollmentId
        return state.submissions.find(s => s.assignmentId === assignmentId && s.enrollmentId === enrollmentId) ?? null
      },
      findFirst: async ({ where }) => {
        const found = state.submissions.find(s => {
          if (where.assetId && s.assetId !== where.assetId) return false
          if (where.batchId?.in && !where.batchId.in.includes(s.batchId)) return false
          if (where.assignmentId && s.assignmentId !== where.assignmentId) return false
          if (where.enrollment?.studentId) {
            const e = state.enrollments.find(en => en.id === s.enrollmentId)
            if (!e || e.studentId !== where.enrollment.studentId) return false
          }
          return true
        })
        if (!found) return null
        return { ...found, enrollment: state.enrollments.find(en => en.id === found.enrollmentId) }
      },
      findMany: async ({ where }) => state.submissions.filter(s => {
        if (where.assignmentId?.in && !where.assignmentId.in.includes(s.assignmentId)) return false
        if (where.enrollmentId?.in && !where.enrollmentId.in.includes(s.enrollmentId)) return false
        if (where.submittedAt?.lte && s.submittedAt > where.submittedAt.lte) return false
        return true
      }),
      updateMany: async ({ where, data }) => {
        const row = state.submissions.find(s =>
          s.assignmentId === where.assignmentId && s.enrollmentId === where.enrollmentId &&
          (where.completedAt === null ? s.completedAt === null : true)
        )
        if (!row) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
    },
    announcement: {
      create: async ({ data }) => {
        const row = {
          id: randomUUID(),
          authorId: data.authorId,
          title: data.title,
          body: data.body,
          createdAt: data.createdAt,
          studentTargets: data.studentTargets?.createMany?.data ?? [],
          batchTargets: data.batchTargets?.createMany?.data ?? [],
        }
        state.announcements.push(row)
        return row
      },
      findUnique: async ({ where }) => {
        const row = state.announcements.find(a => a.id === where.id)
        if (!row) return null
        return {
          ...row,
          _count: { studentTargets: row.studentTargets.length, batchTargets: row.batchTargets.length },
        }
      },
    },
    outboxEvent: {
      create: async ({ data }) => {
        const id = randomUUID()
        const row = { id, ...data, availableAt: data.availableAt ?? data.occurredAt, processedAt: null, attempts: 0 }
        state.outboxEvents.set(id, row)
        return row
      },
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          if ([...state.outboxEvents.values()].some(e => e.eventKey === item.eventKey)) {
            if (skipDuplicates) continue
            throw new Error('duplicate eventKey')
          }
          const id = randomUUID()
          state.outboxEvents.set(id, { id, ...item, availableAt: item.availableAt ?? item.occurredAt, processedAt: null, attempts: 0 })
          count++
        }
        return { count }
      },
      findUnique: async ({ where }) => where.id
        ? state.outboxEvents.get(where.id) ?? null
        : [...state.outboxEvents.values()].find(e => e.eventKey === where.eventKey) ?? null,
      findMany: async ({ where, take }) => [...state.outboxEvents.values()]
        .filter(e =>
          e.processedAt === null &&
          e.attempts < (where.attempts?.lt ?? 99) &&
          e.availableAt <= where.availableAt.lte &&
          (!where.occurredAt?.lte || e.occurredAt <= where.occurredAt.lte)
        )
        .slice(0, take),
      update: async ({ where, data }) => {
        const ev = state.outboxEvents.get(where.id)
        if (data.processedAt) ev.processedAt = data.processedAt
        if (data.attempts?.increment) ev.attempts += data.attempts.increment
        return ev
      },
      updateMany: async ({ where, data }) => {
        const ev = state.outboxEvents.get(where.id)
        if (!ev || ev.processedAt !== null || (where.attempts !== undefined && ev.attempts !== where.attempts)) {
          return { count: 0 }
        }
        if (data.attempts?.increment) ev.attempts += data.attempts.increment
        if (data.availableAt) ev.availableAt = data.availableAt
        return { count: 1 }
      },
    },
    notice: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          const k = noticeKey(item.eventId, item.recipientId, item.role)
          if (state.notices.has(k)) {
            if (skipDuplicates) continue
            throw new Error('duplicate notice')
          }
          state.notices.set(k, { ...item, readAt: null })
          count++
        }
        return { count }
      },
      findUnique: async ({ where }) => {
        const { eventId, recipientId, role } = where.eventId_recipientId_role
        const row = state.notices.get(noticeKey(eventId, recipientId, role))
        return row ? { ...row, event: state.outboxEvents.get(row.eventId) } : null
      },
      findMany: async ({ where, take }) => [...state.notices.values()]
        .filter(r => r.recipientId === where.recipientId && r.role === where.role && r.grantId === where.grantId)
        .sort((a, b) => b.createdAt - a.createdAt || b.eventId.localeCompare(a.eventId))
        .slice(0, take)
        .map(r => ({ ...r, event: state.outboxEvents.get(r.eventId) })),
      updateMany: async ({ where, data }) => {
        const r = state.notices.get(noticeKey(where.eventId, where.recipientId, where.role))
        if (!r || r.grantId !== where.grantId || r.readAt !== null) return { count: 0 }
        r.readAt = data.readAt
        return { count: 1 }
      },
    },
    requestKey: {
      findUnique: async ({ where }) => state.requestKeys.get(rkKey(where.accountId_role_operation_key)) ?? null,
      create: async ({ data }) => { state.requestKeys.set(rkKey(data), { ...data }); return data },
      delete: async ({ where }) => { state.requestKeys.delete(rkKey(where.accountId_role_operation_key)) },
    },
    auditEntry: {
      create: async ({ data }) => { state.auditEntries.push(data); return data },
    },
  }
  return db
}

test('Issue #18 Day 4 end-to-end coursework, private files and notification verification (mocked DB, real storage)', async t => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'ambition-i18-'))
  const prev = { ...process.env }
  Object.assign(process.env, {
    NODE_ENV: 'test',
    FILE_STORAGE_PROVIDER: 'local',
    LOCAL_STORAGE_DIR: storageDir,
    FILE_MAX_COURSEWORK_BYTES: '4096',
    ATTENDANCE_POLICIES_JSON: JSON.stringify({
      'v1-test': { latitude: 0, longitude: 0, openOffsetMinutes: -15, closeOffsetMinutes: 15 },
    }),
  })

  const mockDb = createCrossModuleMockDb()
  const now = new Date()
  const past = new Date(now.getTime() - 3_600_000)
  const future = new Date(now.getTime() + 86_400_000)
  const farFuture = new Date(now.getTime() + 7 * 86_400_000)

  const batchA = randomUUID()
  const batchB = randomUUID()
  mockDb.state.batches.set(batchA, { id: batchA, name: 'Batch A', timeZone: 'Asia/Kolkata', archivedAt: null })
  mockDb.state.batches.set(batchB, { id: batchB, name: 'Batch B', timeZone: 'Asia/Kolkata', archivedAt: null })

  const makeActor = (role, name, opts = {}) => {
    const accountId = randomUUID()
    const grantId = randomUUID()
    const token = randomUUID().replace(/-/g, '').padEnd(43, 'z')
    mockDb.state.accounts.set(accountId, { id: accountId, name, disabledAt: opts.disabled ? now : null, verifiedAt: past })
    mockDb.state.roleGrants.push({ id: grantId, accountId, role, grantedAt: past, revokedAt: null })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId, grantId, role, token,
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
      principal: { accountId, grantId, role, expiresAt: future, sessionId: randomUUID() },
    }
  }

  const admin = makeActor('ADMIN', 'Admin')
  const disabledAdmin = makeActor('ADMIN', 'Disabled Admin', { disabled: true })
  const teacherA = makeActor('TEACHER', 'Teacher A')
  const teacherB = makeActor('TEACHER', 'Teacher B')
  const studentA = makeActor('STUDENT', 'Student A')
  const studentB = makeActor('STUDENT', 'Student B')
  const pendingStudent = makeActor('STUDENT', 'Pending Student')
  const guardian = makeActor('GUARDIAN', 'Guardian A')
  const revokedGuardian = makeActor('GUARDIAN', 'Revoked Guardian')

  const sARec = { id: randomUUID(), accountId: studentA.accountId }
  const sBRec = { id: randomUUID(), accountId: studentB.accountId }
  const sPRec = { id: randomUUID(), accountId: pendingStudent.accountId }
  mockDb.state.students.push(sARec, sBRec, sPRec)

  // studentA enrolled in BOTH batchA & batchB to verify announcement target deduplication.
  mockDb.state.enrollments.push(
    { id: randomUUID(), studentId: sARec.id, batchId: batchA, startsAt: past, endsAt: null },
    { id: randomUUID(), studentId: sARec.id, batchId: batchB, startsAt: past, endsAt: null },
    { id: randomUUID(), studentId: sBRec.id, batchId: batchB, startsAt: past, endsAt: null },
  )
  mockDb.state.teachingAssignments.push(
    { id: randomUUID(), teacherId: teacherA.accountId, batchId: batchA, grantedAt: past, revokedAt: null },
    { id: randomUUID(), teacherId: teacherB.accountId, batchId: batchB, grantedAt: past, revokedAt: null },
  )
  const activeLink = { id: randomUUID(), studentId: sARec.id, guardianId: guardian.accountId, relation: 'FATHER', verifiedAt: past, revokedAt: null }
  mockDb.state.guardianLinks.push(
    activeLink,
    { id: randomUUID(), studentId: sARec.id, guardianId: revokedGuardian.accountId, relation: 'MOTHER', verifiedAt: past, revokedAt: now },
  )

  let app
  t.after(async () => {
    await app?.close()
    await rm(storageDir, { recursive: true, force: true })
    for (const k of Object.keys(process.env)) delete process.env[k]
    Object.assign(process.env, prev)
  })
  app = await createApp()
  Object.assign(app.get(PrismaService), mockDb)
  const tokenMap = new Map([admin, disabledAdmin, teacherA, teacherB, studentA, studentB, pendingStudent, guardian, revokedGuardian].map(a => [a.token, a.principal]))
  app.get(IdentityService).authenticate = async token => {
    const found = tokenMap.get(token)
    if (!found) {
      const { HttpException } = require('@nestjs/common')
      throw new HttpException({ error: { code: 'INVALID_SESSION', message: 'Please sign in again.' } }, 401)
    }
    return found
  }
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl() + '/v1'
  const counts = app.get(CourseworkCountsService)
  const closure = app.get(AttendanceClosureService)
  const notifications = app.get(NotificationsService)
  const resolver = app.get(AudienceResolverService)

  const upload = (actor, purpose, mediaType, body) =>
    fetch(`${base}/assets?purpose=${purpose}`, {
      method: 'POST', headers: { ...actor.headers, 'content-type': mediaType }, body,
    })
  const download = (actor, id) => fetch(`${base}/assets/${id}/content`, { headers: actor.headers })
  const jsonReq = (method, p, actor, body, headers = {}) => fetch(`${base}${p}`, {
    method,
    headers: { ...actor.headers, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  await t.test('interrupted upload cleanup, spoofed file rejection and cross-batch download denial', async () => {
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
    assert.equal(mockDb.state.assets.size, 0)

    assert.equal((await upload(studentA, 'SUBMISSION', 'application/pdf', Buffer.from('<script>alert(1)</script>'))).status, 400)
    assert.equal(mockDb.state.assets.size, 0)

    const matAsset = await (await upload(teacherA, 'MATERIAL', 'application/pdf', PDF_BYTES)).json()
    assert.equal((await jsonReq('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Notes', assetId: matAsset.id })).status, 201)

    const ok = await download(studentA, matAsset.id)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(ok.headers.get('cache-control'), 'private, no-store')
    assert.equal(ok.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.equal((await download(studentB, matAsset.id)).status, 404)
    assert.equal((await download(teacherB, matAsset.id)).status, 404)
    assert.equal((await download(pendingStudent, matAsset.id)).status, 404)
    assert.equal((await download(guardian, matAsset.id)).status, 404)
  })

  await t.test('deadlines, replayed submissions, cross-batch denials and 2-eligible / 2-submitted / 1-completed reconciliation', async () => {
    // Past deadline rejected on publish.
    assert.equal((await jsonReq('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'Past HW', instructions: 'Invalid', dueAt: past.toISOString(),
    })).status, 400)

    const a1 = await (await jsonReq('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 1', instructions: 'Set 1', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-asgn-0001' })).json()
    const a2 = await (await jsonReq('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 2', instructions: 'Set 2', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-asgn-0002' })).json()
    const a3 = await (await jsonReq('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 3', instructions: 'Set 3', dueAt: future.toISOString(),
    }, { 'idempotency-key': 'i18-asgn-0003' })).json()

    const s1Asset = await (await upload(studentA, 'SUBMISSION', 'application/pdf', PDF_BYTES)).json()
    const s2Asset = await (await upload(studentA, 'SUBMISSION', 'application/pdf', PDF_BYTES)).json()
    const s3Asset = await (await upload(studentA, 'SUBMISSION', 'application/pdf', PDF_BYTES)).json()
    const sBAsset = await (await upload(studentB, 'SUBMISSION', 'application/pdf', PDF_BYTES)).json()

    // Guardian write denial and cross-batch student denial.
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, guardian, { assetId: s1Asset.id })).status, 403)
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentB, { assetId: sBAsset.id })).status, 404)

    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: s1Asset.id }, { 'idempotency-key': 'i18-sub-0001' })).status, 201)
    assert.equal((await jsonReq('POST', `/assignments/${a2.id}/submissions`, studentA, { assetId: s2Asset.id }, { 'idempotency-key': 'i18-sub-0002' })).status, 201)

    // Cross-batch student & guardian cannot download studentA's submission.
    assert.equal((await download(studentB, s1Asset.id)).status, 404)
    assert.equal((await download(guardian, s1Asset.id)).status, 404)
    assert.equal((await download(teacherB, s1Asset.id)).status, 404)
    assert.equal((await download(teacherA, s1Asset.id)).status, 200)

    // Reusing HW 1 submission asset on HW 3 is rejected (409 ASSET_ALREADY_USED).
    const reuseRes = await jsonReq('POST', `/assignments/${a3.id}/submissions`, studentA, { assetId: s1Asset.id })
    assert.equal(reuseRes.status, 409)
    assert.equal((await reuseRes.json()).error.code, 'ASSET_ALREADY_USED')

    // Late submission without prior key rejected (409), while post-deadline idempotent replay returns 200.
    const a1Row = mockDb.state.assignments.find(a => a.id === a1.id)
    const a3Row = mockDb.state.assignments.find(a => a.id === a3.id)
    const origA1Due = a1Row.dueAt
    const origA3Due = a3Row.dueAt
    a1Row.dueAt = new Date(Date.now() - 1000)
    a3Row.dueAt = new Date(Date.now() - 1000)
    assert.equal((await jsonReq('POST', `/assignments/${a1.id}/submissions`, studentA, { assetId: s1Asset.id }, { 'idempotency-key': 'i18-sub-0001' })).status, 200)
    const lateRes = await jsonReq('POST', `/assignments/${a3.id}/submissions`, studentA, { assetId: s3Asset.id })
    assert.equal(lateRes.status, 409)
    assert.equal((await lateRes.json()).error.code, 'ASSIGNMENT_DEADLINE_PASSED')
    a1Row.dueAt = origA1Due
    a3Row.dueAt = origA3Due
    // Exclude HW 3 from 2-assignment reconciliation by cancelling it.
    a3Row.cancelledAt = new Date()

    // Before review: SUBMITTED alone must NOT count as completed.
    assert.deepEqual(
      await counts.forStudent(studentA.principal, sARec.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA }),
      { eligible: 2, submitted: 2, completed: 0 },
    )

    // Mark only HW 1 completed -> 1 of 2 (50%) across all authorized viewers.
    const comp1 = await (await jsonReq('PUT', `/staff/assignments/${a1.id}/submissions/${sARec.id}/completion`, teacherA)).json()
    const comp2 = await (await jsonReq('PUT', `/staff/assignments/${a1.id}/submissions/${sARec.id}/completion`, teacherA)).json()
    assert.equal(comp1.status, 'COMPLETED')
    assert.equal(comp2.completedAt, comp1.completedAt)
    for (const viewer of [studentA, guardian, teacherA, admin]) {
      assert.deepEqual(
        await counts.forStudent(viewer.principal, sARec.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA }),
        { eligible: 2, submitted: 2, completed: 1 },
      )
    }

    // Empty denominator period returns 0/0/0.
    assert.deepEqual(
      await counts.forStudent(studentA.principal, sARec.id, {
        from: new Date(farFuture.getTime() + 1000),
        until: new Date(farFuture.getTime() + 2000),
        asOf: new Date(farFuture.getTime() + 2000),
        batchId: batchA,
      }),
      { eligible: 0, submitted: 0, completed: 0 },
    )
  })

  await t.test('replay announcements, assignments and absence events with exact recipients and transient failure retry', async () => {
    // 1. Overlapping announcement targets -> exact recipient set: studentA, studentB, pendingStudent only.
    const annRes = await jsonReq('POST', '/staff/announcements', admin, {
      title: 'Holiday Notice', body: 'Closed on Sunday',
      studentIds: [sARec.id, sPRec.id], batchIds: [batchA, batchB],
    }, { 'idempotency-key': 'i18-ann-0001' })
    assert.equal(annRes.status, 201)
    const ann = await annRes.json()
    assert.equal((await jsonReq('POST', '/staff/announcements', admin, {
      title: 'Holiday Notice', body: 'Closed on Sunday',
      studentIds: [sARec.id, sPRec.id], batchIds: [batchA, batchB],
    }, { 'idempotency-key': 'i18-ann-0001' })).status, 200)
    const annEv = [...mockDb.state.outboxEvents.values()].find(e => e.eventKey === `announcement_published:${ann.id}`)
    assert.deepEqual(await notifications.dispatchEvent(annEv.id), { processed: true, createdCount: 3 })
    assert.deepEqual(await notifications.dispatchEvent(annEv.id), { processed: false, createdCount: 0 })
    const annNotices = [...mockDb.state.notices.values()].filter(n => n.eventId === annEv.id)
    assert.deepEqual(
      sortedRecipients(annNotices),
      [
        `${pendingStudent.accountId}:STUDENT`,
        `${studentA.accountId}:STUDENT`,
        `${studentB.accountId}:STUDENT`,
      ].sort(),
    )

    // 2. Assignment notice -> exact recipient is enrolled studentA only (1 per assignment), idempotent on replay.
    const asgnEvs = [...mockDb.state.outboxEvents.values()].filter(e => e.kind === 'ASSIGNMENT_PUBLISHED')
    assert.equal(asgnEvs.length, 3)
    for (const ev of asgnEvs) {
      assert.deepEqual(await notifications.dispatchEvent(ev.id), { processed: false, createdCount: 0 })
      const evNotices = [...mockDb.state.notices.values()].filter(n => n.eventId === ev.id)
      assert.deepEqual(sortedRecipients(evNotices), [`${studentA.accountId}:STUDENT`])
    }

    // 3. Absence event via AttendanceClosureService.close() + simulated transient failure then safe retry.
    const sessStart = new Date(past.getTime() + 60_000)
    const sessEnd = new Date(past.getTime() + 120_000)
    const sess = {
      id: randomUUID(), batchId: batchA, startsAt: sessStart, closesAt: sessEnd,
      closedAt: null, cancelledAt: null, locationPolicyVersion: 'v1-test',
    }
    mockDb.state.classSessions.push(sess)
    assert.deepEqual(await closure.close(sess.id), { eligible: 1, present: 0, absent: 1 })
    assert.deepEqual(await closure.close(sess.id), { eligible: 1, present: 0, absent: 1 })
    const absEv = [...mockDb.state.outboxEvents.values()].find(e => e.kind === 'ATTENDANCE_ABSENT')
    assert.ok(absEv)

    const origResolve = resolver.resolveRecipients.bind(resolver)
    resolver.resolveRecipients = async () => { throw new Error('transient failure') }
    const failedRun = await notifications.processPendingOutbox(10)
    assert.deepEqual(failedRun, { processed: 0, failed: 1 })
    assert.equal(absEv.attempts, 1)
    assert.equal(absEv.processedAt, null)
    assert.equal([...mockDb.state.notices.values()].filter(n => n.eventId === absEv.id).length, 0)

    // Restore & retry once backoff window elapses -> exact recipients: studentA, guardian, admin only.
    resolver.resolveRecipients = origResolve
    absEv.availableAt = past
    assert.deepEqual(await notifications.processPendingOutbox(10), { processed: 1, failed: 0 })
    assert.deepEqual(await notifications.dispatchEvent(absEv.id), { processed: false, createdCount: 0 })
    const absNotices = [...mockDb.state.notices.values()].filter(n => n.eventId === absEv.id)
    assert.deepEqual(
      sortedRecipients(absNotices),
      [
        `${admin.accountId}:ADMIN`,
        `${guardian.accountId}:GUARDIAN`,
        `${studentA.accountId}:STUDENT`,
      ].sort(),
    )

    // Verify revoked guardian loses access immediately.
    activeLink.revokedAt = new Date()
    const gInbox = await (await jsonReq('GET', '/me/notices', guardian)).json()
    assert.equal(gInbox.items.length, 0)
    assert.equal((await jsonReq('PUT', `/me/notices/${absEv.id}/read`, guardian)).status, 404)
  })
})
