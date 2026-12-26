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
const { AttendancePolicy, distanceMeters } = require('../dist/modules/attendance/attendance.policy')

const center = { latitude: 0, longitude: 0 }
const offset = meters => meters * 180 / (Math.PI * 6371008.8)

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
  await t.test('progress uses closed eligible sessions and checks guardian scope every time', async () => {
    const period = { batchId, from: at(-180), until: at(90), asOf: new Date() }
    const half = { eligible: 2, present: 1 }
    assert.deepEqual(await counts.forStudent(student.actor, owner.id, period), half)
    assert.deepEqual(await counts.forStudent(student.actor, owner.id, { ...period, until: at(-90) }),
      { eligible: 0, present: 0 })
    await assert.rejects(counts.forStudent(other.actor, owner.id, period), e => e.getStatus() === 404)
    const link = await db.guardianLink.create({ data: {
      studentId: owner.id, guardianId: guardian.actor.accountId, relation: 'OTHER', verifiedAt: at(-1),
    } })
    assert.deepEqual(await counts.forStudent(guardian.actor, owner.id, period), half)
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    await assert.rejects(counts.forStudent(guardian.actor, owner.id, period), e => e.getStatus() === 404)
  })
  await t.test('internal closure command can safely replay a closed session', () => {
    const output = execFileSync(process.execPath, ['dist/modules/attendance/close-session.js', missed.id], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    assert.deepEqual(JSON.parse(output), { eligible: 1, present: 0, absent: 1 })
  })
})
