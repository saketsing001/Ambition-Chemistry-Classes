const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, createHmac } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { AuthConfig, OtpProvider } = require('../dist/modules/identity/delivery')
const { AuthGuard } = require('../dist/modules/identity/identity.module')
const { IdentityService } = require('../dist/modules/identity/identity.service')

test('identity HTTP integration on disposable local PostgreSQL', async t => {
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
    OTP_INBOX_PORT: '14001', AUTH_SECRET: randomBytes(32).toString('hex'),
    STUDENT_CONTACT_KEY: randomBytes(32).toString('hex'),
    OTP_RESEND_SECONDS: '2', OTP_MAX_ATTEMPTS: '3', OTP_EXPIRY_SECONDS: '300',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })
  process.env.NODE_ENV = 'production'
  assert.throws(() => new AuthConfig().provider())
  process.env.NODE_ENV = 'test'
  const withFiles = require('node:fs').existsSync(join(__dirname, '../src/modules/files/files.module.ts'))
  if (withFiles) {
    const storage = await mkdtemp(join(tmpdir(), 'ambition-registration-'))
    t.after(() => rm(storage, { recursive: true, force: true }))
    Object.assign(process.env, { FILE_STORAGE_PROVIDER: 'local', LOCAL_STORAGE_DIR: storage })
  }
  let db, base
  async function startServer() {
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    db = app.get(PrismaService)
    base = await app.getUrl() + '/v1'
  }
  await startServer()
  const inbox = 'http://127.0.0.1:14001/'
  const phone = n => '+120255501' + n
  const post = (path, body, headers = {}) => fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  })
  const send = (n, role = 'STUDENT') => post('/auth/challenges', { phone: phone(n), role })
  const verify = body => post('/auth/verify', body)
  const session = headers => fetch(base + '/me/session', { headers })
  const bearer = token => ({ authorization: 'Bearer ' + token })
  async function challenge(n, role) {
    const response = await send(n, role)
    assert.equal(response.status, 200)
    const data = await response.json()
    assert.deepEqual(Object.keys(data).sort(), ['challengeId', 'expiresAt'])
    const mail = await fetch(inbox)
    assert.equal(mail.headers.get('cache-control'), 'no-store')
    const code = (await mail.text()).match(new RegExp('Ending 01' + n + ' &mdash; <strong>([0-9]{6})'))?.[1]
    assert.ok(code)
    return { challengeId: data.challengeId, code }
  }

  await t.test('health, invalid inputs, no unsigned access, isolated mailbox', async () => {
    assert.equal((await fetch(base + '/health')).status, 200)
    assert.equal((await session({})).status, 401)
    assert.equal((await post('/auth/logout', {})).status, 401)
    assert.equal((await post('/auth/challenges', { phone: phone(10), role: 'STUDENT', admin: true })).status, 400)
    assert.equal((await verify({})).status, 400)
    assert.equal((await fetch(inbox, { headers: { origin: 'https://example.invalid' } })).status, 403)
  })
  await t.test('parallel verification issues one pending student session, logout revokes it', async () => {
    const body = await challenge(10)
    assert.equal((await send(10)).status, 429)
    const results = await Promise.all([verify(body), verify(body)])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 401])
    const { token } = await results.find(r => r.ok).json()
    const user = await (await session(bearer(token))).json()
    assert.equal(user.role, 'STUDENT')
    assert.equal(user.registrationStatus, 'PENDING')
    const guard = new AuthGuard(app.get(IdentityService), { getAllAndOverride: () => ['ADMIN'] })
    await assert.rejects(guard.canActivate({
      switchToHttp: () => ({ getRequest: () => ({ headers: bearer(token) }) }),
      getClass: () => Object, getHandler: () => Object,
    }), error => error.getStatus() === 403)
    assert.equal(await db.enrollment.count(), 0)
    assert.equal((await post('/auth/logout', {}, bearer(token))).status, 204)
    assert.equal((await session(bearer(token))).status, 401)
  })
  await t.test('wrong attempts persist, lockout and expired challenges deny correct codes', async () => {
    const body = await challenge(11)
    const wrong = { ...body, code: String((Number(body.code) + 1) % 1000000).padStart(6, '0') }
    for (let i = 0; i < 3; i++) assert.equal((await verify(wrong)).status, 401)
    assert.equal((await verify(body)).status, 401)
    const expired = await challenge(12)
    await db.challenge.update({ where: { id: expired.challengeId },
      data: { createdAt: new Date(Date.now()-60000), expiresAt: new Date(Date.now()-1000) } })
    assert.equal((await verify(expired)).status, 401)
  })
  await t.test('no privileged self-provisioning', async () => {
    for (const [i, role] of ['TEACHER','GUARDIAN','ADMIN'].entries())
      assert.equal((await verify(await challenge(20+i, role))).status, 401)
    assert.equal(await db.account.count(), 1)
  })
  await t.test('existing grants, secure web cookie, expiry and revoked roles', async () => {
    for (const [i, role] of ['TEACHER','GUARDIAN','ADMIN'].entries()) {
      const n = 30+i
      const phoneLookup = createHmac('sha256', process.env.AUTH_SECRET).update('local:phone:' + phone(n)).digest('hex')
      const user = await db.account.create({ data: { phoneLookup, verifiedAt: new Date(), grants: { create: { role } } } })
      const result = await verify(await challenge(n, role))
      assert.equal(result.status, 200)
      const { token } = await result.json()
      const cookie = result.headers.get('set-cookie')
      if (role !== 'GUARDIAN') {
        assert.ok(!token && cookie.includes('HttpOnly; Secure; SameSite=Strict'))
      }
      const headers = token ? bearer(token) : { cookie: cookie.split(';')[0] }
      assert.equal((await (await session(headers)).json()).role, role)
      assert.equal((await post('/students', {}, headers)).status, 403)
      assert.equal((await fetch(base + '/me/student', { headers })).status, 403)
      assert.equal((await post('/me/selections', {}, headers)).status, 403)
      assert.equal((await fetch(base + '/me/selections', { headers })).status, 403)
      if (i === 0) await db.roleGrant.updateMany({ where: { accountId: user.id }, data: { revokedAt: new Date() } })
      if (i === 1) await db.authSession.updateMany({ where: { accountId: user.id },
        data: { createdAt: new Date(Date.now()-60000), expiresAt: new Date(Date.now()-1000) } })
      if (i === 2) assert.equal((await post('/auth/logout', {}, headers)).status, 204)
      assert.equal((await session(headers)).status, 401)
    }
  })
  await t.test('resending invalidates the previous code', async () => {
    const first = await challenge(40)
    await db.challenge.update({ where: { id: first.challengeId }, data: { createdAt: new Date(Date.now()-3000) } })
    const second = await challenge(40)
    assert.equal((await verify(first)).status, 401)
    assert.equal((await verify(second)).status, 200)
  })
  await t.test('failed delivery invalidates the challenge without exposing provider errors', async () => {
    const provider = app.get(OtpProvider)
    const original = provider.send
    let id
    provider.send = async message => { id = message.id; throw Error('simulated outage') }
    try {
      const response = await send(41)
      assert.equal(response.status, 503)
      assert.equal((await response.json()).error.code, 'AUTH_UNAVAILABLE')
      assert.ok((await db.challenge.findUnique({ where: { id } })).invalidatedAt)
    } finally { provider.send = original }
  })
  // Keep the earlier OTP abuse cases out of the student journey's per-IP rate window.
  await app.close()
  await startServer()
  const login = async n => {
    const response = await verify(await challenge(n))
    assert.equal(response.status, 200)
    return bearer((await response.json()).token)
  }
  await t.test('student registration with verified sessions', async t => {
    const loginGuardian = async n => {
      const phoneLookup = createHmac('sha256', process.env.AUTH_SECRET).update('local:phone:' + phone(n)).digest('hex')
      const { id } = await db.account.create({ data: {
        phoneLookup, verifiedAt: new Date(), grants: { create: { role: 'GUARDIAN' } },
      } })
      const response = await verify(await challenge(n, 'GUARDIAN'))
      assert.equal(response.status, 200)
      return { id, headers: bearer((await response.json()).token) }
    }
    await require('./registration-http.cjs')(t, { base, db, login, loginGuardian, post, session })
  })
  await t.test('pending batch selections', async t => {
    const loginGranted = async (n, role) => {
      const phoneLookup = createHmac('sha256', process.env.AUTH_SECRET).update('local:phone:' + phone(n)).digest('hex')
      const { id } = await db.account.create({ data: {
        phoneLookup, verifiedAt: new Date(), grants: { create: { role } },
      } })
      const response = await verify(await challenge(n, role))
      assert.equal(response.status, 200)
      const headers = role === 'GUARDIAN' ? bearer((await response.json()).token)
        : { cookie: response.headers.get('set-cookie').split(';')[0] }
      return { id, headers }
    }
    await require('./selections-http.cjs')(t, { base, db, login, post, loginGranted, withFiles })
  })
  await t.test('HTTPS adapter handles success and provider failure using mocked fetch only', async t => {
    process.env.OTP_PROVIDER = 'sms'
    process.env.SMS_GATEWAY_URL = 'https://gateway.invalid/send'
    process.env.SMS_API_KEY = randomBytes(32).toString('hex')
    const adapter = new AuthConfig().provider()
    const send = t.mock.method(globalThis, 'fetch', async (_url, init) => {
      assert.ok(init.headers.authorization === 'Bearer ' + process.env.SMS_API_KEY)
      assert.equal(init.redirect, 'error')
      return new Response(null, { status: 202 })
    })
    const delivery = { phone: phone(42), id: crypto.randomUUID(), expiresAt: new Date(), code: 'mock' }
    await adapter.send(delivery)
    send.mock.mockImplementation(async () => new Response(null, { status: 503 }))
    await assert.rejects(adapter.send(delivery), /Delivery failed/)
  })
})
