const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')
const { EnrollmentAccessService } = require('../dist/modules/access/enrollment-access.service')
const { StaffAccessService } = require('../dist/modules/access/staff-access.service')

test('shared access on isolated PostgreSQL with OTP sign-in', async t => {
  const admin = new PrismaService()
  const name = 'ambition_auth_test_' + randomBytes(8).toString('hex')
  await admin.$executeRawUnsafe('CREATE DATABASE ' + name)
  let app
  t.after(async () => {
    await app?.close()
    await admin.$executeRawUnsafe('DROP DATABASE ' + name)
    await admin.$disconnect()
  })
  const url = new URL(process.env.DATABASE_URL)
  url.pathname = '/' + name
  Object.assign(process.env, {
    DATABASE_URL: url.href, NODE_ENV: 'test', OTP_PROVIDER: 'local',
    OTP_INBOX_PORT: '14009', AUTH_SECRET: randomBytes(32).toString('hex'),
    FILE_STORAGE_PROVIDER: 'disabled',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })
  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const base = await app.getUrl() + '/v1'
  const linked = '/me/linked-students'
  const history = id => '/students/' + id + '/attendance'
  const read = (path, user) => fetch(base + path, { headers: user?.headers })
  async function post(path, body) {
    const response = await fetch(base + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    assert.equal(response.status, 200)
    return response
  }

  async function signIn(suffix, role) {
    const phone = '+120255501' + suffix
    if (role !== 'STUDENT') {
      const phoneLookup = createHmac('sha256', process.env.AUTH_SECRET).update('local:phone:' + phone).digest('hex')
      await db.account.create({ data: { phoneLookup, verifiedAt: new Date(), grants: { create: { role } } } })
    }
    const { challengeId } = await (await post('/auth/challenges', { phone, role })).json()
    const inbox = await (await fetch('http://127.0.0.1:14009/')).text()
    const code = inbox.match(/<strong>([0-9]{6})<\/strong>/)?.[1]
    assert.ok(code)
    const verified = await post('/auth/verify', { challengeId, code })
    if (role === 'TEACHER') {
      const headers = { cookie: verified.headers.get('set-cookie').split(';')[0] }
      const session = await read('/me/session', { headers })
      assert.equal(session.status, 200)
      return { actor: await session.json(), headers }
    }
    const { token } = await verified.json()
    const actor = await app.get(IdentityService).authenticate(token)
    return { actor, headers: { authorization: 'Bearer ' + token } }
  }

  const guardian = await signIn(71, 'GUARDIAN')
  const other = await signIn(72, 'GUARDIAN')
  const student = await signIn(73, 'STUDENT')
  const accountId = student.actor.accountId
  const guardianId = guardian.actor.accountId
  const past = new Date(Date.now() - 86400000)
  const future = new Date(Date.now() + 86400000)
  const profile = { fatherName: 'Fixture parent', level: 'CLASS_11' }
  await db.account.update({ where: { id: accountId }, data: { name: 'Fixture A' } })
  const a = await db.student.create({ data: { accountId, ...profile, proposedGuardianContact: Buffer.from('fixture') } })
  const b = await db.student.create({ data: { account: { create: { name: 'Fixture B' } }, ...profile } })
  const batch = await db.batch.create({ data: {
    name: 'Fixture', level: 'CLASS_11', medium: 'ENGLISH', startsOn: past, timeZone: 'Asia/Kolkata',
    defaultStartTime: new Date(Date.UTC(1970, 0, 1, 8)), defaultEndTime: new Date(Date.UTC(1970, 0, 1, 9)),
    defaultWeekdays: ['MON'],
  } })
  const enrollment = await db.enrollment.create({ data: { studentId: a.id, batchId: batch.id, selectedAt: past } })
  const enrollments = app.get(EnrollmentAccessService)
  const link = await db.guardianLink.create({ data: {
    studentId: a.id, guardianId, relation: 'OTHER', verifiedAt: future,
  } })

  await t.test('no access from a contact, future verification, swapped ID or wrong role', async () => {
    assert.equal((await read(linked)).status, 401)
    assert.equal((await read(linked, student)).status, 403)
    assert.deepEqual(await (await read(linked, guardian)).json(), { items: [] })
    assert.equal((await read(history(a.id), guardian)).status, 404)
    assert.equal((await read(history(b.id), student)).status, 404)
    assert.equal((await read(history(a.id), student)).status, 200)
  })

  await t.test('siblings, minimal fields, separate households and denied guardian writes', async () => {
    await db.guardianLink.update({ where: { id: link.id }, data: { verifiedAt: past } })
    await db.guardianLink.create({ data: { studentId: b.id, guardianId, relation: 'MOTHER', verifiedAt: past } })
    const response = await read(linked, guardian)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.deepEqual(await response.json(), { items: [
      { studentId: a.id, name: 'Fixture A', classLevel: '11th', relation: 'OTHER' },
      { studentId: b.id, name: 'Fixture B', classLevel: '11th', relation: 'MOTHER' },
    ].sort((x, y) => x.studentId.localeCompare(y.studentId)) })
    assert.deepEqual(await (await read(linked + '?guardianId=' + guardianId, other)).json(), { items: [] })
    assert.equal((await read(history(a.id), other)).status, 404)
    assert.equal((await read(history(a.id), guardian)).status, 200)
    for (const purpose of ['ATTENDANCE', 'SUBMISSION']) {
      const res = await fetch(base + '/assets?purpose=' + purpose, { method: 'POST', headers: guardian.headers })
      assert.equal(res.status, 403)
    }
    assert.equal((await fetch(base + linked, { method: 'POST', headers: guardian.headers })).status, 404)
  })

  await t.test('pending, withdrawn, upcoming, active and expired membership boundaries', async () => {
    const at = new Date()
    const check = async (startsAt, endsAt, closedAt, active) => {
      await db.enrollment.update({ where: { id: enrollment.id }, data: { startsAt, endsAt, closedAt } })
      assert.equal(await enrollments.hasActiveEnrollment(student.actor, at), active)
      assert.deepEqual(await enrollments.getActiveBatchIds(student.actor, at), active ? [batch.id] : [])
      const request = enrollments.assertEnrollment(student.actor, batch.id, at)
      if (active) assert.equal((await request).id, enrollment.id)
      else await assert.rejects(request, err => err.getStatus() === 403)
    }
    await check(null, null, null, false)
    await check(null, null, at, false)
    await check(future, null, null, false)
    await check(at, future, null, true)
    await assert.rejects(enrollments.assertEnrollment(guardian.actor, batch.id), err => err.getStatus() === 403)
    await assert.rejects(enrollments.assertEnrollment(student.actor, crypto.randomUUID()), err => err.getStatus() === 403)
    await check(past, at, null, false)
    // History remains readable for a linked guardian after the enrollment ends.
    assert.equal((await read(history(a.id) + '?batchId=' + batch.id, guardian)).status, 200)
    await assert.rejects(app.get(StaffAccessService).assertCanAccessBatch(student.actor, batch.id),
      err => err.getStatus() === 403)
  })

  await t.test('teacher scope follows the current assignment across services', async () => {
    const teacher = await signIn(74, 'TEACHER')
    const assignment = await db.teachingAssignment.create({
      data: { teacherId: teacher.actor.accountId, batchId: batch.id, grantedAt: future },
    })
    const paths = ['sessions', 'roster'].map(path => '/staff/batches/' + batch.id + '/' + path)
    async function check(status) {
      for (const path of paths) assert.equal((await read(path, teacher)).status, status)
    }
    assert.equal((await read(linked, teacher)).status, 403)
    await check(403)
    await db.teachingAssignment.update({ where: { id: assignment.id }, data: { grantedAt: past } })
    await check(200)
    await db.teachingAssignment.update({ where: { id: assignment.id }, data: { revokedAt: new Date() } })
    await check(403)
  })

  await t.test('same session reflects link and grant revocation immediately', async () => {
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    assert.deepEqual((await (await read(linked, guardian)).json()).items.map(row => row.studentId), [b.id])
    assert.equal((await read(history(a.id), guardian)).status, 404)
    assert.equal((await read(history(b.id), guardian)).status, 200)
    await db.roleGrant.update({ where: { id: guardian.actor.grantId }, data: { revokedAt: new Date() } })
    assert.equal((await read(linked, guardian)).status, 401)
  })
})
