const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')
const { NotificationsService } = require('../dist/modules/notifications/notifications.service')
const {
  announcementPublishedEvent,
  assignmentPublishedEvent,
  attendanceAbsentEvent,
  recordOutboxEvents,
} = require('../dist/modules/notifications/notification-events')

function createMockDb() {
  const state = {
    accounts: new Map(),
    roleGrants: [],
    students: [],
    guardianLinks: [],
    teachingAssignments: [],
    enrollments: [],
    attendances: [],
    announcements: [],
    assignments: [],
    classSessions: [],
    outboxEvents: new Map(),
    notices: new Map(),
  }

  const noticeKey = (eventId, recipientId, role) => `${eventId}|${recipientId}|${role}`
  const isActiveRange = (row, at) => row.startsAt && row.startsAt <= at && (row.endsAt === null || row.endsAt > at)

  const db = {
    state,
    $queryRaw: async () => [],
    $transaction: async fn => fn(db),
    roleGrant: {
      findMany: async ({ where }) => state.roleGrants.filter(grant => {
        const account = state.accounts.get(grant.accountId)
        if (!account || account.disabledAt !== null || !account.verifiedAt) return false
        if (where.accountId?.in && !where.accountId.in.includes(grant.accountId)) return false
        if (where.role && grant.role !== where.role) return false
        if (where.revokedAt === null && grant.revokedAt !== null) return false
        if (where.grantedAt?.lte && grant.grantedAt > where.grantedAt.lte) return false
        return true
      }),
    },
    student: {
      findUnique: async ({ where }) => state.students.find(s => s.accountId === where.accountId) ?? null,
      findMany: async ({ where }) => state.students.filter(s => where.id.in.includes(s.id)),
    },
    guardianLink: {
      findMany: async ({ where }) => state.guardianLinks.filter(link =>
        link.studentId === where.studentId &&
        link.revokedAt === null &&
        link.verifiedAt <= where.verifiedAt.lte
      ),
      findFirst: async ({ where }) => state.guardianLinks.find(link =>
        link.studentId === where.studentId &&
        link.guardianId === where.guardianId &&
        link.revokedAt === null &&
        link.verifiedAt <= where.verifiedAt.lte
      ) ?? null,
    },
    teachingAssignment: {
      findFirst: async ({ where }) => state.teachingAssignments.find(ta =>
        ta.teacherId === where.teacherId &&
        ta.batchId === where.batchId &&
        ta.revokedAt === null &&
        ta.grantedAt <= where.grantedAt.lte
      ) ?? null,
    },
    enrollment: {
      findMany: async ({ where }) => state.enrollments
        .filter(e => {
          const batches = where.batchId?.in ?? [where.batchId]
          return batches.includes(e.batchId) && isActiveRange(e, where.startsAt.lte)
        })
        .map(e => ({ ...e, student: state.students.find(s => s.id === e.studentId) })),
      findFirst: async ({ where }) => {
        const batches = where.batchId?.in ?? [where.batchId]
        return state.enrollments.find(e =>
          e.studentId === where.studentId &&
          batches.includes(e.batchId) &&
          isActiveRange(e, where.startsAt.lte)
        ) ?? null
      },
    },
    attendance: {
      findUnique: async ({ where }) => {
        const found = state.attendances.find(a =>
          a.sessionId === where.sessionId_enrollmentId.sessionId &&
          a.enrollmentId === where.sessionId_enrollmentId.enrollmentId
        )
        if (!found) return null
        const enrollment = state.enrollments.find(e => e.id === found.enrollmentId)
        const student = state.students.find(s => s.id === enrollment.studentId)
        return { ...found, enrollment: { ...enrollment, student } }
      },
    },
    announcement: {
      findUnique: async ({ where }) => state.announcements.find(a => a.id === where.id) ?? null,
    },
    assignment: {
      findUnique: async ({ where }) => state.assignments.find(a => a.id === where.id) ?? null,
    },
    classSession: {
      findUnique: async ({ where }) => state.classSessions.find(s => s.id === where.id) ?? null,
    },
    outboxEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          const exists = [...state.outboxEvents.values()].some(ev => ev.eventKey === item.eventKey)
          if (exists) {
            if (skipDuplicates) continue
            throw new Error('duplicate eventKey')
          }
          const id = randomUUID()
          state.outboxEvents.set(id, {
            id, ...item, availableAt: item.occurredAt, processedAt: null, attempts: 0,
          })
          count++
        }
        return { count }
      },
      findUnique: async ({ where }) => state.outboxEvents.get(where.id) ?? null,
      findMany: async ({ where, take }) => [...state.outboxEvents.values()]
        .filter(ev =>
          ev.processedAt === null &&
          ev.availableAt <= where.availableAt.lte &&
          (where.attempts?.lt === undefined || ev.attempts < where.attempts.lt)
        )
        .slice(0, take).map(ev => ({ ...ev })),
      update: async ({ where, data }) => {
        const ev = state.outboxEvents.get(where.id)
        if (!ev) throw new Error('missing event')
        if (data.processedAt) ev.processedAt = data.processedAt
        if (data.attempts?.increment) ev.attempts += data.attempts.increment
        return ev
      },
      updateMany: async ({ where, data }) => {
        const ev = state.outboxEvents.get(where.id)
        if (!ev || ev.attempts !== where.attempts || (where.processedAt === null && ev.processedAt !== null)) return { count: 0 }
        if (data.attempts?.increment) ev.attempts += data.attempts.increment
        if (data.availableAt) ev.availableAt = data.availableAt
        return { count: 1 }
      },
    },
    notice: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const item of data) {
          const key = noticeKey(item.eventId, item.recipientId, item.role)
          if (state.notices.has(key)) {
            if (skipDuplicates) continue
            throw new Error('duplicate notice')
          }
          state.notices.set(key, { ...item, readAt: null })
          count++
        }
        return { count }
      },
      findUnique: async ({ where }) => {
        const { eventId, recipientId, role } = where.eventId_recipientId_role
        const row = state.notices.get(noticeKey(eventId, recipientId, role))
        if (!row) return null
        return { ...row, event: state.outboxEvents.get(row.eventId) }
      },
      findMany: async ({ where, take }) => {
        const rows = [...state.notices.values()].filter(row => {
          if (row.recipientId !== where.recipientId || row.role !== where.role || row.grantId !== where.grantId) {
            return false
          }
          if (where.readAt === null && row.readAt !== null) return false
          if (where.OR) {
            const [older, sameTs] = where.OR
            const ok = row.createdAt < older.createdAt.lt ||
              (row.createdAt.getTime() === sameTs.createdAt.getTime() && row.eventId < sameTs.eventId.lt)
            if (!ok) return false
          }
          return true
        })
        rows.sort((a, b) => {
          const diff = b.createdAt.getTime() - a.createdAt.getTime()
          return diff !== 0 ? diff : b.eventId.localeCompare(a.eventId)
        })
        return rows.slice(0, take).map(row => ({ ...row, event: state.outboxEvents.get(row.eventId) }))
      },
      updateMany: async ({ where, data }) => {
        const row = state.notices.get(noticeKey(where.eventId, where.recipientId, where.role))
        if (!row || row.grantId !== where.grantId) return { count: 0 }
        if (where.readAt === null && row.readAt !== null) return { count: 0 }
        row.readAt = data.readAt
        return { count: 1 }
      },
    },
  }

  return db
}

