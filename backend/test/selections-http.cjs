const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const registration = require('../contracts/openapi.json').paths['/students'].post.requestBody.content['application/json'].example

module.exports = async function selections(t, { base, db, login, post, loginGranted, withFiles }) {
  const path = '/me/selections'
  let auth = await login(60)
  const list = (headers = auth, suffix = '') => fetch(base + path + suffix, { headers })
  const save = (body, key = 'first', headers = auth) => post(path, body, { ...headers, 'Idempotency-Key': key })
  const register = async headers => {
    const r = await post('/students', registration, { ...headers, 'Idempotency-Key': 'first' })
    assert.equal(r.status, 201)
    return (await r.json()).id
  }
  const batch = (level = 'CLASS_11') => db.batch.create({
    data: { name: 'Synthetic', level, medium: 'ENGLISH', defaultWeekdays: ['MON'],
      defaultStartTime: new Date('1970-01-01T09:00:00Z'), defaultEndTime: new Date('1970-01-01T10:00:00Z'), startsOn: new Date(), timeZone: 'Asia/Kolkata' },
  })
  const plan = (batchId, version = 1) => db.feePlan.create({
    data: { batchId, kind: 'ONE_TIME', version, totalPaise: 100n },
  })
  const { id: batchId } = await batch()
  const second = await batch()
  const wrongClass = await batch('CLASS_12')
  const offer = await plan(batchId)
  const otherOffer = await plan(second.id)
  await plan(wrongClass.id)
  const unavailable = await batch()
  const catalogue = await (await fetch(base + '/batches?classLevel=11th')).json()
  assert.ok(catalogue.some(row => row.id === batchId))
  assert.ok(!catalogue.some(row => [wrongClass.id, unavailable.id].includes(row.id)))
  const detail = await (await fetch(base + '/batches/' + batchId)).json()
  const choice = { batchId: detail.id, planId: detail.plans[0].id }
  assert.deepEqual(choice, { batchId, planId: offer.id })
  const roster = () => db.enrollment.count({ where: {
    batchId, startsAt: { lte: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
  } })

  await t.test('requires a verified, registered student', async () => {
    assert.equal((await list({})).status, 401)
    assert.equal((await save(choice, 'first', {})).status, 401)
    assert.equal((await list()).status, 409)
    assert.equal((await save(choice)).status, 409)
  })
  const studentId = await register(auth)
  const other = await login(61)
  const otherId = await register(other)
  await db.enrollment.create({ data: { studentId: otherId, batchId, startsAt: new Date() } })
  assert.equal(await roster(), 1)

  await t.test('rejects spoofing, unavailable batches, cross-batch plans and existing membership', async () => {
    assert.deepEqual(await (await list()).json(), [])
    assert.equal((await list(auth, '?studentId=' + otherId)).status, 400)
    assert.equal((await post(path, choice, auth)).status, 400)
    for (const extra of [{ studentId: otherId }, { startsAt: new Date() }, { planId: 'bad' },
      { planId: otherOffer.id }, { batchId: 'bad' }, { planId: randomUUID() }]) {
      assert.equal((await save({ ...choice, ...extra })).status, 400)
    }
    for (const id of [wrongClass.id, unavailable.id, randomUUID()]) assert.equal((await save({ batchId: id })).status, 404)
    assert.equal((await save(choice, 'first', other)).status, 409)
    assert.equal(await db.enrollment.count({ where: { studentId } }), 0)
  })

  await t.test('rolls back a failed retry record and serializes concurrent saves', async () => {
    await db.$executeRawUnsafe('ALTER TABLE "RequestKey" ADD CONSTRAINT fail_choice CHECK (false) NOT VALID')
    try {
      assert.equal((await save(choice)).status, 503)
      assert.equal(await db.enrollment.count({ where: { studentId } }), 0)
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "RequestKey" DROP CONSTRAINT fail_choice')
    }
    const results = await Promise.all([save(choice), save(choice), save(choice, 'second')])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 201])
    const rows = await db.enrollment.findMany({ where: { studentId } })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].startsAt, null)
    for (const response of results) {
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { ...choice, id: rows[0].id, state: 'pending' })
    }
    assert.equal((await save({ batchId: second.id })).status, 409)
    assert.equal((await save(choice, 'second')).status, 200)
    await db.requestKey.updateMany({
      where: { key: 'second', resourceRef: rows[0].id }, data: { expiresAt: new Date(0) },
    })
    assert.equal((await save(choice, 'second')).status, 409)
    assert.equal(await roster(), 1)
    assert.deepEqual(await (await list(other)).json(), [])
    const lesson = await db.classSession.create({ data: {
      batchId, startsAt: new Date(Date.now() + 3600000), endsAt: new Date(Date.now() + 7200000),
      closesAt: new Date(Date.now() + 5400000), locationPolicyVersion: 'fixture',
    } })
    const sessions = base + '/me/sessions'
    const filtered = sessions + '?batchId=' + batchId
    assert.deepEqual(await (await fetch(sessions, { headers: auth })).json(), { items: [] })
    assert.equal((await fetch(filtered, { headers: auth })).status, 404)
    const enrolled = await fetch(filtered, { headers: other })
    assert.equal(enrolled.status, 200)
    assert.deepEqual((await enrolled.json()).items.map(item => item.id), [lesson.id])
    await assert.rejects(db.attendance.create({ data: {
      sessionId: lesson.id, enrollmentId: rows[0].id, batchId, result: 'ABSENT',
    } }), /selection cannot own attendance/i)
  })

  await t.test('switches accounts and resumes through a new OTP session with stable registration and selection records', async () => {
    const previous = await (await list()).json()
    assert.equal(previous.length, 1)
    const profile = headers => fetch(base + '/me/student', { headers })
    const sessions = headers => fetch(base + '/me/sessions?batchId=' + batchId, { headers })
    const signedOut = auth
    assert.equal((await post('/auth/logout', {}, auth)).status, 204)
    for (const request of [profile, list, sessions]) {
      assert.equal((await request(signedOut)).status, 401)
    }
    const switched = await login(63)
    assert.equal((await profile(switched)).status, 404)
    assert.equal((await list(switched)).status, 409)
    const switchedId = await register(switched)
    assert.notEqual(switchedId, studentId)
    const switchedProfile = await profile(switched)
    assert.equal(switchedProfile.status, 200)
    assert.equal(switchedProfile.headers.get('cache-control'), 'no-store')
    assert.equal((await switchedProfile.json()).id, switchedId)
    assert.deepEqual(await (await list(switched)).json(), [])
    assert.equal((await sessions(switched)).status, 404)
    assert.equal((await post('/auth/logout', {}, switched)).status, 204)
    await delay(2050) // Wait for the test provider's two-second resend cooldown.
    auth = await login(60)
    assert.equal((await profile(switched)).status, 401)
    assert.equal((await profile(signedOut)).status, 401)
    assert.equal((await (await profile(auth)).json()).id, studentId)
    assert.equal((await sessions(auth)).status, 404)
    assert.equal((await sessions(other)).status, 200)
    assert.deepEqual(await (await list()).json(), previous)
    const replay = await post('/students', registration, { ...auth, 'Idempotency-Key': 'first' })
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).id, studentId)
    const resumed = await list()
    assert.equal(resumed.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await resumed.json(), previous)
    assert.equal((await save(choice)).status, 200)
    const { accountId } = await db.student.findUniqueOrThrow({ where: { id: studentId } })
    assert.equal(await db.student.count({ where: { accountId } }), 1)
    assert.equal(await db.guardianLink.count({ where: { studentId } }), 0)
    assert.equal(await roster(), 1)
    assert.deepEqual(await db.enrollment.findMany({
      where: { studentId }, select: { id: true, startsAt: true, closedAt: true },
    }), [{ id: previous[0].id, startsAt: null, closedAt: null }])
    const keys = await db.requestKey.findMany({ where: { accountId }, orderBy: { key: 'asc' } })
    assert.equal(keys.length, 3)
    assert.equal(keys.filter(k => k.resourceRef === studentId && k.key === 'first').length, 1)
    assert.deepEqual(keys.filter(k => k.resourceRef === previous[0].id).map(k => k.key), ['first', 'second'])
  })

  await require('./registration-access.cjs')(t, { base, db, loginGranted, auth, batchId, studentId, otherId })

  await t.test('guardian links do not grant student schedule or staff cancellation rights', async () => {
    const guardian = await loginGranted(67, 'GUARDIAN')
    const unrelated = await loginGranted(68, 'GUARDIAN')
    const schedule = headers => fetch(base + '/me/sessions?batchId=' + batchId, { headers })
    const { items } = await (await schedule(other)).json()
    assert.equal(items.length, 1)
    const lessonId = items[0].id
    const link = await db.guardianLink.create({ data: {
      studentId: otherId, guardianId: guardian.id, relation: 'UNSPECIFIED', verifiedAt: new Date(),
    } })
    const denied = async ({ headers }) => {
      assert.equal((await schedule(headers)).status, 403)
      assert.equal((await post('/staff/sessions/' + lessonId + '/cancel', {}, headers)).status, 403)
    }
    await denied(guardian)
    await denied(unrelated)
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    await denied(guardian)
    assert.deepEqual((await (await schedule(other)).json()).items, items)
    assert.equal(await db.outboxEvent.count({
      where: { kind: 'SESSION_CANCELLED', sourceRef: 'session:' + lessonId },
    }), 0)
  })

  let download
  await t.test('only the enrolled student can download published material after resume', {
    skip: withFiles ? false : 'Requires the private files module from #6',
  }, async () => {
    const teacher = await loginGranted(62, 'TEACHER')
    const past = new Date(Date.now() - 1000)
    await db.teachingAssignment.create({ data: { teacherId: teacher.id, batchId, grantedAt: past } })
    const body = Buffer.from('%PDF-1.4\nFictional notes')
    const upload = await fetch(base + '/assets?purpose=MATERIAL', {
      method: 'POST', body,
      headers: { ...teacher.headers, 'content-type': 'application/pdf', 'idempotency-key': randomUUID() },
    })
    assert.equal(upload.status, 201)
    const { id: assetId } = await upload.json()
    await db.material.create({ data: {
      assetId, authorId: teacher.id, batchId, publishedAt: past, title: 'Fictional notes',
    } })
    download = headers => fetch(base + '/assets/' + assetId + '/content', { headers })
    const allowed = await download(other)
    assert.equal(allowed.status, 200)
    assert.deepEqual(Buffer.from(await allowed.arrayBuffer()), body)
    assert.equal((await download(auth)).status, 404)
  })

  await t.test('ending a membership removes access without changing the signed-in session', async () => {
    const previous = await (await list()).json()
    const sessions = () => fetch(base + '/me/sessions?batchId=' + batchId, { headers: auth })
    const member = await db.enrollment.create({
      data: { studentId, batchId, startsAt: new Date(Date.now() - 1000) },
    })
    assert.equal(await roster(), 2)
    assert.deepEqual(await (await list()).json(), [])
    assert.equal((await save(choice)).status, 409)
    const active = await sessions()
    assert.equal(active.status, 200)
    assert.equal((await active.json()).items.length, 1)
    if (download) assert.equal((await download(auth)).status, 200)
    await db.enrollment.update({ where: { id: member.id }, data: { endsAt: new Date() } })
    assert.equal(await roster(), 1)
    assert.equal((await sessions()).status, 404)
    if (download) assert.equal((await download(auth)).status, 404)
    assert.deepEqual(await (await list()).json(), previous)
    assert.equal((await save(choice)).status, 200)
  })

  await t.test('filters withdrawn or activated choices', async () => {
    const previous = await (await list()).json()
    const scheduled = await db.enrollment.create({
      data: { studentId, batchId, startsAt: new Date(Date.now() + 60000) },
    })
    assert.deepEqual(await (await list()).json(), [])
    assert.equal((await save(choice)).status, 409)
    await db.enrollment.update({ where: { id: scheduled.id }, data: {
      startsAt: new Date(Date.now() - 120000), endsAt: new Date(Date.now() - 60000),
    } })
    assert.deepEqual(await (await list()).json(), previous)
    const bare = await save({ batchId: second.id }, 'without-plan')
    assert.equal(bare.status, 201)
    assert.equal((await bare.json()).planId, null)
    assert.equal((await (await list()).json()).length, 2)
    await db.feePlan.update({ where: { id: otherOffer.id }, data: { retiredAt: new Date() } })
    assert.deepEqual(await (await list()).json(), previous)
    assert.equal((await save({ batchId: second.id }, 'without-plan')).status, 404)
    await db.feePlan.update({ where: { id: otherOffer.id }, data: { retiredAt: null } })
    const priced = await save({ batchId: second.id, planId: otherOffer.id }, 'with-plan')
    assert.equal(priced.status, 201)
    assert.equal((await save({ batchId: second.id }, 'without-plan')).status, 409)
    await db.enrollment.update({ where: { id: (await priced.json()).id }, data: { startsAt: new Date() } })
    assert.deepEqual(await (await list()).json(), previous)
  })

  await t.test('rechecks retirement and archiving on resume and replay', async () => {
    await db.feePlan.update({ where: { id: offer.id }, data: { retiredAt: new Date() } })
    assert.equal((await save(choice)).status, 400)
    assert.deepEqual(await (await list()).json(), [])
    const replacement = { batchId, planId: (await plan(batchId, 2)).id }
    assert.equal((await save(replacement, 'new-offer')).status, 201)
    assert.equal(await roster(), 1)
    await db.batch.update({ where: { id: batchId }, data: { archivedAt: new Date() } })
    assert.deepEqual(await (await list()).json(), [])
    assert.equal((await save(replacement, 'new-offer')).status, 404)
    assert.equal((await save({ batchId }, 'archived')).status, 404)
  })
}
