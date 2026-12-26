const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadHome } = require('../src/homeData.ts')
const { tabs, titles } = require('../src/navigation.ts')
const session = { role: 'STUDENT', studentId: 'student', token: 'fixture' }

test('student tabs keep the agreed order and shortcuts stay outside the tab bar', () => {
  assert.deepEqual(tabs.map(([path]) => path), ['/home','/academics','/progress','/fees','/profile'])
  assert.equal(titles['/attendance'], 'Attendance')
  assert.equal(titles['/notifications'], 'Notifications')
  assert.equal(titles['/fees'], undefined)
})

test('Home scopes requests and filters expired, cancelled and unrelated items', async t => {
  const signal = new AbortController().signal
  const progress = { attendance: { percentage: null }, homework: { percentage: 0 } }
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
    return Response.json(progress)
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
    ? new Response(null, { status: 403 }) : Response.json({ items: [] }))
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