test('notifications resolution, deduplication, inbox scoping and revocation', async t => {
  const mockDb = createMockDb()
  const now = new Date()
  const past = new Date(now.getTime() - 60_000)

  const batchA = randomUUID()
  const batchB = randomUUID()
  const sessionA = randomUUID()

  const makeActor = (role, opts = {}) => {
    const accountId = randomUUID()
    const grantId = randomUUID()
    const token = randomUUID().replace(/-/g, '').padEnd(43, 'x')
    mockDb.state.accounts.set(accountId, {
      id: accountId,
      disabledAt: opts.disabled ? now : null,
      verifiedAt: past,
    })
    mockDb.state.roleGrants.push({
      id: grantId,
      accountId,
      role,
      grantedAt: past,
      revokedAt: opts.revoked ? now : null,
    })
    const isStaff = role === 'ADMIN' || role === 'TEACHER'
    return {
      accountId,
      grantId,
      role,
      token,
      headers: isStaff ? { cookie: `__Host-ambition=${token}` } : { authorization: `Bearer ${token}` },
      principal: { accountId, grantId, role, expiresAt: new Date(now.getTime() + 600_000), sessionId: randomUUID() },
    }
  }

  const admin = makeActor('ADMIN')
  const disabledAdmin = makeActor('ADMIN', { disabled: true })
  const teacherA = makeActor('TEACHER')
  const guardian = makeActor('GUARDIAN')
  const revokedGuardian = makeActor('GUARDIAN', { revoked: true })
  const studentA = makeActor('STUDENT')
  const studentB = makeActor('STUDENT')
  const pendingStudent = makeActor('STUDENT')

  const studentARec = { id: randomUUID(), accountId: studentA.accountId }
  const studentBRec = { id: randomUUID(), accountId: studentB.accountId }
  const pendingRec = { id: randomUUID(), accountId: pendingStudent.accountId }
  mockDb.state.students.push(studentARec, studentBRec, pendingRec)

  const enrollmentA = { id: randomUUID(), studentId: studentARec.id, batchId: batchA, startsAt: past, endsAt: null }
  const enrollmentAInB = { id: randomUUID(), studentId: studentARec.id, batchId: batchB, startsAt: past, endsAt: null }
  const enrollmentB = { id: randomUUID(), studentId: studentBRec.id, batchId: batchB, startsAt: past, endsAt: null }
  mockDb.state.enrollments.push(enrollmentA, enrollmentAInB, enrollmentB)

  mockDb.state.teachingAssignments.push({
    id: randomUUID(), teacherId: teacherA.accountId, batchId: batchA, grantedAt: past, revokedAt: null,
  })
  const guardianLink = {
    id: randomUUID(), studentId: studentARec.id, guardianId: guardian.accountId, verifiedAt: past, revokedAt: null,
  }
  const revokedLink = {
    id: randomUUID(), studentId: studentARec.id, guardianId: revokedGuardian.accountId, verifiedAt: past, revokedAt: now,
  }
  mockDb.state.guardianLinks.push(guardianLink, revokedLink)

  let app
  t.after(async () => { await app?.close() })
  app = await createApp()
  Object.assign(app.get(PrismaService), mockDb)

  const tokenMap = new Map([admin, disabledAdmin, teacherA, guardian, revokedGuardian, studentA, studentB, pendingStudent].map(a => [a.token, a.principal]))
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
  const notifications = app.get(NotificationsService)

  const getInbox = (actor, qs = '') => fetch(`${base}/me/notices${qs}`, { headers: actor.headers })
  const markRead = (actor, id) => fetch(`${base}/me/notices/${id}/read`, { method: 'PUT', headers: actor.headers })

  let absenceEventId
  let announcementEventId
  let assignmentEventId

  await t.test('rejects unsupported/deferred event kinds (payment, exam)', async () => {
    await assert.rejects(
      () => recordOutboxEvents(mockDb, [{ kind: 'PAYMENT_SUCCEEDED', eventKey: 'pay:1', sourceRef: 'payment:1', occurredAt: now }]),
      err => err.getStatus() === 400 && err.getResponse().error.code === 'UNSUPPORTED_EVENT_KIND',
    )
    const badId = randomUUID()
    mockDb.state.outboxEvents.set(badId, {
      id: badId, eventKey: 'exam:1', kind: 'EXAM_PUBLISHED', sourceRef: 'exam:1', occurredAt: now, availableAt: now, processedAt: null, attempts: 0,
    })
    await assert.rejects(() => notifications.dispatchEvent(badId), /Unsupported event kind/)
    mockDb.state.outboxEvents.delete(badId)
  })

  await t.test('absence event delivers once each to student, linked guardian and active admin only', async () => {
    mockDb.state.attendances.push({ sessionId: sessionA, enrollmentId: enrollmentA.id, batchId: batchA, result: 'ABSENT' })
    const evInput = attendanceAbsentEvent(sessionA, enrollmentA.id, past)
    await recordOutboxEvents(mockDb, [evInput, evInput])
    const ev = [...mockDb.state.outboxEvents.values()].find(e => e.eventKey === evInput.eventKey)
    absenceEventId = ev.id

    const first = await notifications.dispatchEvent(ev.id)
    assert.deepEqual(first, { processed: true, createdCount: 3 })
    // Retrying dispatch must not create duplicates.
    const retry = await notifications.dispatchEvent(ev.id)
    assert.deepEqual(retry, { processed: false, createdCount: 0 })

    assert.equal((await (await getInbox(studentA)).json()).items.length, 1)
    assert.equal((await (await getInbox(guardian)).json()).items.length, 1)
    assert.equal((await (await getInbox(admin)).json()).items.length, 1)
    assert.equal((await (await getInbox(studentB)).json()).items.length, 0)
    assert.equal((await (await getInbox(pendingStudent)).json()).items.length, 0)
    assert.equal((await (await getInbox(disabledAdmin)).json()).items.length, 0)
  })

  await t.test('overlapping announcement targets deduplicate to one notice per student', async () => {
    const annId = randomUUID()
    mockDb.state.announcements.push({
      id: annId,
      title: 'Lab timing update',
      body: 'Bring lab manual tomorrow.',
      studentTargets: [{ studentId: studentARec.id }, { studentId: pendingRec.id }],
      batchTargets: [{ batchId: batchA }, { batchId: batchB }],
    })
    const evInput = announcementPublishedEvent(annId, now)
    await recordOutboxEvents(mockDb, [evInput])
    const ev = [...mockDb.state.outboxEvents.values()].find(e => e.eventKey === evInput.eventKey)
    announcementEventId = ev.id

    const res = await notifications.dispatchEvent(ev.id)
    // studentA is targeted directly AND in batchA AND in batchB -> still 1 notice!
    // Total unique recipients: studentA, studentB, pendingStudent = 3.
    assert.deepEqual(res, { processed: true, createdCount: 3 })

    const studentAInbox = await (await getInbox(studentA)).json()
    assert.equal(studentAInbox.items.filter(item => item.id === announcementEventId).length, 1)
    assert.equal(studentAInbox.items.find(item => item.id === announcementEventId).title, 'Lab timing update')
  })

  await t.test('assignment published delivers to active batch members only', async () => {
    const asgnId = randomUUID()
    mockDb.state.assignments.push({
      id: asgnId, title: 'Organic Worksheet 1', batchId: batchA, publishedAt: past, cancelledAt: null,
    })
    const evInput = assignmentPublishedEvent(asgnId, now)
    await recordOutboxEvents(mockDb, [evInput])
    const ev = [...mockDb.state.outboxEvents.values()].find(e => e.eventKey === evInput.eventKey)
    assignmentEventId = ev.id
    ev.availableAt = new Date(Date.now() + 60000)
    assert.equal((await notifications.dispatchEvent(ev.id)).processed, false)
    ev.availableAt = now

    const res = await notifications.dispatchEvent(ev.id)
    assert.deepEqual(res, { processed: true, createdCount: 1 })
    const assignment = mockDb.state.assignments.find(a => a.id === asgnId)
    assignment.publishedAt = new Date(Date.now() + 60000)
    assert.equal((await markRead(studentA, ev.id)).status, 404)
    assert.ok(!(await (await getInbox(studentA)).json()).items.some(i => i.id === ev.id))
    assignment.publishedAt = past
    assert.ok((await (await getInbox(studentA)).json()).items.some(i => i.id === assignmentEventId))
    assert.ok(!(await (await getInbox(studentB)).json()).items.some(i => i.id === assignmentEventId))
    assert.ok(!(await (await getInbox(pendingStudent)).json()).items.some(i => i.id === assignmentEventId))
  })

  await t.test('enforces inbox auth, cross-account denial, stable readAt and pagination', async () => {
    assert.equal((await fetch(`${base}/me/notices`)).status, 401)
    const page1Res = await getInbox(studentA, '?limit=2')
    assert.equal(page1Res.status, 200)
    assert.equal(page1Res.headers.get('cache-control'), 'private, no-store')
    const page1 = await page1Res.json()
    assert.equal(page1.items.length, 2)
    assert.ok(page1.nextCursor)
    const page2 = await (await getInbox(studentA, `?limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`)).json()
    assert.equal(page2.items.length, 1)
    assert.equal(page2.nextCursor, null)
    const allIds = [...page1.items, ...page2.items].map(item => item.id)
    assert.equal(new Set(allIds).size, 3)

    // Cross-account markRead must return 404.
    assert.equal((await markRead(studentB, assignmentEventId)).status, 404)
    assert.equal((await markRead(guardian, assignmentEventId)).status, 404)

    // Stable readAt on repeated markRead.
    const read1 = await (await markRead(studentA, assignmentEventId)).json()
    await new Promise(r => setTimeout(r, 20))
    const read2 = await (await markRead(studentA, assignmentEventId)).json()
    assert.equal(read1.id, assignmentEventId)
    assert.equal(read2.readAt, read1.readAt)

    const unread = await (await getInbox(studentA, '?unreadOnly=true')).json()
    assert.ok(!unread.items.some(item => item.id === assignmentEventId))
  })

  await t.test('revoked guardian link and grant mismatch hide notices immediately', async () => {
    // Before revocation: guardian sees absence alert.
    assert.equal((await (await getInbox(guardian)).json()).items.length, 1)
    // Revoke link after notice was materialized.
    guardianLink.revokedAt = new Date()
    assert.equal((await (await getInbox(guardian)).json()).items.length, 0)
    assert.equal((await markRead(guardian, absenceEventId)).status, 404)

    // Re-granted role with a different grantId cannot read old grant's notices.
    const regranted = { ...studentA.principal, grantId: randomUUID() }
    tokenMap.set(studentA.token, regranted)
    assert.equal((await (await getInbox(studentA)).json()).items.length, 0)
    assert.equal((await markRead(studentA, absenceEventId)).status, 404)
    tokenMap.set(studentA.token, studentA.principal)
  })

  await t.test('session events require active teaching assignment and ended enrollment hides notices', async () => {
    const revokedTeacher = makeActor('TEACHER')
    mockDb.state.teachingAssignments.push({
      id: randomUUID(), teacherId: revokedTeacher.accountId, batchId: batchA, grantedAt: past, revokedAt: now,
    })
    const sessId = randomUUID()
    mockDb.state.classSessions.push({ id: sessId, batchId: batchA, teacherId: revokedTeacher.accountId })
    const evId = randomUUID()
    mockDb.state.outboxEvents.set(evId, {
      id: evId, eventKey: `session_cancelled:${sessId}`, kind: 'SESSION_CANCELLED',
      sourceRef: `session:${sessId}`, occurredAt: now, availableAt: now, processedAt: null, attempts: 0,
    })
    const result = await notifications.dispatchEvent(evId)
    // Only studentA (active enrollment in batchA). Revoked teacher gets 0 notices.
    assert.deepEqual(result, { processed: true, createdCount: 1 })
    assert.equal((await (await getInbox(studentA)).json()).items.some(i => i.id === evId), true)

    // Ending enrollment hides the notice immediately on live recheck.
    enrollmentA.endsAt = new Date(Date.now() - 1000)
    assert.equal((await (await getInbox(studentA)).json()).items.some(i => i.id === evId), false)
    assert.equal((await markRead(studentA, evId)).status, 404)
    enrollmentA.endsAt = null
  })

  await t.test('deliverEventInTx is idempotent and processPendingOutbox enforces backoff and retry cap', async () => {
    const ev = [...mockDb.state.outboxEvents.values()].find(e => e.id === assignmentEventId)
    const countAgain = await notifications.deliverEventInTx(mockDb, ev)
    assert.equal(countAgain, 0)

    const poisonId = randomUUID()
    mockDb.state.outboxEvents.set(poisonId, {
      id: poisonId, eventKey: 'bad:poison', kind: 'PAYMENT_SUCCEEDED',
      sourceRef: 'payment:1', occurredAt: past, availableAt: past, processedAt: null, attempts: 4,
    })
    const [out] = await Promise.all([notifications.processPendingOutbox(Number.NaN), notifications.processPendingOutbox()])
    assert.deepEqual(out, { processed: 0, failed: 1 })
    const poison = mockDb.state.outboxEvents.get(poisonId)
    assert.equal(poison.attempts, 5)
    assert.ok(poison.availableAt.getTime() > Date.now())
    // At attempt 5 (MAX_OUTBOX_ATTEMPTS), it must no longer be selected.
    poison.availableAt = past
    assert.deepEqual(await notifications.processPendingOutbox(10), { processed: 0, failed: 0 })
    mockDb.state.outboxEvents.delete(poisonId)
  })

  await t.test('pagination keeps nextCursor when scanned rows are all hidden', async () => {
    const g2 = makeActor('GUARDIAN')
    mockDb.state.guardianLinks.push({
      id: randomUUID(), studentId: studentARec.id, guardianId: g2.accountId, verifiedAt: past, revokedAt: null,
    })
    tokenMap.set(g2.token, g2.principal)
    // Add 12 notices: oldest is visible, newest 11 are revoked/hidden (exceeds limit=1 * 5 rounds).
    const baseTime = Date.now() - 60_000
    for (let i = 0; i < 12; i++) {
      const evId = randomUUID()
      const createdAt = new Date(baseTime + i * 1000)
      const isVisible = i === 0
      mockDb.state.outboxEvents.set(evId, {
        id: evId,
        eventKey: `page-test:${i}`,
        kind: isVisible ? 'ATTENDANCE_ABSENT' : 'SESSION_CANCELLED',
        sourceRef: isVisible ? `attendance:${sessionA}:${enrollmentA.id}` : `session:${randomUUID()}`,
        occurredAt: createdAt,
        availableAt: createdAt,
        processedAt: createdAt,
        attempts: 1,
      })
      mockDb.state.notices.set(`${evId}|${g2.accountId}|GUARDIAN`, {
        eventId: evId, recipientId: g2.accountId, role: 'GUARDIAN', grantId: g2.grantId, createdAt, readAt: null,
      })
    }
    const first = await (await getInbox(g2, '?limit=1')).json()
    assert.equal(first.items.length, 0)
    assert.ok(first.nextCursor, 'expected nextCursor even when scanned page rows were hidden')
    const second = await (await getInbox(g2, `?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`)).json()
    assert.equal(second.items.length, 1)
    assert.equal(second.items[0].kind, 'ATTENDANCE_ABSENT')
    if (second.nextCursor) {
      const third = await (await getInbox(g2, `?limit=1&cursor=${encodeURIComponent(second.nextCursor)}`)).json()
      assert.equal(third.items.length, 0)
      assert.equal(third.nextCursor, null)
    }
  })
})
