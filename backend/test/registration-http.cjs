const assert = require('node:assert/strict')
const { createDecipheriv } = require('node:crypto')
const operation = require('../contracts/openapi.json').paths['/students'].post
const input = operation.requestBody.content['application/json'].example
const profileResponses = require('../contracts/openapi.json').paths['/me/student'].get.responses

// Run inside the identity suite's disposable database with its real OTP and session guard.
module.exports = async function registration(t, { base, db, login, loginGuardian, post, session }) {
  const auth = await login(50)
  const headers = { ...auth, 'Idempotency-Key': 'fixture-registration' }
  const { accountId } = await (await session(auth)).json()
  const register = (body = input, options = headers) => post('/students', body, options)
  const find = () => db.student.findUnique({ where: { accountId } })
  const read = (headers = auth, suffix = '') => fetch(base + '/me/student' + suffix, { headers })

  await t.test('profile requires a session and distinguishes an unfinished registration', async () => {
    assert.equal((await read({})).status, 401)
    const pending = await read()
    assert.equal(pending.status, 404)
    assert.equal(pending.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await pending.json(), { error: { code: 'PROFILE_NOT_FOUND', message: 'Registration is pending.' } })
  })

  await t.test('rejects unauthenticated, malformed and client-selected identities', async () => {
    assert.equal((await register(input, {})).status, 401)
    assert.equal((await register(input, auth)).status, 400)
    for (const extra of [{ accountId }, { role: 'ADMIN' }, { guardianMobile: 'invalid' }]) {
      const response = await register({ ...input, ...extra })
      assert.equal(response.status, 400)
      assert.deepEqual(await response.json(), operation.responses[400].content['application/json'].example)
    }
    assert.equal(await find(), null)
  })

  await t.test('missing protection key fails closed and a failed last write rolls back', async () => {
    const secret = process.env.STUDENT_CONTACT_KEY
    delete process.env.STUDENT_CONTACT_KEY
    try {
      assert.equal((await register()).status, 503)
    } finally { process.env.STUDENT_CONTACT_KEY = secret }

    await db.$executeRawUnsafe('ALTER TABLE "RequestKey" ADD CONSTRAINT fail_fixture CHECK (false) NOT VALID')
    try {
      const response = await register()
      assert.equal(response.status, 503)
      assert.deepEqual(await response.json(), operation.responses[503].content['application/json'].example)
      assert.equal(await find(), null)
      assert.equal((await db.account.findUnique({ where: { id: accountId } })).name, null)
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "RequestKey" DROP CONSTRAINT fail_fixture')
    }
  })

  await t.test('concurrent retries create one profile and no membership or guardian link', async () => {
    const responses = await Promise.all([register(), register({ ...input, name: '  ' + input.name })])
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201])
    const student = await find()
    for (const response of responses) {
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), {
        id: student.id, name: input.name, fatherName: input.fatherName,
        classLevel: input.classLevel, registrationStatus: 'REGISTERED',
      })
    }
    assert.equal(student.level, 'CLASS_11')
    assert.equal((await db.account.findUnique({ where: { id: accountId } })).name, input.name)
    assert.equal((await (await session(auth)).json()).registrationStatus, 'REGISTERED')
    assert.equal(await db.requestKey.count({ where: { accountId } }), 1)
    assert.equal(await db.guardianLink.count({ where: { studentId: student.id } }), 0)
    assert.equal(await db.enrollment.count({ where: { studentId: student.id } }), 0)
    const bytes = Buffer.from(student.proposedGuardianContact)
    assert.equal(bytes[0], 1)
    const decipher = createDecipheriv('aes-256-gcm',
      Buffer.from(process.env.STUDENT_CONTACT_KEY, 'hex'), bytes.subarray(1, 13))
    decipher.setAAD(Buffer.from('guardian:v1:' + accountId))
    decipher.setAuthTag(bytes.subarray(13, 29))
    assert.equal(Buffer.concat([decipher.update(bytes.subarray(29)), decipher.final()]).toString(), input.guardianMobile)
  })

  await t.test('returns only the signed-in student and never accepts a target ID', async () => {
    const mine = await read()
    assert.equal(mine.status, 200)
    assert.equal(mine.headers.get('cache-control'), 'no-store')
    const id = (await find()).id
    assert.deepEqual(await mine.json(), {
      id, name: input.name, fatherName: input.fatherName,
      classLevel: '11th', registrationStatus: 'REGISTERED',
    })
    for (const [n, classLevel] of [[51, '12th'], [52, 'Dropper']]) {
      const other = await login(n)
      const created = await register({ ...input, classLevel }, { ...headers, ...other })
      assert.equal(created.status, 201)
      const expected = await created.json()
      assert.notEqual(expected.id, id)
      assert.deepEqual(await (await read(other)).json(), expected)
      assert.equal((await read(other, '?studentId=' + id)).status, 400)
      assert.equal((await read(other, '?accountId=' + accountId)).status, 400)
      assert.equal((await read(other, '/' + id)).status, 404)
    }
  })

  await t.test('profile distinguishes temporarily incomplete data from pending registration and recovers', async () => {
    const before = await (await read()).json()
    await db.account.update({ where: { id: accountId }, data: { name: null } })
    try {
      const unavailable = await read()
      assert.equal(unavailable.status, 503)
      assert.equal(unavailable.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await unavailable.json(), profileResponses[503].content['application/json'].example)
    } finally {
      await db.account.update({ where: { id: accountId }, data: { name: input.name } })
    }
    const retry = await read()
    assert.equal(retry.status, 200)
    assert.deepEqual(await retry.json(), before)
  })

  await t.test('guardian links never grant student-only profile, registration or selection rights', async () => {
    const studentId = (await find()).id
    const guardian = await loginGuardian(53)
    const unrelated = await loginGuardian(54)
    const link = await db.guardianLink.create({ data: {
      guardianId: guardian.id, studentId, relation: 'UNSPECIFIED', verifiedAt: new Date(),
    } })
    const checkDenied = async ({ headers }) => {
      const current = await session(headers)
      assert.equal(current.status, 200)
      assert.equal((await current.json()).role, 'GUARDIAN')
      const denied = await read(headers)
      assert.equal(denied.status, 403)
      assert.equal(denied.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await denied.json(), profileResponses[403].content['application/json'].example)
      const writeHeaders = { ...headers, 'Idempotency-Key': 'guardian-denied' }
      assert.equal((await register(input, writeHeaders)).status, 403)
      assert.equal((await fetch(base + '/me/selections', { headers })).status, 403)
      assert.equal((await post('/me/selections', {}, writeHeaders)).status, 403)
    }
    await checkDenied(guardian)
    await checkDenied(unrelated)
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    await checkDenied(guardian)
    assert.equal((await read()).status, 200)
    const accounts = { accountId: { in: [guardian.id, unrelated.id] } }
    assert.equal(await db.student.count({ where: accounts }), 0)
    assert.equal(await db.requestKey.count({ where: accounts }), 0)
    assert.equal(await db.enrollment.count({ where: { studentId } }), 0)
  })

  await t.test('rejects changes and rechecks access on replay and read', async () => {
    assert.equal((await register({ ...input, guardianMobile: '+12025550124' })).status, 409)
    assert.equal((await register(input, { ...headers, 'Idempotency-Key': 'another' })).status, 409)
    await db.requestKey.updateMany({ where: { accountId }, data: { expiresAt: new Date(0) } })
    assert.equal((await register()).status, 409)
    await db.roleGrant.updateMany({ where: { accountId }, data: { revokedAt: new Date() } })
    assert.equal((await register()).status, 401)
    assert.equal((await read()).status, 401)
  })
}
