const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { startTestApi } = require('./local-api.cjs')
const { AttendanceClosureService } = require('../dist/modules/attendance/attendance-closure.service')
const { AttendanceCountsService } = require('../dist/modules/attendance/attendance-counts.service')
const { AbsenceEvents } = require('../dist/modules/notifications/absence-events')
const { NotificationsService } = require('../dist/modules/notifications/notifications.service')
const { SessionsService } = require('../dist/modules/batches/sessions.service')
const { AttendancePolicy, distanceMeters, parseEvidence } = require('../dist/modules/attendance/attendance.policy')
const { createHmac, randomBytes, randomUUID } = require('node:crypto')

const center = { latitude: 0, longitude: 0 }
const offset = meters => meters * 180 / (Math.PI * 6371008.8)
const initialDatabaseUrl = process.env.DATABASE_URL

test('server policy uses the approved radius, accuracy and a versioned custom window', () => {
  process.env.ATTENDANCE_POLICIES_JSON = '{}'
  const policy = new AttendancePolicy()
  const fix = { ...center, accuracyMeters: 30, latitude: offset(100) }
  assert.ok(Math.abs(distanceMeters(center, fix) - 100) < 1e-8)
  policy.verifyLocation(fix, center)
  assert.throws(() => policy.verifyLocation({ ...fix, accuracyMeters: 31 }, center))
  assert.throws(() => policy.verifyLocation({ ...fix, latitude: offset(101) }, center))
})

