const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadHome } = require('../src/homeData.ts')
const { tabs, titles } = require('../src/navigation.ts')
const session = { role: 'STUDENT', studentId: 'student', token: 'fixture' }

const noRecords = {
  attendance: { eligible: 0, present: 0, percentage: null },
  homework: { eligible: 0, completed: 0, percentage: null },
}
function payload(url, metrics = noRecords) {
  return { studentId: session.studentId, batchId: null, period: Object.fromEntries(new URL(url).searchParams), ...metrics }
}

test('student tabs keep the agreed order and shortcuts stay outside the tab bar', () => {
  assert.deepEqual(tabs.map(([path]) => path), ['/home','/academics','/progress','/fees','/profile'])
  assert.equal(titles['/attendance'], 'Attendance')
  assert.equal(titles['/notifications'], 'Notifications')
  assert.equal(titles['/fees'], undefined)
})

test('Home scopes requests and filters expired, cancelled and unrelated items', async t => {
  const signal = new AbortController().signal
  const progress = { ...noRecords, homework: { eligible: 1, completed: 0, percentage: 0 } }
  const lesson = offset => ({ startsAt: new Date(Date.now() + offset * 60000).toISOString(), id: offset })
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.signal, signal)
    assert.equal(options.headers.Authorization, 'Bearer fixture')
    const { pathname, searchParams } = new URL(url)
    if (pathname.endsWith('/me/sessions')) return Response.json({ items: [
      lesson(5), lesson(-1), { ...lesson(1), cancelledAt: 'cancelled' }, lesson(2),
    ] })
    if (pathname.endsWith('/me/notices')) return Response.json({ items: [
      { kind: 'ANNOUNCEMENT_PUBLISHED' }, { kind: 'ATTENDANCE_ABSENT' },
    ] })
    assert.ok(pathname.endsWith('/students/student/progress'))
    assert.equal(Date.parse(searchParams.get('until')) - Date.parse(searchParams.get('from')), 30 * 86400000)
    return Response.json(payload(url, progress))
  })
  const result = await loadHome(session, signal)
  assert.deepEqual(result.lessons.map(item => item.id), [2, 5])
  assert.deepEqual(result.progress, progress)
  assert.deepEqual(result.notices, [{ kind: 'ANNOUNCEMENT_PUBLISHED' }])
})

test('a guardian cannot start student requests', async t => {
  const fetch = t.mock.method(global, 'fetch', async () => Response.json({}))
  await assert.rejects(loadHome({ ...session, role: 'GUARDIAN' }), /Student session required/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('access denial rejects the entire read and a retry can return empty results', async t => {
  let denied = true
  t.mock.method(global, 'fetch', async url => url.includes('/progress?') && denied
    ? new Response(null, { status: 403 }) : Response.json(url.includes('/progress?') ? payload(url) : { items: [] }))
  await assert.rejects(loadHome(session), /403/)
  denied = false
  assert.deepEqual((await loadHome(session)).lessons, [])
})

test('detail screens return to their caller and switching tabs clears history', () => {
  const { navigate, previous } = require('../src/navigation.ts')
  const home = ['/home']
  for (const route of ['/attendance', '/notifications']) {
    assert.deepEqual(previous(navigate(home, route)), home)
  }
  const schedule = navigate(home, '/schedule')
  const detail = navigate(schedule, '/attendance')
  assert.deepEqual(previous(detail), schedule)
  assert.deepEqual(navigate(detail, '/progress'), ['/progress'])
  assert.deepEqual(previous(['/progress']), home)
})

test('no student data is returned after cancellation', async t => {
  const controller = new AbortController()
  controller.abort()
  t.mock.method(global, 'fetch', async (_, { signal }) => signal.throwIfAborted())
  await assert.rejects(loadHome(session, controller.signal), { name: 'AbortError' })
})

const { loadProgress } = require('../src/homeData.ts')

test('Progress requests a weighted server total and three adjacent 10-day windows', async t => {
  const windows = []
  const half = { attendance: { eligible: 2, present: 1, percentage: 50 },
    homework: { eligible: 2, completed: 1, percentage: 50 } }
  const empty = { attendance: { eligible: 0, present: 0, percentage: null },
    homework: { eligible: 0, completed: 0, percentage: null } }
  t.mock.method(global, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url)
    assert.ok(pathname.endsWith('/students/student/progress'))
    assert.equal(init.headers.Authorization, 'Bearer fixture')
    windows.push(['from', 'until'].map(k => Date.parse(searchParams.get(k))))
    return Response.json(payload(url, windows.length <= 2 ? half : empty))
  })
  const report = await loadProgress(session, new AbortController().signal)
  assert.deepEqual(report.total, half)
  assert.deepEqual(report.history.map(row => row.progress), [half, empty, empty])
  const [[start, end], ...periods] = windows
  const step = 10 * 86400000
  assert.equal(end - start, 3 * step)
  assert.deepEqual(periods, [0,1,2].map(i => [start + i * step, start + (i + 1) * step]))
})

test('denied or revoked progress never returns a partial report', async t => {
  let calls = 0
  t.mock.method(global, 'fetch', async url => ++calls === 1 ? Response.json(payload(url)) : new Response(null, { status: 403 }))
  await assert.rejects(loadProgress(session), /403/)
  await assert.rejects(loadProgress({ ...session, role: 'GUARDIAN' }), /Student session required/)
  assert.equal(calls, 4)
})

test('rejects mismatched scope, period and malformed metrics on totals or history', async t => {
  let corrupt
  t.mock.method(global, 'fetch', async url => Response.json(corrupt(payload(url))))
  for (const patch of [
    { studentId: 'other' }, { batchId: 'other' }, { period: {} }, { homework: null },
    { attendance: { eligible: 1, present: 2, percentage: 200 } },
    { attendance: { eligible: 0, present: 0, percentage: 0 } },
    { homework: { eligible: 1, completed: 0, percentage: null } },
  ]) {
    for (const at of [1, 3]) {
      let calls = 0
      corrupt = data => ++calls === at ? { ...data, ...patch } : data
      await assert.rejects(loadProgress(session), /Invalid progress response/)
    }
  }
})
