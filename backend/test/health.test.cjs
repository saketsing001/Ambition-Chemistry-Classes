const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createApp } = require('../dist/app')
const contract = require('../contracts/openapi.json')

test('public health response matches contract without a database', async t => {
  const app = await createApp()
  t.after(() => app.close())
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl() + contract.servers[0].url
  const response = await fetch(base + '/health')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(),
    contract.paths['/health'].get.responses[200].content['application/json'].example)
  assert.equal((await fetch(base + '/health', { method: 'POST' })).status, 404)
})