test('attendance HTTP journey with isolated storage, local OTP and PostgreSQL', async t => {
  const storageDir = await mkdtemp(join(tmpdir(), 'ambition-attendance-'))
  t.after(() => rm(storageDir, { recursive: true, force: true }))
  process.env.ATTENDANCE_POLICIES_JSON = JSON.stringify({
    fixture: { ...center, openOffsetMinutes: 0, closeOffsetMinutes: 15 },
    delayed: { ...center, openOffsetMinutes: 10, closeOffsetMinutes: 15 },
  })
  const { app, db, signIn, base, read } = await startTestApi(t, { port: 14013, storageDir })
  const closure = app.get(AttendanceClosureService)
  const counts = app.get(AttendanceCountsService)
  const student = await signIn(80, 'STUDENT')
  const guardian = await signIn(81, 'GUARDIAN')
  const other = await signIn(82, 'STUDENT')
  const minute = 60000
  const time = Date.now()
  const at = m => new Date(time + m * minute)
  const profile = accountId => db.student.create({ data: { accountId, fatherName: 'Fixture parent', level: 'CLASS_11' } })
  const owner = await profile(student.actor.accountId)
  const outsider = await profile(other.actor.accountId)
  const batch = await db.batch.create({ data: {
    name: 'Fixture', level: 'CLASS_11', medium: 'ENGLISH', startsOn: at(-1440), timeZone: 'Asia/Kolkata',
    defaultStartTime: new Date(Date.UTC(1970, 0, 1, 8)), defaultEndTime: new Date(Date.UTC(1970, 0, 1, 9)),
    defaultWeekdays: ['MON'],
  } })
  const batchId = batch.id
  const enrollment = await db.enrollment.create({ data: {
    studentId: owner.id, batchId, selectedAt: at(-190), startsAt: at(-180),
  } })
  await db.enrollment.create({ data: { studentId: outsider.id, batchId, selectedAt: at(-180) } })
  const makeSession = (start, end, overrides = {}) => db.classSession.create({ data: {
    batchId, startsAt: at(start), endsAt: at(end), closesAt: at(end), locationPolicyVersion: 'fixture', ...overrides,
  } })
  const current = await makeSession(-5, 30)
  const missed = await makeSession(-90, -30)
  const upcoming = await makeSession(60, 90)
  const cancelled = await makeSession(-175, -160, { cancelledAt: at(-180) })
  const unconfigured = await makeSession(-155, -100, { locationPolicyVersion: 'unconfigured' })
  const upload = async () => {
    const response = await fetch(base + '/assets?purpose=ATTENDANCE', {
      method: 'POST', headers: { ...student.headers, 'content-type': 'image/jpeg' },
      body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fictional-image-fixture')]),
    })
    assert.equal(response.status, 201)
    const asset = await response.json()
    return { assetId: asset.id, captureId: asset.captureId, ...center, accuracyMeters: 30 }
  }
  const evidence = await upload()
  const send = (session, user, body, key) => fetch(base + '/sessions/' + session.id + '/attendance', {
    method: 'POST', headers: { 'content-type': 'application/json', ...user?.headers, ...(key && { 'idempotency-key': key }) },
    body: JSON.stringify(body),
  })
  const check = (body = evidence, key) => send(current, student, body, key)
  const reject = async (response, status, code) => {
    assert.equal(response.status, status)
    const json = await response.json()
    assert.equal(json.error.code, code)
    assert.ok(!/latitude|longitude|storageKey|assetId|captureId/i.test(JSON.stringify(json)))
  }
  await t.test('reject unauthorized callers, pending enrollment, cancelled and inactive windows', async () => {
    assert.equal((await send(current, null, evidence)).status, 401)
    assert.equal((await send(current, guardian, evidence)).status, 403)
    await reject(await send(current, other, evidence), 403, 'NOT_ENROLLED')
    await reject(await send(cancelled, student, evidence), 409, 'SESSION_CANCELLED')
    await reject(await send(upcoming, student, evidence), 409, 'OUTSIDE_WINDOW')
    await reject(await send(missed, student, evidence), 409, 'OUTSIDE_WINDOW')
    await reject(await send(unconfigured, student, evidence), 503, 'POLICY_UNAVAILABLE')
    await assert.rejects(closure.close(unconfigured.id), e => e.getStatus() === 503)
    await assert.rejects(closure.close(cancelled.id), e => e.getStatus() === 409)
    await assert.rejects(closure.close(current.id), e => e.getStatus() === 409)
    await db.classSession.update({ where: { id: current.id }, data: { locationPolicyVersion: 'delayed' } })
    await reject(await check(), 409, 'OUTSIDE_WINDOW')
    await db.classSession.update({ where: { id: current.id }, data: { locationPolicyVersion: 'fixture' } })
  })
  await t.test('reject invalid GPS, poor accuracy, mismatched, stale and foreign captures', async () => {
    for (const fields of [{ longitude: null }, { accuracyMeters: 0 }, { latitude: 91 }, { isWithinRadius: true }]) {
      await reject(await check({ ...evidence, ...fields }), 400, 'INVALID_INPUT')
    }
    await reject(await check({ ...evidence, accuracyMeters: 31 }), 400, 'POOR_ACCURACY')
    await reject(await check({ ...evidence, latitude: offset(101) }), 403, 'OUTSIDE_RADIUS')
    await reject(await check({ ...evidence, captureId: crypto.randomUUID() }), 400, 'INVALID_CAPTURE')
    const stale = await upload()
    await db.asset.update({ where: { id: stale.assetId }, data: { captureIssuedAt: at(-3) } })
    await reject(await check(stale), 400, 'INVALID_CAPTURE')
    await db.asset.update({ where: { id: stale.assetId }, data: { ownerId: other.actor.accountId } })
    await reject(await check(stale), 404, 'ASSET_NOT_FOUND')
    const wrong = await db.asset.create({ data: {
      ownerId: student.actor.accountId, purpose: 'SUBMISSION', storageKey: crypto.randomUUID(),
      mediaType: 'image/jpeg', bytes: 100, validatedAt: new Date(),
    } })
    await reject(await check({ ...evidence, assetId: wrong.id }), 400, 'WRONG_FILE_PURPOSE')
    assert.equal(await db.attendance.count(), 0)
  })
  await t.test('parallel retries return one confirmation and reject changed evidence', async () => {
    const results = await Promise.all([check(evidence, 'first'), check(evidence, 'first'), check()])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 201])
    const replies = await Promise.all(results.map(r => r.json()))
    assert.deepEqual(replies[0], replies[1])
    assert.deepEqual(replies[1], replies[2])
    assert.deepEqual(Object.keys(replies[0]).sort(), ['recordedAt', 'result'])
    assert.equal(replies[0].result, 'PRESENT')
    const replacement = await upload()
    await reject(await check(replacement, 'first'), 409, 'IDEMPOTENCY_CONFLICT')
    await reject(await check(replacement), 409, 'ATTENDANCE_CONFLICT')
    assert.equal(await db.attendance.count(), 1)
  })
  await t.test('outbox failure rolls back absent mark and closure', async t => {
    const writer = app.get(AbsenceEvents)
    t.mock.method(writer, 'record', async () => { throw Error('fixture failure') })
    await assert.rejects(closure.close(missed.id), /fixture failure/)
    assert.equal(await db.attendance.count({ where: { sessionId: missed.id } }), 0)
    assert.equal((await db.classSession.findUnique({ where: { id: missed.id } })).closedAt, null)
  })
  await t.test('closure races, retries and one durable event for one missed eligible class', async () => {
    await db.classSession.update({ where: { id: current.id }, data: { closesAt: new Date() } })
    const [one, two, retry] = await Promise.all([closure.close(current.id), closure.close(current.id), check()])
    assert.deepEqual(one, { eligible: 1, present: 1, absent: 0 })
    assert.deepEqual(two, one)
    assert.equal(retry.status, 200)
    const [first, second, late] = await Promise.all([
      closure.close(missed.id), closure.close(missed.id), send(missed, student, evidence),
    ])
    assert.equal(late.status, 409)
    assert.deepEqual(first, { eligible: 1, present: 0, absent: 1 })
    assert.deepEqual(second, first)
    const events = await db.outboxEvent.findMany()
    assert.equal(events.length, 1)
    assert.equal(events[0].kind, 'ATTENDANCE_ABSENT')
    assert.equal(events[0].sourceRef, 'attendance:' + missed.id + ':' + enrollment.id)
    assert.equal(await db.attendance.count(), 2)
    const history = await read('/students/' + owner.id + '/attendance', student)
    assert.equal(history.status, 200)
    const { items } = await history.json()
    assert.equal(items.filter(row => row.status === 'PRESENT').length, 1)
    assert.equal(items.filter(row => row.status === 'ABSENT').length, 1)
  })
  const admin = await signIn(84, 'ADMIN')
  const progressPath = '/students/' + owner.id + '/progress?' + new URLSearchParams({
    batchId, from: at(-180).toISOString(), until: at(90).toISOString(),
  })
  async function checkProgress(viewer) {
    const response = await read(progressPath, viewer)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const progress = await response.json()
    assert.deepEqual(progress.attendance, { eligible: 2, present: 1, absent: 1, percentage: 50 })
    assert.deepEqual(progress.homework, { eligible: 2, completed: 1, percentage: 50 })
    assert.equal(progress.period.from, at(-180).toISOString())
  }

  await t.test('progress uses closed eligible sessions and checks guardian scope every time', async () => {
    const period = { batchId, from: at(-180), until: at(90), asOf: new Date() }
    const before = await read(progressPath, student)
    assert.deepEqual((await before.json()).homework, { eligible: 0, completed: 0, percentage: null })
    for (const completed of [true, false]) {
      const work = await db.assignment.create({ data: {
        batchId, authorId: admin.actor.accountId, title: 'Practice', instructions: 'Solve the questions',
        publishedAt: at(-120), dueAt: at(-30),
      } })
      const asset = await db.asset.create({ data: {
        ownerId: student.actor.accountId, purpose: 'SUBMISSION', storageKey: 'submission/' + work.id + '.pdf',
        mediaType: 'application/pdf', bytes: 100n, validatedAt: at(-70),
      } })
      await db.submission.create({ data: {
        batchId, assignmentId: work.id, enrollmentId: enrollment.id, assetId: asset.id, submittedAt: at(-60),
        ...(completed ? { completedAt: at(-10), reviewerId: admin.actor.accountId } : {}),
      } })
    }
    await checkProgress(student)
    await checkProgress(admin)
    // Exercise the mobile client's unfiltered 30-day query and three chart
    // windows against the same authenticated HTTP API and PostgreSQL rows.
    const previousBase = process.env.EXPO_PUBLIC_API_URL
    process.env.EXPO_PUBLIC_API_URL = base
    try {
      const { loadProgress } = require('../../frontend/mobile/src/homeData.ts')
      const session = {
        role: 'STUDENT', studentId: owner.id,
        token: student.headers.authorization.slice('Bearer '.length),
      }
      const report = await loadProgress(session, AbortSignal.timeout(12000))
      for (const metric of ['attendance', 'homework']) {
        assert.equal(report.total[metric].eligible, 2)
        assert.equal(report.total[metric].percentage, 50)
        assert.deepEqual(report.history.map(row => row.progress[metric].percentage), [null, null, 50])
      }
      await assert.rejects(loadProgress({ ...session, studentId: outsider.id }, AbortSignal.timeout(12000)), /404/)
    } finally {
      if (previousBase === undefined) delete process.env.EXPO_PUBLIC_API_URL
      else process.env.EXPO_PUBLIC_API_URL = previousBase
    }
    assert.equal((await read(progressPath, other)).status, 404)
    assert.equal((await read(progressPath + '&asOf=2020-01-01', student)).status, 400)
    const half = { eligible: 2, present: 1 }
    assert.deepEqual(await counts.forStudent(student.actor, owner.id, period), half)
    assert.deepEqual(await counts.forStudent(student.actor, owner.id, { ...period, until: at(-90) }),
      { eligible: 0, present: 0 })
    await assert.rejects(counts.forStudent(other.actor, owner.id, period), e => e.getStatus() === 404)
    const link = await db.guardianLink.create({ data: {
      studentId: owner.id, guardianId: guardian.actor.accountId, relation: 'OTHER', verifiedAt: at(-1),
    } })
    assert.deepEqual(await counts.forStudent(guardian.actor, owner.id, period), half)
    await checkProgress(guardian)
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    assert.equal((await read(progressPath, guardian)).status, 404)
    await assert.rejects(counts.forStudent(guardian.actor, owner.id, period), e => e.getStatus() === 404)
  })
  await t.test('staff counts exclude cancelled sessions and recheck teaching assignments', async () => {
    const teacher = await signIn(83, 'TEACHER')
    const period = { batchId, from: at(-180), until: at(90), asOf: new Date() }
    const expected = { eligible: 2, present: 1 }
    assert.deepEqual(await counts.forStudent(admin.actor, owner.id, period), expected)
    const teacherCounts = () => counts.forStudent(teacher.actor, owner.id, period)
    await assert.rejects(teacherCounts(), e => e.getStatus() === 403)
    assert.equal((await read(progressPath, teacher)).status, 403)
    const assignment = await db.teachingAssignment.create({
      data: { teacherId: teacher.actor.accountId, batchId, grantedAt: at(-1) },
    })
    assert.deepEqual(await teacherCounts(), expected)
    await checkProgress(teacher)
    await db.teachingAssignment.update({ where: { id: assignment.id }, data: { revokedAt: new Date() } })
    await assert.rejects(teacherCounts(), e => e.getStatus() === 403)
    assert.equal((await read(progressPath, teacher)).status, 403)
  })
  await t.test('internal closure command can safely replay a closed session', () => {
    const output = execFileSync(process.execPath, ['dist/modules/attendance/close-session.js', missed.id], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    assert.deepEqual(JSON.parse(output), { eligible: 1, present: 0, absent: 1 })
  })
  await t.test('corrected enrollment end excludes a mark at the boundary without deleting it', async () => {
    await db.enrollment.update({ where: { id: enrollment.id }, data: { endsAt: current.startsAt } })
    const period = { batchId, from: at(-95), until: at(45), asOf: new Date() }
    const query = new URLSearchParams({ batchId, from: period.from.toISOString(), until: period.until.toISOString() })
    const history = await read('/students/' + owner.id + '/attendance?' + query, student)
    assert.equal(history.status, 200)
    assert.deepEqual((await history.json()).totals, { eligible: 1, present: 0, absent: 1, unmarked: 0 })
    assert.deepEqual(await counts.forStudent(student.actor, owner.id, period), { eligible: 1, present: 0 })
    assert.deepEqual(await closure.close(current.id), { eligible: 0, present: 0, absent: 0 })
    assert.equal(await db.attendance.count(), 2)
    assert.equal(await db.outboxEvent.count(), 1)
  })
})

