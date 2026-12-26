const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')
const { CourseworkCountsService } = require('../dist/modules/coursework/coursework-counts.service')

function createMockDb() {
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
    outboxEvents: new Map(),
    notices: new Map(),
    requestKeys: new Map(),
    auditEntries: [],
  }

  const subKey = (assignmentId, enrollmentId) => `${assignmentId}|${enrollmentId}`
  const rkKey = ({ accountId, role, operation, key }) => `${accountId}|${role}|${operation}|${key}`
  const activeRange = (row, at) => row.startsAt && row.startsAt <= at && (row.endsAt === null || row.endsAt > at)

  const db = {
    state,
    $executeRaw: async () => 0,
    $queryRaw: async () => [],
    $transaction: async fn => fn(db),
    batch: {
      findUnique: async ({ where }) => state.batches.get(where.id) ?? null,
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
        t.teacherId === where.teacherId &&
        t.batchId === where.batchId &&
        t.revokedAt === null &&
        t.grantedAt <= where.grantedAt.lte
      ) ?? null,
      findMany: async ({ where }) => state.teachingAssignments.filter(t =>
        t.teacherId === where.teacherId &&
        t.revokedAt === null &&
        t.grantedAt <= where.grantedAt.lte
      ),
    },
    student: {
      findUnique: async ({ where }) =>
        where.accountId
          ? state.students.find(s => s.accountId === where.accountId) ?? null
          : state.students.find(s => s.id === where.id) ?? null,
    },
    guardianLink: {
      findFirst: async ({ where }) => state.guardianLinks.find(l =>
        l.studentId === where.studentId &&
        l.guardianId === where.guardianId &&
        l.revokedAt === null &&
        l.verifiedAt <= where.verifiedAt.lte
      ) ?? null,
    },
    enrollment: {
      findFirst: async ({ where }) => state.enrollments.find(e =>
        e.studentId === where.studentId &&
        e.batchId === where.batchId &&
        activeRange(e, where.startsAt.lte)
      ) ?? null,
      findMany: async ({ where }) => state.enrollments
        .filter(e => {
          if (where.studentId && e.studentId !== where.studentId) return false
          if (where.batchId?.in && !where.batchId.in.includes(e.batchId)) return false
          if (typeof where.batchId === 'string' && e.batchId !== where.batchId) return false
          if (where.startsAt?.lte && !activeRange(e, where.startsAt.lte)) return false
          if (where.startsAt?.not === null && e.startsAt === null) return false
          return true
        })
        .map(e => ({
          ...e,
          batch: state.batches.get(e.batchId),
          student: state.students.find(s => s.id === e.studentId),
        })),
    },
    asset: {
      findUnique: async ({ where }) => state.assets.get(where.id) ?? null,
    },
    material: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), ...data }
        state.materials.push(row)
        return row
      },
      findUnique: async ({ where }) => state.materials.find(m => m.id === where.id) ?? null,
      findMany: async ({ where, take }) => state.materials
        .filter(m => {
          if (m.batchId !== where.batchId || !m.publishedAt || m.publishedAt > where.publishedAt.lte) return false
          if (where.OR) {
            const [older, sameTs] = where.OR
            return m.publishedAt < older.publishedAt.lt ||
              (m.publishedAt.getTime() === sameTs.publishedAt.getTime() && m.id < sameTs.id.lt)
          }
          return true
        })
        .sort((a, b) => b.publishedAt - a.publishedAt || b.id.localeCompare(a.id))
        .slice(0, take),
    },
    assignment: {
      create: async ({ data }) => {
        const row = { id: randomUUID(), cancelledAt: null, ...data }
        state.assignments.push(row)
        return row
      },
      findUnique: async ({ where }) => state.assignments.find(a => a.id === where.id) ?? null,
      findMany: async ({ where, take }) => state.assignments
        .filter(a => {
          if (where.batchId?.in && !where.batchId.in.includes(a.batchId)) return false
          if (typeof where.batchId === 'string' && a.batchId !== where.batchId) return false
          if (where.publishedAt && (!a.publishedAt || a.publishedAt > where.publishedAt.lte)) return false
          if (where.cancelledAt === null && a.cancelledAt !== null) return false
          if (where.AND) {
            for (const clause of where.AND) {
              if (clause.dueAt?.gte && a.dueAt < clause.dueAt.gte) return false
              if (clause.dueAt?.lt && a.dueAt >= clause.dueAt.lt) return false
              if (clause.dueAt?.lte && a.dueAt > clause.dueAt.lte) return false
            }
          }
          if (where.dueAt?.gte && a.dueAt < where.dueAt.gte) return false
          if (where.dueAt?.lt && a.dueAt >= where.dueAt.lt) return false
          if (where.OR) {
            const [later, sameTs] = where.OR
            return a.dueAt > later.dueAt.gt ||
              (a.dueAt.getTime() === sameTs.dueAt.getTime() && a.id > sameTs.id.gt)
          }
          return true
        })
        .sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id))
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
          if (where.assignmentId && s.assignmentId !== where.assignmentId) return false
          if (where.enrollment?.studentId) {
            const e = state.enrollments.find(en => en.id === s.enrollmentId)
            if (!e || e.studentId !== where.enrollment.studentId) return false
          }
          return true
        })
        if (!found) return null
        const enrollment = state.enrollments.find(en => en.id === found.enrollmentId)
        return { ...found, enrollment }
      },
      findMany: async ({ where, take }) => {
        const rows = state.submissions
          .filter(s => {
            if (where.assignmentId?.in && !where.assignmentId.in.includes(s.assignmentId)) return false
            if (typeof where.assignmentId === 'string' && s.assignmentId !== where.assignmentId) return false
            if (where.enrollmentId?.in && !where.enrollmentId.in.includes(s.enrollmentId)) return false
            if (typeof where.enrollmentId === 'string' && s.enrollmentId !== where.enrollmentId) return false
            if (where.submittedAt?.lte && s.submittedAt > where.submittedAt.lte) return false
            return true
          })
          .sort((a, b) => b.submittedAt - a.submittedAt || b.enrollmentId.localeCompare(a.enrollmentId))
        return rows.slice(0, take ?? rows.length).map(s => {
          const enrollment = state.enrollments.find(e => e.id === s.enrollmentId)
          const student = state.students.find(st => st.id === enrollment.studentId)
          const account = state.accounts.get(student.accountId)
          return { ...s, enrollment: { studentId: student.id, student: { account: { name: account.name } } } }
        })
      },
      count: async ({ where }) => state.submissions.filter(s => s.assignmentId === where.assignmentId).length,
      updateMany: async ({ where, data }) => {
        const row = state.submissions.find(s =>
          s.assignmentId === where.assignmentId &&
          s.enrollmentId === where.enrollmentId &&
          (where.completedAt === null ? s.completedAt === null : true)
        )
        if (!row) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
    },
    outboxEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          if ([...state.outboxEvents.values()].some(e => e.eventKey === item.eventKey)) {
            if (skipDuplicates) continue
            throw new Error('duplicate eventKey')
          }
          const id = randomUUID()
          state.outboxEvents.set(id, { id, ...item, availableAt: item.occurredAt, processedAt: null, attempts: 0 })
          count++
        }
        return { count }
      },
      findUnique: async ({ where }) =>
        where.id
          ? state.outboxEvents.get(where.id) ?? null
          : [...state.outboxEvents.values()].find(e => e.eventKey === where.eventKey) ?? null,
      update: async ({ where, data }) => {
        const ev = state.outboxEvents.get(where.id)
        if (data.processedAt) ev.processedAt = data.processedAt
        if (data.attempts?.increment) ev.attempts += data.attempts.increment
        return ev
      },
    },
    notice: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          const key = `${item.eventId}|${item.recipientId}|${item.role}`
          if (state.notices.has(key)) {
            if (skipDuplicates) continue
            throw new Error('duplicate notice')
          }
          state.notices.set(key, { ...item, readAt: null })
          count++
        }
        return { count }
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
  // silence unused helper warning if needed
  void subKey
  return db
}

