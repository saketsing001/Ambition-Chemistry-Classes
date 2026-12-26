const assert = require('node:assert/strict')
const { randomBytes, createHmac } = require('node:crypto')
const { execFileSync } = require('node:child_process')
require('../prisma/local.cjs')
const { createApp } = require('../dist/app')
const { PrismaService } = require('../dist/database/prisma.service')
const { IdentityService } = require('../dist/modules/identity/identity.service')

async function startTestApi(t, { port, storageDir }) {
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
    OTP_INBOX_PORT: String(port), AUTH_SECRET: randomBytes(32).toString('hex'),
    FILE_STORAGE_PROVIDER: storageDir ? 'local' : 'disabled', LOCAL_STORAGE_DIR: storageDir || '',
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'ignore' })
  app = await createApp()
  await app.listen(0, '127.0.0.1')
  const db = app.get(PrismaService)
  const base = await app.getUrl() + '/v1'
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
    const inbox = await (await fetch('http://127.0.0.1:' + port + '/')).text()
    const code = inbox.match(/<strong>([0-9]{6})<\/strong>/)?.[1]
    assert.ok(code)
    const verified = await post('/auth/verify', { challengeId, code })
    if (role === 'TEACHER' || role === 'ADMIN') {
      const headers = { cookie: verified.headers.get('set-cookie').split(';')[0] }
      const session = await read('/me/session', { headers })
      assert.equal(session.status, 200)
      return { actor: await session.json(), headers }
    }
    const { token } = await verified.json()
    const actor = await app.get(IdentityService).authenticate(token)
    return { actor, headers: { authorization: 'Bearer ' + token } }
  }

  return { app, base, db, read, signIn }
}

module.exports = { startTestApi }