test('attendance policy and evidence parser reject invalid coordinates, config and spoofed fields', () => {
  const prev = process.env.ATTENDANCE_POLICIES_JSON
  try {
    const validIds = { assetId: randomUUID(), captureId: randomUUID() }
    for (const bad of [
      null, [], 'raw',
      { ...validIds, latitude: NaN, longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: Infinity, longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: -91, longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: 0, longitude: 181, accuracyMeters: 10 },
      { ...validIds, latitude: 0, longitude: -181, accuracyMeters: 10 },
      { ...validIds, latitude: '0', longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: -5 },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: NaN },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: Infinity },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: '10' },
      { captureId: validIds.captureId, latitude: 0, longitude: 0, accuracyMeters: 10 },
      { assetId: validIds.assetId, latitude: 0, longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: 0, longitude: 0 },
      { ...validIds, assetId: 'not-a-uuid', latitude: 0, longitude: 0, accuracyMeters: 10 },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: 10, studentId: randomUUID() },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: 10, enrollmentId: randomUUID() },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: 10, batchId: randomUUID() },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: 10, result: 'PRESENT' },
      { ...validIds, latitude: 0, longitude: 0, accuracyMeters: 10, recordedAt: new Date().toISOString() },
    ]) {
      assert.throws(() => parseEvidence(bad), e => e.getStatus() === 400 && e.getResponse().error.code === 'INVALID_INPUT')
    }
    assert.deepEqual(
      parseEvidence({ ...validIds, latitude: -90, longitude: 180, accuracyMeters: 30 }),
      { ...validIds, latitude: -90, longitude: 180, accuracyMeters: 30 },
    )
    assert.deepEqual(
      parseEvidence({ ...validIds, latitude: 90, longitude: -180, accuracyMeters: 0.5 }),
      { ...validIds, latitude: 90, longitude: -180, accuracyMeters: 0.5 },
    )

    const patna = { latitude: 25.5941, longitude: 85.1376 }
    const dLat = offset(99.9)
    const dLng = offset(100.5) / Math.cos(patna.latitude * Math.PI / 180)
    process.env.ATTENDANCE_POLICIES_JSON = JSON.stringify({
      patna: { ...patna, openOffsetMinutes: 0, closeOffsetMinutes: 20 },
    })
    const policy = new AttendancePolicy()
    assert.ok(distanceMeters(patna, { latitude: patna.latitude + dLat, longitude: patna.longitude }) <= 100)
    policy.verifyLocation({ latitude: patna.latitude + dLat, longitude: patna.longitude, accuracyMeters: 30 }, patna)
    assert.throws(
      () => policy.verifyLocation({ latitude: patna.latitude, longitude: patna.longitude + dLng, accuracyMeters: 10 }, patna),
      e => e.getStatus() === 403 && e.getResponse().error.code === 'OUTSIDE_RADIUS',
    )
    assert.throws(
      () => policy.verifyLocation({ ...patna, accuracyMeters: 30.01 }, patna),
      e => e.getStatus() === 400 && e.getResponse().error.code === 'POOR_ACCURACY',
    )
    const startsAt = new Date('2026-12-26T04:00:00.000Z')
    const shortClose = new Date('2026-12-26T04:10:00.000Z')
    assert.equal(
      policy.resolve({ startsAt, closesAt: shortClose, locationPolicyVersion: 'patna' }).cutoff.toISOString(),
      shortClose.toISOString(),
    )
    assert.throws(
      () => policy.resolve({ startsAt, closesAt: new Date('2026-12-26T03:59:00.000Z'), locationPolicyVersion: 'patna' }),
      e => e.getStatus() === 503 && e.getResponse().error.code === 'POLICY_UNAVAILABLE',
    )
    assert.throws(
      () => policy.resolve({ startsAt, closesAt: shortClose, locationPolicyVersion: 'missing-v99' }),
      e => e.getStatus() === 503 && e.getResponse().error.code === 'POLICY_UNAVAILABLE',
    )

    for (const badJson of [
      '{not-json-25.5941',
      '   ',
      JSON.stringify([]),
      JSON.stringify({ unconfigured: { ...patna, openOffsetMinutes: 0, closeOffsetMinutes: 15 } }),
      JSON.stringify({ '   ': { ...patna, openOffsetMinutes: 0, closeOffsetMinutes: 15 } }),
      JSON.stringify({ bad: { ...patna, openOffsetMinutes: 0.5, closeOffsetMinutes: 15 } }),
      JSON.stringify({ bad: { ...patna, openOffsetMinutes: 15, closeOffsetMinutes: 15 } }),
      JSON.stringify({ bad: { ...patna, openOffsetMinutes: 20, closeOffsetMinutes: 10 } }),
    ]) {
      process.env.ATTENDANCE_POLICIES_JSON = badJson
      assert.throws(() => new AttendancePolicy(), err => {
        assert.equal(err.message, 'Invalid attendance policy configuration')
        assert.ok(!err.message.includes('25.5941'))
        return true
      })
    }
  } finally {
    if (prev === undefined) delete process.env.ATTENDANCE_POLICIES_JSON
    else process.env.ATTENDANCE_POLICIES_JSON = prev
  }
})

