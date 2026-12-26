const { test } = require('node:test')
const assert = require('node:assert/strict')
const { records, submit, day, period, progress } = require('../src/records.ts')
const viewer = { role: 'STUDENT', token: 'fixture', studentId: 'fixture' }
const signal = new AbortController().signal
const { createSessionClient, refreshAttendance } = require('../src/queryClient.ts')

test('separate session caches and check-in invalidation', async () => {
  const client = createSessionClient()
  const other = createSessionClient()
  for (const key of ['home', 'attendance', 'progress', 'schedule']) {
    client.setQueryData([key, 'fixture'], 1)
    assert.equal(other.getQueryData([key, 'fixture']), undefined)
  }
  await refreshAttendance(client)
  for (const key of ['home', 'attendance', 'progress', 'schedule']) {
    assert.equal(client.getQueryState([key, 'fixture']).isInvalidated, key !== 'schedule')
  }
  assert.equal(client.getDefaultOptions().mutations.retry, false)
  client.clear()
  assert.equal(client.getQueryCache().getAll().length, 0)
})

test('clearing a session aborts its in-flight reads', async () => {
  const client = createSessionClient()
  let aborted = false
  const read = client.fetchQuery({ queryKey: ['linked-students'], queryFn: ({ signal }) =>
    new Promise(resolve => signal.addEventListener('abort', () => { aborted = true; resolve([]) })) })
  client.clear()
  await assert.rejects(read)
  assert.equal(aborted, true)
})

test('IST calendar, leap month and exclusive end agree across devices', () => {
  assert.equal(day('2028-02-29T18:30:00Z'), '2028-03-01')
  assert.equal(period('2028-02'), 'from=2028-01-31T18:30:00.000Z&until=2028-02-29T18:30:00.000Z')
})
test('follow history cursors and use the same progress period', async t => {
  const urls = []
  t.mock.method(global, 'fetch', async url => {
    urls.push(url)
    return Response.json({ items: [urls.length], nextCursor: urls.length === 1 ? 'next+' : null })
  })
  assert.deepEqual(await records(viewer, '2028-02', signal), [1, 2])
  await progress(viewer, '2028-02', signal)
  assert.match(urls[1], /cursor=next%2B/)
  assert.ok(urls.every(url => url.includes(period('2028-02'))))
})
test('guardian and cancelled requests never send attendance', async t => {
  const fn = t.mock.method(global, 'fetch', () => { throw Error('unexpected') })
  await assert.rejects(submit({ ...viewer, role: 'GUARDIAN' }, signal, 'lesson', {}), /SESSION/)
  await assert.rejects(submit(viewer, AbortSignal.abort(), 'lesson', {}), /SESSION/)
  assert.equal(fn.mock.callCount(), 0)
})
test('only server-confirmed PRESENT counts as success on retry', async t => {
  const bodies = []
  t.mock.method(global, 'fetch', async (_, options) => {
    bodies.push(options.body)
    if (bodies.length === 1) throw Error('offline')
    return Response.json(bodies.length === 2 ? {} : { result: 'PRESENT', recordedAt: new Date().toISOString() })
  })
  const send = () => submit(viewer, signal, 'lesson', { assetId: 'fixture' })
  await assert.rejects(send(), /offline/)
  await assert.rejects(send(), /INVALID_RECEIPT/)
  await send()
  assert.equal(new Set(bodies).size, 1)
})