test('coursework publishing, submissions, review transitions, access and #16 counts', async t => {
  const mockDb = createMockDb()
  const now = new Date()
  const past = new Date(now.getTime() - 3_600_000)
  const future = new Date(now.getTime() + 86_400_000)
  const farFuture = new Date(now.getTime() + 7 * 86_400_000)

  const batchA = randomUUID()
  const batchB = randomUUID()
  mockDb.state.batches.set(batchA, { id: batchA, name: 'Batch A', timeZone: 'Asia/Kolkata', archivedAt: null })
  mockDb.state.batches.set(batchB, { id: batchB, name: 'Batch B', timeZone: 'Asia/Kolkata', archivedAt: null })

  const makeActor = (role, name) => {
    const accountId = randomUUID()
    const grantId = randomUUID()
    const token = randomUUID().replace(/-/g, '').padEnd(43, 'x')
    mockDb.state.accounts.set(accountId, { id: accountId, name, disabledAt: null, verifiedAt: past })
    mockDb.state.roleGrants.push({ id: grantId, accountId, role, grantedAt: past, revokedAt: null })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId, grantId, role, token,
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
      principal: { accountId, grantId, role, expiresAt: future, sessionId: randomUUID() },
    }
  }

  const admin = makeActor('ADMIN', 'Admin')
  const teacherA = makeActor('TEACHER', 'Teacher A')
  const teacherB = makeActor('TEACHER', 'Teacher B')
  const studentA = makeActor('STUDENT', 'Student A')
  const studentB = makeActor('STUDENT', 'Student B')
  const pendingStudent = makeActor('STUDENT', 'Pending')
  const guardian = makeActor('GUARDIAN', 'Guardian')

  const sARec = { id: randomUUID(), accountId: studentA.accountId }
  const sBRec = { id: randomUUID(), accountId: studentB.accountId }
  mockDb.state.students.push(sARec, sBRec, { id: randomUUID(), accountId: pendingStudent.accountId })
  mockDb.state.enrollments.push(
    { id: randomUUID(), studentId: sARec.id, batchId: batchA, startsAt: past, endsAt: null },
    { id: randomUUID(), studentId: sBRec.id, batchId: batchB, startsAt: past, endsAt: null },
  )
  mockDb.state.teachingAssignments.push(
    { id: randomUUID(), teacherId: teacherA.accountId, batchId: batchA, grantedAt: past, revokedAt: null },
    { id: randomUUID(), teacherId: teacherB.accountId, batchId: batchB, grantedAt: past, revokedAt: null },
  )
  mockDb.state.guardianLinks.push({
    id: randomUUID(), studentId: sARec.id, guardianId: guardian.accountId, relation: 'FATHER', verifiedAt: past, revokedAt: null,
  })

  const makeAsset = (ownerId, purpose) => {
    const id = randomUUID()
    mockDb.state.assets.set(id, {
      id, ownerId, purpose, storageKey: `k/${id}.pdf`, mediaType: 'application/pdf',
      bytes: BigInt(100), validatedAt: past, purgeAfter: null, purgedAt: null, captureId: null, captureIssuedAt: null,
    })
    return id
  }

  const matAsset = makeAsset(teacherA.accountId, 'MATERIAL')
  const asgnAsset = makeAsset(teacherA.accountId, 'ASSIGNMENT')
  const subAssetA1 = makeAsset(studentA.accountId, 'SUBMISSION')
  const subAssetA2 = makeAsset(studentA.accountId, 'SUBMISSION')
  const subAssetB = makeAsset(studentB.accountId, 'SUBMISSION')
  const wrongPurposeAsset = makeAsset(studentA.accountId, 'ATTENDANCE')

  let app
  t.after(async () => { await app?.close() })
  app = await createApp()
  Object.assign(app.get(PrismaService), mockDb)
  const tokenMap = new Map([admin, teacherA, teacherB, studentA, studentB, pendingStudent, guardian].map(a => [a.token, a.principal]))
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

  const req = (method, path, user, body, headers = {}) => fetch(`${base}${path}`, {
    method,
    headers: { ...user.headers, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  let assignment1Id
  let assignment2Id

  await t.test('assigned staff publishes material and rejects wrong batch / wrong purpose / past deadline', async () => {
    assert.equal((await req('POST', `/staff/batches/${batchA}/materials`, teacherB, { title: 'Nope', assetId: matAsset })).status, 403)
    assert.equal((await req('POST', `/staff/batches/${batchA}/materials`, studentA, { title: 'Nope', assetId: matAsset })).status, 403)
    assert.equal((await req('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Wrong', assetId: subAssetA1 })).status, 404)
    assert.equal((await req('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Wrong', assetId: asgnAsset })).status, 400)

    const m1 = await req('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Kinetics Notes', assetId: matAsset }, { 'idempotency-key': 'mat-key-0001' })
    assert.equal(m1.status, 201)
    const mReplay = await req('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Kinetics Notes', assetId: matAsset }, { 'idempotency-key': 'mat-key-0001' })
    assert.equal(mReplay.status, 200)
    assert.equal((await m1.json()).id, (await mReplay.json()).id)

    // Past deadline rejected.
    assert.equal((await req('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'Past HW', instructions: 'Solve', dueAt: past.toISOString(),
    })).status, 400)
  })

  await t.test('publishing assignment emits exactly one ASSIGNMENT_PUBLISHED notice atomically', async () => {
    const res1 = await req('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 1', instructions: 'Problems 1-5', dueAt: future.toISOString(), assetId: asgnAsset,
    }, { 'idempotency-key': 'asgn-key-0001' })
    assert.equal(res1.status, 201)
    assignment1Id = (await res1.json()).id

    const replay = await req('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 1', instructions: 'Problems 1-5', dueAt: future.toISOString(), assetId: asgnAsset,
    }, { 'idempotency-key': 'asgn-key-0001' })
    assert.equal(replay.status, 200)
    assert.equal(mockDb.state.outboxEvents.size, 1)
    assert.equal(mockDb.state.notices.size, 1)

    const res2 = await req('POST', `/staff/batches/${batchA}/assignments`, teacherA, {
      title: 'HW 2', instructions: 'Problems 6-10', dueAt: future.toISOString(),
    })
    assert.equal(res2.status, 201)
    assignment2Id = (await res2.json()).id
    assert.equal(mockDb.state.outboxEvents.size, 2)
    assert.equal(mockDb.state.notices.size, 2)
  })

  await t.test('authorizes batch reads and denies pending, other-batch and guardian access', async () => {
    assert.equal((await req('GET', `/batches/${batchA}/materials`, studentA)).status, 200)
    assert.equal((await req('GET', `/batches/${batchA}/materials`, studentB)).status, 403)
    assert.equal((await req('GET', `/batches/${batchA}/materials`, pendingStudent)).status, 403)
    assert.equal((await req('GET', `/batches/${batchA}/materials`, guardian)).status, 403)

    const listA = await (await req('GET', `/batches/${batchA}/assignments`, studentA)).json()
    assert.equal(listA.items.length, 2)
    assert.ok(listA.items.every(i => i.submissionStatus === 'PENDING'))
    assert.equal((await req('GET', `/assignments/${assignment1Id}`, studentB)).status, 404)
    assert.equal((await req('GET', `/assignments/${assignment1Id}`, teacherB)).status, 404)
  })

  await t.test('enforces submission ownership, purpose, deadline, idempotency and guardian write denial', async () => {
    // Guardian and staff cannot submit.
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, guardian, { assetId: subAssetA1 })).status, 403)
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, teacherA, { assetId: subAssetA1 })).status, 403)
    // Wrong batch student gets 404.
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentB, { assetId: subAssetB })).status, 404)
    // Wrong file purpose gets 400.
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: wrongPurposeAsset })).status, 400)
    // Valid submission with idempotency key.
    const sub1 = await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: subAssetA1 }, { 'idempotency-key': 'sub-key-0001' })
    assert.equal(sub1.status, 201)
    assert.equal((await sub1.json()).status, 'SUBMITTED')
    // Same key replays 200; different key returns 409 SUBMISSION_EXISTS; changed payload returns 409 IDEMPOTENCY_CONFLICT.
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: subAssetA1 }, { 'idempotency-key': 'sub-key-0001' })).status, 200)
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: subAssetA2 }, { 'idempotency-key': 'sub-key-0001' })).status, 409)
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: subAssetA2 })).status, 409)

    // Deadline passed rejects new submission on assignment 2.
    const a2 = mockDb.state.assignments.find(a => a.id === assignment2Id)
    const origDue = a2.dueAt
    a2.dueAt = new Date(Date.now() - 1000)
    assert.equal((await req('POST', `/assignments/${assignment2Id}/submissions`, studentA, { assetId: subAssetA2 })).status, 409)
    a2.dueAt = origDue
  })

  await t.test('staff review transitions SUBMITTED -> COMPLETED idempotently and exposes #16 counts', async () => {
    // Missing submission -> 404; unassigned teacher -> 404; guardian -> 403.
    assert.equal((await req('PUT', `/staff/assignments/${assignment2Id}/submissions/${sARec.id}/completion`, teacherA)).status, 404)
    assert.equal((await req('PUT', `/staff/assignments/${assignment1Id}/submissions/${sARec.id}/completion`, teacherB)).status, 404)
    assert.equal((await req('PUT', `/staff/assignments/${assignment1Id}/submissions/${sARec.id}/completion`, guardian)).status, 403)

    // Before completion: 2 eligible, 1 submitted, 0 completed!
    const beforeCounts = await counts.forStudent(studentA.principal, sARec.id, {
      from: past, until: farFuture, asOf: farFuture, batchId: batchA,
    })
    assert.deepEqual(beforeCounts, { eligible: 2, submitted: 1, completed: 0 })

    // Complete submission; repeat must preserve completedAt.
    const c1 = await (await req('PUT', `/staff/assignments/${assignment1Id}/submissions/${sARec.id}/completion`, teacherA)).json()
    assert.equal(c1.status, 'COMPLETED')
    await new Promise(r => setTimeout(r, 15))
    const c2 = await (await req('PUT', `/staff/assignments/${assignment1Id}/submissions/${sARec.id}/completion`, teacherA)).json()
    assert.equal(c2.completedAt, c1.completedAt)
    assert.equal(mockDb.state.auditEntries.filter(a => a.action === 'SUBMISSION_COMPLETED').length, 1)

    // Staff list returns total 1; unassigned teacher gets 404.
    const staffList = await (await req('GET', `/staff/assignments/${assignment1Id}/submissions`, teacherA)).json()
    assert.equal(staffList.total, 1)
    assert.equal(staffList.items[0].status, 'COMPLETED')
    assert.equal((await req('GET', `/staff/assignments/${assignment1Id}/submissions`, teacherB)).status, 404)

    // After completion: 2 eligible, 1 submitted, 1 completed (50%) for student, guardian, teacher and admin!
    for (const viewer of [studentA, guardian, teacherA, admin]) {
      assert.deepEqual(
        await counts.forStudent(viewer.principal, sARec.id, { from: past, until: farFuture, asOf: farFuture, batchId: batchA }),
        { eligible: 2, submitted: 1, completed: 1 },
      )
    }
    // Student detail view reflects COMPLETED.
    const detail = await (await req('GET', `/assignments/${assignment1Id}`, studentA)).json()
    assert.equal(detail.submission.status, 'COMPLETED')

    // Asset reuse across assignments is rejected (409 ASSET_ALREADY_USED).
    assert.equal((await req('POST', `/assignments/${assignment2Id}/submissions`, studentA, { assetId: subAssetA1 })).status, 409)

    // Late submission rejected (409), while idempotent replay after deadline returns 200.
    const a1 = mockDb.state.assignments.find(a => a.id === assignment1Id)
    const origA1Due = a1.dueAt
    a1.dueAt = new Date(Date.now() - 1000)
    assert.equal((await req('POST', `/assignments/${assignment1Id}/submissions`, studentA, { assetId: subAssetA1 }, { 'idempotency-key': 'sub-key-0001' })).status, 200)
    a1.dueAt = origA1Due

    // Inclusive dueAt === asOf boundary check.
    const asOfExact = mockDb.state.assignments.find(a => a.id === assignment1Id).dueAt
    const exactCounts = await counts.forStudent(studentA.principal, sARec.id, {
      from: past, until: farFuture, asOf: asOfExact, batchId: batchA,
    })
    assert.equal(exactCounts.eligible >= 1, true)

    // Assignment list cursor pagination returns both assignments without overlap.
    const p1 = await (await req('GET', `/batches/${batchA}/assignments?limit=1`, studentA)).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.nextCursor)
    const p2 = await (await req('GET', `/batches/${batchA}/assignments?limit=1&cursor=${encodeURIComponent(p1.nextCursor)}`, studentA)).json()
    assert.equal(p2.items.length, 1)
    assert.equal(p2.nextCursor, null)
    assert.notEqual(p1.items[0].id, p2.items[0].id)

    // Publish replay still returns 200 after batch is archived.
    mockDb.state.batches.get(batchA).archivedAt = new Date()
    assert.equal((await req('POST', `/staff/batches/${batchA}/materials`, teacherA, { title: 'Kinetics Notes', assetId: matAsset }, { 'idempotency-key': 'mat-key-0001' })).status, 200)
    mockDb.state.batches.get(batchA).archivedAt = null
  })
})