test('Issue #17 attendance integrity, auth, notifications and count reconciliation on PostgreSQL', async t => {
  const storageDir = await mkdtemp(join(tmpdir(), 'ambition-attendance-17-'))
  t.after(() => rm(storageDir, { recursive: true, force: true }))
  const site = { latitude: 25.5941, longitude: 85.1376 }
  process.env.DATABASE_URL = initialDatabaseUrl
  process.env.ATTENDANCE_POLICIES_JSON = JSON.stringify({
    v17: { ...site, openOffsetMinutes: 0, closeOffsetMinutes: 30 },
  })
  const { app, db, signIn, base, read } = await startTestApi(t, { port: 14014, storageDir })
  const closure = app.get(AttendanceClosureService)
  const counts = app.get(AttendanceCountsService)
  const notifications = app.get(NotificationsService)
  const sessions = app.get(SessionsService)
  const mac = v => createHmac('sha256', process.env.AUTH_SECRET).update('local:' + v).digest('hex')
  const minute = 60_000
  const baseTime = Date.now()
  const at = m => new Date(baseTime + m * minute)

  const makeDirectSession = async (role, suffix, opts = {}) => {
    const token = randomBytes(32).toString('base64url')
    const account = await db.account.create({
      data: {
        name: opts.name ?? null,
        phoneLookup: mac('phone:+120255502' + suffix),
        verifiedAt: opts.unverified ? null : at(-1440),
        disabledAt: opts.disabled ? at(-60) : null,
        grants: { create: { role, grantedAt: opts.futureGrant ? at(60) : at(-1440) } },
      },
      include: { grants: true },
    })
    const grant = account.grants[0]
    const authSession = await db.authSession.create({
      data: {
        accountId: account.id, grantId: grant.id, role,
        tokenDigest: mac('session:' + token), expiresAt: at(120),
      },
    })
    const staff = role === 'ADMIN' || role === 'TEACHER'
    const headers = staff ? { cookie: '__Host-ambition=' + token } : { authorization: 'Bearer ' + token }
    return {
      token, headers, grantId: grant.id, sessionId: authSession.id, accountId: account.id,
      actor: { accountId: account.id, role, sessionId: authSession.id, grantId: grant.id, expiresAt: authSession.expiresAt },
    }
  }

  const studentA = await signIn(90, 'STUDENT')
  const studentWrongBatch = await signIn(91, 'STUDENT')
  const studentPending = await signIn(92, 'STUDENT')
  const studentUpcoming = await signIn(93, 'STUDENT')
  const studentExpiredBefore = await signIn(94, 'STUDENT')
  const studentExpiredAfter = await signIn(95, 'STUDENT')
  const guardianActive = await signIn(96, 'GUARDIAN')
  const guardianRevokedBefore = await signIn(97, 'GUARDIAN')
  const admin = await makeDirectSession('ADMIN', '01', { name: 'Admin Active' })
  await makeDirectSession('ADMIN', '02', { disabled: true })
  await makeDirectSession('ADMIN', '03', { unverified: true })
  await makeDirectSession('ADMIN', '04', { futureGrant: true })
  const teacherA = await makeDirectSession('TEACHER', '05', { name: 'Teacher Assigned' })
  const teacherB = await makeDirectSession('TEACHER', '06', { name: 'Teacher Unassigned' })

  const mkStudent = accountId => db.student.create({
    data: { accountId, fatherName: 'Fictional Parent', level: 'CLASS_12' },
  })
  const profileA = await mkStudent(studentA.actor.accountId)
  const profileWrong = await mkStudent(studentWrongBatch.actor.accountId)
  const profilePending = await mkStudent(studentPending.actor.accountId)
  const profileUpcoming = await mkStudent(studentUpcoming.actor.accountId)
  const profileExpiredBefore = await mkStudent(studentExpiredBefore.actor.accountId)
  const profileExpiredAfter = await mkStudent(studentExpiredAfter.actor.accountId)

  const mkBatch = name => db.batch.create({
    data: {
      name, level: 'CLASS_12', medium: 'ENGLISH', startsOn: new Date('2026-12-01'),
      timeZone: 'Asia/Kolkata', defaultStartTime: new Date('1970-01-01T09:00:00Z'),
      defaultEndTime: new Date('1970-01-01T10:00:00Z'), defaultWeekdays: ['MON', 'WED'],
    },
  })
  const batchA = await mkBatch('Alpha Morning')
  const batchA2 = await mkBatch('Alpha Second')
  const batchA3 = await mkBatch('Alpha Third')
  const batchRace = await mkBatch('Alpha Race')
  const batchB = await db.batch.create({
    data: {
      name: 'Beta Evening', level: 'CLASS_12', medium: 'ENGLISH', startsOn: new Date('2026-12-01'),
      timeZone: 'Asia/Kolkata', defaultStartTime: new Date('1970-01-01T16:00:00Z'),
      defaultEndTime: new Date('1970-01-01T17:00:00Z'), defaultWeekdays: ['TUE', 'THU'],
    },
  })
  const teachingA = await db.teachingAssignment.create({
    data: { teacherId: teacherA.accountId, batchId: batchA.id, grantedAt: at(-1440) },
  })

  const enrollA = await db.enrollment.create({
    data: { studentId: profileA.id, batchId: batchA.id, selectedAt: at(-2000), startsAt: at(-1500) },
  })
  await db.enrollment.create({
    data: { studentId: profileA.id, batchId: batchA2.id, selectedAt: at(-2000), startsAt: at(-1500) },
  })
  await db.enrollment.create({
    data: { studentId: profileA.id, batchId: batchA3.id, selectedAt: at(-2000), startsAt: at(-1500) },
  })
  await db.enrollment.create({
    data: { studentId: profileA.id, batchId: batchRace.id, selectedAt: at(-2000), startsAt: at(-1500) },
  })
  await db.enrollment.create({
    data: { studentId: profileWrong.id, batchId: batchB.id, selectedAt: at(-2000), startsAt: at(-1500) },
  })
  await db.enrollment.create({
    data: { studentId: profilePending.id, batchId: batchA.id, selectedAt: at(-2000) },
  })
  await db.enrollment.create({
    data: { studentId: profileUpcoming.id, batchId: batchA.id, selectedAt: at(-2000), startsAt: at(120) },
  })
  await db.enrollment.create({
    data: { studentId: profileExpiredBefore.id, batchId: batchA.id, selectedAt: at(-2000), startsAt: at(-1500), endsAt: at(-200) },
  })
  await db.enrollment.create({
    data: { studentId: profileExpiredAfter.id, batchId: batchA.id, selectedAt: at(-2000), startsAt: at(-1500), endsAt: at(-2) },
  })

  const activeLink = await db.guardianLink.create({
    data: { studentId: profileA.id, guardianId: guardianActive.actor.accountId, relation: 'FATHER', verifiedAt: at(-1440) },
  })
  await db.guardianLink.create({
    data: { studentId: profileA.id, guardianId: guardianRevokedBefore.actor.accountId, relation: 'MOTHER', verifiedAt: at(-1440), revokedAt: at(-10) },
  })

  const mkSession = (batchId, start, end, overrides = {}) => db.classSession.create({
    data: { batchId, startsAt: start, endsAt: end, closesAt: end, locationPolicyVersion: 'v17', ...overrides },
  })
  const open1 = await mkSession(batchA.id, at(-5), at(25))
  const open2 = await mkSession(batchA2.id, at(-4), at(26))
  const raceCancel = await mkSession(batchRace.id, at(-3), at(27))
  const missedPast = await mkSession(batchA.id, at(-120), at(-60))
  const zeroEligibleBatch = await db.batch.create({
    data: {
      name: 'Empty Batch', level: 'CLASS_11', medium: 'HINDI', startsOn: new Date('2026-12-01'),
      timeZone: 'Asia/Kolkata', defaultStartTime: new Date('1970-01-01T08:00:00Z'),
      defaultEndTime: new Date('1970-01-01T09:00:00Z'), defaultWeekdays: ['FRI'],
    },
  })
  const emptyClosed = await mkSession(zeroEligibleBatch.id, at(-120), at(-60))
  const cancelledPast = await mkSession(batchA.id, at(-300), at(-240), { cancelledAt: at(-310) })

  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fictional-issue-17-jpeg')])
  const uploadFor = async user => {
    const res = await fetch(base + '/assets?purpose=ATTENDANCE', {
      method: 'POST', headers: { ...user.headers, 'content-type': 'image/jpeg' }, body: jpeg,
    })
    assert.equal(res.status, 201)
    const asset = await res.json()
    return { assetId: asset.id, captureId: asset.captureId, ...site, accuracyMeters: 30 }
  }
  const send = (sessionId, user, body, extraHeaders = {}) => fetch(base + '/sessions/' + sessionId + '/attendance', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(user?.headers || {}), ...extraHeaders },
    body: JSON.stringify(body),
  })
  const assertNoLeaks = (text, extraSecrets = []) => {
    for (const pattern of [/latitude/i, /longitude/i, /accuracyMeters/i, /storageKey/i, /evidenceId/i, /captureId/i, /phoneLookup/i, /25\.5941/, /85\.1376/]) {
      assert.ok(!pattern.test(text), 'Unexpected sensitive field matched ' + pattern)
    }
    for (const secret of extraSecrets) {
      if (secret) assert.ok(!text.includes(secret), 'Unexpected secret value leaked')
    }
  }
  const reject = async (res, status, code) => {
    assert.equal(res.status, status)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const json = await res.json()
    assert.equal(json.error.code, code)
    assertNoLeaks(JSON.stringify(json))
  }

  let primaryEvidence
  await t.test('A. enrollment, staff roles, wrong batch, capture lifecycle and boundary checks', async () => {
    const ev = await uploadFor(studentA)
    const foreignFresh = await uploadFor(studentWrongBatch)
    assert.equal((await send(open1.id, teacherA, ev)).status, 403)
    assert.equal((await send(open1.id, admin, ev)).status, 403)
    await reject(await send(open1.id, studentWrongBatch, foreignFresh), 403, 'NOT_ENROLLED')
    await reject(await send(open1.id, studentUpcoming, ev), 403, 'NOT_ENROLLED')
    await reject(await send(open1.id, studentExpiredBefore, ev), 403, 'NOT_ENROLLED')
    await reject(await send(open1.id, studentExpiredAfter, ev), 403, 'NOT_ENROLLED')

    // Mixed auth & cross-site CSRF on staff endpoint
    const mixedRes = await fetch(base + '/staff/batches/' + batchA.id + '/attendance?date=2026-12-26', {
      headers: { ...admin.headers, authorization: studentA.headers.authorization },
    })
    assert.equal(mixedRes.status, 401)
    const csrfRes = await fetch(base + '/staff/batches/' + batchA.id + '/attendance?date=2026-12-26', {
      headers: { ...admin.headers, 'sec-fetch-site': 'cross-site' },
    })
    assert.equal(csrfRes.status, 403)

    // Invalid / missing assets, fresh foreign asset, wrong purposes
    await reject(await send(open1.id, studentA, { ...ev, assetId: randomUUID() }), 404, 'ASSET_NOT_FOUND')
    await reject(await send(open1.id, studentA, foreignFresh), 404, 'ASSET_NOT_FOUND')
    for (const purpose of ['MATERIAL', 'ASSIGNMENT']) {
      const badAsset = await db.asset.create({
        data: { ownerId: studentA.actor.accountId, purpose, storageKey: randomUUID(), mediaType: 'image/jpeg', bytes: 100, validatedAt: new Date() },
      })
      await reject(await send(open1.id, studentA, { ...ev, assetId: badAsset.id }), 400, 'WRONG_FILE_PURPOSE')
    }
    const unvalidated = await uploadFor(studentA)
    await db.asset.update({ where: { id: unvalidated.assetId }, data: { validatedAt: null } })
    await reject(await send(open1.id, studentA, unvalidated), 404, 'ASSET_NOT_FOUND')
    const purged = await uploadFor(studentA)
    await db.asset.update({ where: { id: purged.assetId }, data: { purgedAt: new Date() } })
    await reject(await send(open1.id, studentA, purged), 404, 'ASSET_NOT_FOUND')
    const retentionExpired = await uploadFor(studentA)
    await db.asset.update({ where: { id: retentionExpired.assetId }, data: { purgeAfter: at(-1) } })
    await reject(await send(open1.id, studentA, retentionExpired), 404, 'ASSET_NOT_FOUND')

    // Capture uploaded before opensAt, stale (121s), and future capture
    const preOpen = await uploadFor(studentA)
    await db.asset.update({ where: { id: preOpen.assetId }, data: { captureIssuedAt: at(-6) } })
    await reject(await send(open1.id, studentA, preOpen), 400, 'INVALID_CAPTURE')
    const stale121 = await uploadFor(studentA)
    await db.asset.update({ where: { id: stale121.assetId }, data: { captureIssuedAt: new Date(Date.now() - 121_000) } })
    await reject(await send(open1.id, studentA, stale121), 400, 'INVALID_CAPTURE')
    const futureCap = await uploadFor(studentA)
    await db.asset.update({ where: { id: futureCap.assetId }, data: { captureIssuedAt: new Date(Date.now() + 60_000) } })
    await reject(await send(open1.id, studentA, futureCap), 400, 'INVALID_CAPTURE')

    // Invalid and duplicate Idempotency-Key
    await reject(await send(open1.id, studentA, ev, { 'idempotency-key': 'bad key with spaces!' }), 400, 'INVALID_INPUT')

    // Exact boundary (~99.9m at non-zero latitude, accuracy 30m) + fresh capture (110s old) accepted
    primaryEvidence = await uploadFor(studentA)
    await db.asset.update({ where: { id: primaryEvidence.assetId }, data: { captureIssuedAt: new Date(Date.now() - 110_000) } })
    const accepted = await send(open1.id, studentA, { ...primaryEvidence, latitude: site.latitude + offset(99.9) })
    assert.equal(accepted.status, 201)
    assert.equal(accepted.headers.get('cache-control'), 'no-store')
    const receipt = await accepted.json()
    assert.equal(receipt.result, 'PRESENT')
    assertNoLeaks(JSON.stringify(receipt), [primaryEvidence.assetId, primaryEvidence.captureId])

    // Keyless check-in then retry WITH key binds key; changed evidence or different session conflicts
    const bound = await send(open1.id, studentA, primaryEvidence, { 'idempotency-key': 'bind-key-1' })
    assert.equal(bound.status, 200)
    assert.deepEqual(await bound.json(), receipt)
    const otherEv = await uploadFor(studentA)
    await reject(await send(open1.id, studentA, otherEv, { 'idempotency-key': 'bind-key-1' }), 409, 'IDEMPOTENCY_CONFLICT')
    await reject(await send(open2.id, studentA, primaryEvidence, { 'idempotency-key': 'bind-key-1' }), 409, 'IDEMPOTENCY_CONFLICT')

    // Sequential capture reuse on second open session -> 409 CAPTURE_USED
    await reject(await send(open2.id, studentA, primaryEvidence), 409, 'CAPTURE_USED')

    // Replay succeeds even after asset purge AND from outside radius
    await db.asset.update({ where: { id: primaryEvidence.assetId }, data: { purgedAt: new Date() } })
    const replayPurged = await send(open1.id, studentA, { ...primaryEvidence, latitude: site.latitude + offset(500), accuracyMeters: 999 }, { 'idempotency-key': 'bind-key-1' })
    assert.equal(replayPurged.status, 200)
    assert.deepEqual(await replayPurged.json(), receipt)

    // Expired RequestKey (>24h) still replays original PRESENT cleanly and rejects changed evidence
    await db.requestKey.updateMany({ where: { accountId: studentA.actor.accountId, key: 'bind-key-1' }, data: { expiresAt: at(-1) } })
    const replayExpiredKey = await send(open1.id, studentA, primaryEvidence, { 'idempotency-key': 'bind-key-1' })
    assert.equal(replayExpiredKey.status, 200)
    await reject(await send(open1.id, studentA, otherEv), 409, 'ATTENDANCE_CONFLICT')

    // Cross-grant Idempotency-Key conflict (revoke old grant, issue new grant, replay key -> 409)
    const oldGrantId = studentA.actor.grantId
    await db.roleGrant.update({ where: { id: oldGrantId }, data: { revokedAt: new Date() } })
    const newGrantToken = randomBytes(32).toString('base64url')
    const secondGrant = await db.roleGrant.create({ data: { accountId: studentA.actor.accountId, role: 'STUDENT', grantedAt: at(-1) } })
    await db.authSession.create({ data: { accountId: studentA.actor.accountId, grantId: secondGrant.id, role: 'STUDENT', tokenDigest: mac('session:' + newGrantToken), expiresAt: at(120) } })
    const crossGrantRes = await send(open1.id, { headers: { authorization: 'Bearer ' + newGrantToken } }, primaryEvidence, { 'idempotency-key': 'bind-key-1' })
    await reject(crossGrantRes, 409, 'IDEMPOTENCY_CONFLICT')
    await db.roleGrant.update({ where: { id: secondGrant.id }, data: { revokedAt: new Date() } })
    await db.roleGrant.update({ where: { id: oldGrantId }, data: { revokedAt: null } })
  })

  await t.test('B. concurrent capture reuse across sessions, cancel race, revocation on retry', async () => {
    const sharedEv = await uploadFor(studentA)
    const open3 = await mkSession(batchA3.id, at(-2), at(28))
    const reuseResults = await Promise.all([
      send(open2.id, studentA, sharedEv),
      send(open3.id, studentA, sharedEv),
    ])
    const statuses = reuseResults.map(r => r.status).sort()
    assert.deepEqual(statuses, [201, 409])
    const rejected = reuseResults.find(r => r.status === 409)
    assert.equal((await rejected.json()).error.code, 'CAPTURE_USED')
    assert.equal(await db.attendance.count({ where: { evidenceId: sharedEv.assetId } }), 1)

    // Check-in vs cancelSession race
    const raceEv = await uploadFor(studentA)
    const [ciRes, cancelOutcome] = await Promise.allSettled([
      send(raceCancel.id, studentA, raceEv),
      sessions.cancelSession(admin.actor, raceCancel.id),
    ])
    const ciStatus = ciRes.status === 'fulfilled' ? ciRes.value.status : 0
    if (cancelOutcome.status === 'fulfilled') {
      assert.equal(ciStatus, 409)
      assert.equal((await ciRes.value.json()).error.code, 'SESSION_CANCELLED')
    } else {
      assert.equal(ciStatus, 201)
      assert.equal(cancelOutcome.reason.getResponse().error.code, 'SESSION_LOCKED')
    }

    // Revoked session, revoked grant, future grantedAt, disabled account lose access on idempotent retry
    const tempToken = randomBytes(32).toString('base64url')
    const tempAuth = await db.authSession.create({ data: { accountId: studentA.actor.accountId, grantId: studentA.actor.grantId, role: 'STUDENT', tokenDigest: mac('session:' + tempToken), expiresAt: at(120) } })
    const tempUser = { headers: { authorization: 'Bearer ' + tempToken } }
    assert.equal((await send(open1.id, tempUser, primaryEvidence)).status, 200)
    await db.roleGrant.update({ where: { id: studentA.actor.grantId }, data: { grantedAt: at(60) } })
    assert.equal((await send(open1.id, tempUser, primaryEvidence)).status, 401)
    await db.roleGrant.update({ where: { id: studentA.actor.grantId }, data: { grantedAt: at(-1440), revokedAt: new Date() } })
    assert.equal((await send(open1.id, tempUser, primaryEvidence)).status, 401)
    await db.roleGrant.update({ where: { id: studentA.actor.grantId }, data: { revokedAt: null } })
    await db.account.update({ where: { id: studentA.actor.accountId }, data: { disabledAt: new Date() } })
    assert.equal((await send(open1.id, tempUser, primaryEvidence)).status, 401)
    await db.account.update({ where: { id: studentA.actor.accountId }, data: { disabledAt: null } })
    await db.authSession.update({ where: { id: tempAuth.id }, data: { revokedAt: new Date() } })
    assert.equal((await send(open1.id, tempUser, primaryEvidence)).status, 401)
  })

  await t.test('C. closure edge cases, CLI open refusal, and explicit SESSION_CLOSED code', async () => {
    // 0-eligible batch closes cleanly with zero attendance rows and zero outbox events
    assert.deepEqual(await closure.close(emptyClosed.id), { eligible: 0, present: 0, absent: 0 })
    assert.equal(await db.attendance.count({ where: { sessionId: emptyClosed.id } }), 0)
    assert.equal(await db.outboxEvent.count({ where: { sourceRef: { contains: emptyClosed.id } } }), 0)

    // CLI refuses open session (non-zero exit, leaves closedAt null)
    assert.throws(() => execFileSync(process.execPath, ['dist/modules/attendance/close-session.js', open1.id], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }))
    assert.equal((await db.classSession.findUnique({ where: { id: open1.id } })).closedAt, null)

    // Close missedPast: studentA AND studentExpiredAfter were active at startsAt (-120m)
    const closedResult = await closure.close(missedPast.id)
    assert.deepEqual(closedResult, { eligible: 2, present: 0, absent: 2 })
    // Late check-in with fresh unused asset returns explicit SESSION_CLOSED
    const freshUnused = await uploadFor(studentA)
    await reject(await send(missedPast.id, studentA, freshUnused), 409, 'SESSION_CLOSED')
  })

  await t.test('D. end-to-end closure -> outbox -> notifications inbox & live revocation', async () => {
    // Close open1 (studentA PRESENT, studentExpiredAfter ABSENT? Wait: expiredAfter was active at open1.startsAt!)
    await db.classSession.update({ where: { id: open1.id }, data: { closesAt: new Date() } })
    const closedOpen1 = await closure.close(open1.id)
    assert.equal(closedOpen1.present, 1)
    assert.equal(closedOpen1.absent, 1)
    // No outbox event for studentA's PRESENT mark
    assert.equal(await db.outboxEvent.count({ where: { sourceRef: 'attendance:' + open1.id + ':' + enrollA.id } }), 0)
    const missedEvents = await db.outboxEvent.findMany({ where: { sourceRef: 'attendance:' + missedPast.id + ':' + enrollA.id } })
    assert.equal(missedEvents.length, 1)
    const evId = missedEvents[0].id

    // Concurrent processPendingOutbox + replay dispatchEvent must not duplicate notices
    await Promise.all([
      notifications.processPendingOutbox(50),
      notifications.processPendingOutbox(50),
    ])
    await notifications.dispatchEvent(evId)
    assert.equal(await db.notice.count({ where: { eventId: evId } }), 3)
    const recipients = await db.notice.findMany({ where: { eventId: evId }, select: { recipientId: true, role: true } })
    const recipientIds = recipients.map(r => r.recipientId).sort()
    assert.deepEqual(recipientIds, [studentA.actor.accountId, guardianActive.actor.accountId, admin.accountId].sort())

    // All excluded actors receive 0 notices for studentA's missed session
    for (const excluded of [studentWrongBatch, studentPending, guardianRevokedBefore, teacherA, teacherB]) {
      const id = excluded.actor?.accountId ?? excluded.accountId
      assert.equal(await db.notice.count({ where: { eventId: evId, recipientId: id } }), 0)
    }

    // Student, guardian, admin read inbox and mark read with stable readAt; cross-account 404
    const sInboxRes = await read('/me/notices', studentA)
    assert.equal(sInboxRes.status, 200)
    const sInboxText = await sInboxRes.text()
    assertNoLeaks(sInboxText)
    const sNotice = JSON.parse(sInboxText).items.find(i => i.sourceRef === 'attendance:' + missedPast.id + ':' + enrollA.id)
    assert.ok(sNotice)

    const gInboxRes = await read('/me/notices', guardianActive)
    assert.equal(gInboxRes.status, 200)
    const gNotice = (await gInboxRes.json()).items.find(i => i.sourceRef === 'attendance:' + missedPast.id + ':' + enrollA.id)
    assert.ok(gNotice)

    const read1 = await fetch(base + '/me/notices/' + sNotice.id + '/read', { method: 'PUT', headers: studentA.headers })
    assert.equal(read1.status, 200)
    const r1 = await read1.json()
    const read2 = await fetch(base + '/me/notices/' + sNotice.id + '/read', { method: 'PUT', headers: studentA.headers })
    assert.deepEqual(await read2.json(), r1)
    assert.equal((await fetch(base + '/me/notices/' + sNotice.id + '/read', { method: 'PUT', headers: studentWrongBatch.headers })).status, 404)

    // Guardian revoked AFTER dispatch immediately loses inbox & history access
    await db.guardianLink.update({ where: { id: activeLink.id }, data: { revokedAt: new Date() } })
    try {
      const gAfter = await read('/me/notices', guardianActive)
      assert.equal(gAfter.status, 200)
      assert.equal((await gAfter.json()).items.length, 0)
      assert.equal((await fetch(base + '/me/notices/' + gNotice.id + '/read', { method: 'PUT', headers: guardianActive.headers })).status, 404)
      const gHistRevoked = await read('/students/' + profileA.id + '/attendance', guardianActive)
      assert.equal(gHistRevoked.status, 404)
      assert.equal(gHistRevoked.headers.get('cache-control'), 'no-store')
    } finally {
      await db.guardianLink.update({ where: { id: activeLink.id }, data: { revokedAt: null } })
    }

    // Admin grant revoked & re-granted cannot read old-grant notice
    await db.roleGrant.update({ where: { id: admin.grantId }, data: { revokedAt: new Date() } })
    assert.equal((await read('/me/notices', admin)).status, 401)
    const newAdminGrant = await db.roleGrant.create({ data: { accountId: admin.accountId, role: 'ADMIN', grantedAt: new Date() } })
    const newAdminToken = randomBytes(32).toString('base64url')
    await db.authSession.create({ data: { accountId: admin.accountId, grantId: newAdminGrant.id, role: 'ADMIN', tokenDigest: mac('session:' + newAdminToken), expiresAt: at(120) } })
    const newAdminHeaders = { cookie: '__Host-ambition=' + newAdminToken }
    const newAdminInbox = await (await read('/me/notices', { headers: newAdminHeaders })).json()
    assert.equal(newAdminInbox.items.length, 0)
    assert.equal((await fetch(base + '/me/notices/' + evId + '/read', { method: 'PUT', headers: newAdminHeaders })).status, 404)
  })

  await t.test('E. attendance photo download RBAC, history privacy and count reconciliation (Issue #16)', async () => {
    // Re-attach an unpurged selfie on a fresh student check-in for asset RBAC check
    const photoBatch = await db.batch.create({
      data: {
        name: 'Photo Check IST', level: 'CLASS_12', medium: 'ENGLISH', startsOn: new Date('2026-12-01'),
        timeZone: 'Asia/Kolkata', defaultStartTime: new Date('1970-01-01T00:00:00Z'),
        defaultEndTime: new Date('1970-01-01T01:00:00Z'), defaultWeekdays: ['MON', 'TUE', 'WED'],
      },
    })
    await db.teachingAssignment.create({ data: { teacherId: teacherA.accountId, batchId: photoBatch.id, grantedAt: at(-1440) } })
    await db.enrollment.create({ data: { studentId: profileA.id, batchId: photoBatch.id, selectedAt: at(-2000), startsAt: at(-1500) } })
    // Open session right now for live selfie download RBAC
    const liveSelfieSession = await mkSession(photoBatch.id, at(-5), at(25))
    const liveEv = await uploadFor(studentA)
    assert.equal((await send(liveSelfieSession.id, studentA, liveEv)).status, 201)

    // GET /assets/:id/content security headers & RBAC
    const ownerDl = await read('/assets/' + liveEv.assetId + '/content', studentA)
    assert.equal(ownerDl.status, 200)
    assert.equal(ownerDl.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(ownerDl.headers.get('cache-control'), 'private, no-store')
    assert.equal(ownerDl.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.equal((await read('/assets/' + liveEv.assetId + '/content', teacherA)).status, 200)
    assert.equal((await read('/assets/' + liveEv.assetId + '/content', studentWrongBatch)).status, 404)
    assert.equal((await read('/assets/' + liveEv.assetId + '/content', guardianActive)).status, 404)
    assert.equal((await read('/assets/' + liveEv.assetId + '/content', teacherB)).status, 404)
    // Revoked teacher loses both staff batch read and selfie download access immediately
    await db.teachingAssignment.update({ where: { id: teachingA.id }, data: { revokedAt: new Date() } })
    assert.equal((await read('/staff/batches/' + batchA.id + '/attendance?date=2026-12-26', teacherA)).status, 403)
    const teachPhotoRev = await db.teachingAssignment.findFirst({ where: { teacherId: teacherA.accountId, batchId: photoBatch.id } })
    await db.teachingAssignment.update({ where: { id: teachPhotoRev.id }, data: { revokedAt: new Date() } })
    assert.equal((await read('/assets/' + liveEv.assetId + '/content', teacherA)).status, 404)
    await db.teachingAssignment.update({ where: { id: teachingA.id }, data: { revokedAt: null } })

    // Reconcile IST batchA: 1 closed PRESENT (open1), 1 closed ABSENT (missedPast) = 50%
    const period = { batchId: batchA.id, from: at(-200), until: at(60), asOf: new Date() }
    const countStudent = await counts.forStudent(studentA.actor, profileA.id, period)
    assert.deepEqual(countStudent, { eligible: 2, present: 1 })
    assert.deepEqual(await counts.forStudent(guardianActive.actor, profileA.id, period), countStudent)
    assert.deepEqual(await counts.forStudent(teacherA.actor, profileA.id, period), countStudent)
    // Unassigned teacher denied on batchA
    await assert.rejects(counts.forStudent(teacherB.actor, profileA.id, period), e => e.getStatus() === 403)
    // Cancelled session excluded from counts
    assert.deepEqual(await counts.forStudent(studentA.actor, profileA.id, { ...period, from: at(-400), until: at(-200) }), { eligible: 0, present: 0 })

    // Note: batchA has open1 (closed PRESENT), missedPast (closed ABSENT), and cancelledPast (excluded).
    // Verify student history and guardian history match exactly, AND check batchA2 open unmarked separately!
    const sHistRes = await read('/students/' + profileA.id + '/attendance?batchId=' + batchA.id + '&from=' + at(-200).toISOString() + '&until=' + at(60).toISOString(), studentA)
    assert.equal(sHistRes.status, 200)
    assert.equal(sHistRes.headers.get('cache-control'), 'no-store')
    const sHistText = await sHistRes.text()
    assertNoLeaks(sHistText, [liveEv.assetId, liveEv.captureId, studentA.actor.accountId])
    const sHist = JSON.parse(sHistText)
    assert.deepEqual(sHist.totals, { eligible: 2, present: 1, absent: 1, unmarked: 0 })
    assert.equal(sHist.items.some(i => i.sessionId === cancelledPast.id), false)
    const gHist = await (await read('/students/' + profileA.id + '/attendance?batchId=' + batchA.id + '&from=' + at(-200).toISOString() + '&until=' + at(60).toISOString(), guardianActive)).json()
    assert.deepEqual(gHist.totals, sHist.totals)

    // Verify open unmarked session discrepancy (open session counted in history as UNMARKED, excluded from forStudent)
    const openBatch = await mkBatch('Open Unmarked Check')
    await db.enrollment.create({ data: { studentId: profileA.id, batchId: openBatch.id, selectedAt: at(-2000), startsAt: at(-1500) } })
    await mkSession(openBatch.id, at(-5), at(25))
    const openHist = await (await read('/students/' + profileA.id + '/attendance?batchId=' + openBatch.id + '&from=' + at(-60).toISOString() + '&until=' + at(60).toISOString(), studentA)).json()
    assert.deepEqual(openHist.totals, { eligible: 1, present: 0, absent: 0, unmarked: 1 })
    assert.deepEqual(await counts.forStudent(studentA.actor, profileA.id, { batchId: openBatch.id, from: at(-60), until: at(60), asOf: new Date() }), { eligible: 0, present: 0 })

    // Explicit reconciliation check: IST midnight session (00:30 IST = 19:00 UTC previous day)
    // Matches date=2026-12-11 with batchId, missed when batchId omitted (UTC fallback).
    const istBatch = await db.batch.create({
      data: {
        name: 'IST Midnight Fixture', level: 'CLASS_12', medium: 'ENGLISH', startsOn: new Date('2026-12-01'),
        timeZone: 'Asia/Kolkata', defaultStartTime: new Date('1970-01-01T00:00:00Z'),
        defaultEndTime: new Date('1970-01-01T01:00:00Z'), defaultWeekdays: ['FRI'],
      },
    })
    await db.enrollment.create({ data: { studentId: profileA.id, batchId: istBatch.id, selectedAt: new Date('2026-12-01T00:00:00Z'), startsAt: new Date('2026-12-01T00:00:00Z') } })
    const istMidnight = await mkSession(istBatch.id, new Date('2026-12-10T19:00:00.000Z'), new Date('2026-12-10T20:00:00.000Z'))
    const withBatch = await (await read('/students/' + profileA.id + '/attendance?batchId=' + istBatch.id + '&from=2026-12-11&until=2026-12-11', studentA)).json()
    const withoutBatch = await (await read('/students/' + profileA.id + '/attendance?from=2026-12-11&until=2026-12-11', studentA)).json()
    assert.equal(withBatch.items.some(i => i.sessionId === istMidnight.id), true)
    assert.equal(withoutBatch.items.some(i => i.sessionId === istMidnight.id), false)
  })
})
