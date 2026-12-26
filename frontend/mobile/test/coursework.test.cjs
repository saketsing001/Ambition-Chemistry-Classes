const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  errorText,
  fetchAuthorizedAsset,
  listAssignments,
  listEnrolledBatches,
  listMaterials,
  listNotices,
  markNoticeRead,
  noticeCategory,
  noticeDestination,
  submitHomework,
} = require('../src/courseworkData.ts')
const { createSessionClient, refreshCoursework, refreshNotices } = require('../src/queryClient.ts')

const session = { role: 'STUDENT', studentId: 'student-1', token: 'tok-fixture' }
const signal = new AbortController().signal

test('notice categories and authorized destinations exclude deferred payment/exam flows', () => {
  assert.equal(noticeCategory('ATTENDANCE_ABSENT'), 'attendance')
  assert.equal(noticeCategory('ASSIGNMENT_PUBLISHED'), 'academic')
  assert.equal(noticeCategory('ANNOUNCEMENT_PUBLISHED'), 'academic')
  assert.equal(noticeCategory('SESSION_RESCHEDULED'), 'academic')
  assert.equal(noticeCategory('SESSION_CANCELLED'), 'academic')
  assert.equal(noticeCategory('PAYMENT_SUCCEEDED'), 'other')

  assert.equal(noticeDestination('ATTENDANCE_ABSENT'), '/attendance')
  assert.equal(noticeDestination('ASSIGNMENT_PUBLISHED'), '/assignments')
  assert.equal(noticeDestination('SESSION_RESCHEDULED'), '/schedule')
  assert.equal(noticeDestination('SESSION_CANCELLED'), '/schedule')
  assert.equal(noticeDestination('ANNOUNCEMENT_PUBLISHED'), null)
  assert.equal(noticeDestination('PAYMENT_SUCCEEDED'), null)
})

test('non-student or aborted requests never reach the API', async t => {
  const fn = t.mock.method(global, 'fetch', () => { throw Error('unexpected') })
  const guardian = { ...session, role: 'GUARDIAN' }
  await assert.rejects(listNotices(guardian, signal), /STUDENT_SESSION_REQUIRED/)
  await assert.rejects(listMaterials(guardian, signal, 'b1'), /STUDENT_SESSION_REQUIRED/)
  await assert.rejects(listAssignments(guardian, signal, 'b1'), /STUDENT_SESSION_REQUIRED/)
  await assert.rejects(submitHomework(guardian, signal, 'a1', 'asset1', 'idem-0001'), /STUDENT_SESSION_REQUIRED/)
  await assert.rejects(fetchAuthorizedAsset(guardian, signal, 'asset1'), /STUDENT_SESSION_REQUIRED/)
  await assert.rejects(listNotices(session, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(fn.mock.callCount(), 0)
})

test('notices list, cursor pagination and markNoticeRead use bearer auth and stable headers', async t => {
  const calls = []
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push({ url: String(url), method: init.method, headers: init.headers })
    if (String(url).includes('/read')) return Response.json({ id: 'n1', readAt: '2026-12-26T07:00:00.000Z' })
    return Response.json({ items: [{ id: 'n1', kind: 'ASSIGNMENT_PUBLISHED' }], nextCursor: null })
  })
  const page = await listNotices(session, signal, { limit: 10, unreadOnly: true, cursor: 'abc+' })
  assert.equal(page.items.length, 1)
  assert.match(calls[0].url, /\/me\/notices\?limit=10&unreadOnly=true&cursor=abc%2B$/)
  assert.equal(calls[0].headers.Authorization, 'Bearer tok-fixture')

  const read = await markNoticeRead(session, signal, 'n1')
  assert.equal(calls[1].method, 'PUT')
  assert.match(calls[1].url, /\/me\/notices\/n1\/read$/)
  assert.equal(read.readAt, '2026-12-26T07:00:00.000Z')
})

test('enrolled batches deduplicate sessions, and submitHomework preserves Idempotency-Key across retry', async t => {
  const sent = []
  t.mock.method(global, 'fetch', async (url, init) => {
    sent.push({ url: String(url), headers: init.headers, body: init.body })
    if (String(url).includes('/me/sessions?')) {
      assert.match(String(url), /includeCancelled=true/)
      assert.match(String(url), /from=/)
      return Response.json({
        items: [
          { batchId: 'b1', batchName: 'Morning', classLevel: '12th' },
          { batchId: 'b1', batchName: 'Morning', classLevel: '12th' },
          { batchId: 'b2', batchName: 'Evening', classLevel: '12th' },
        ],
      })
    }
    if (sent.length === 2) return new Response(JSON.stringify({ error: { code: 'ASSIGNMENT_DEADLINE_PASSED' } }), { status: 409 })
    return Response.json({ assignmentId: 'a1', status: 'SUBMITTED' })
  })
  const batches = await listEnrolledBatches(session, signal)
  assert.deepEqual(batches.map(b => b.batchId), ['b1', 'b2'])

  await assert.rejects(submitHomework(session, signal, 'a1', 'asset1', 'short'), /IDEMPOTENCY_KEY_REQUIRED/)
  await assert.rejects(submitHomework(session, signal, 'a1', 'asset1', 'idem-sub-0001'), /ASSIGNMENT_DEADLINE_PASSED/)
  const ok = await submitHomework(session, signal, 'a1', 'asset1', 'idem-sub-0001')
  assert.equal(ok.status, 'SUBMITTED')
  assert.equal(sent[1].headers['Idempotency-Key'], 'idem-sub-0001')
  assert.equal(sent[2].headers['Idempotency-Key'], 'idem-sub-0001')
})

test('fetchAuthorizedAsset sends bearer header and surfaces 404/401 safely', async t => {
  let status = 200
  t.mock.method(global, 'fetch', async (_url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer tok-fixture')
    assert.equal(init.credentials, 'omit')
    if (status === 404) return new Response(JSON.stringify({ error: { code: 'ASSET_NOT_FOUND' } }), { status: 404 })
    if (status === 401) return new Response(null, { status: 401 })
    return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { headers: { 'content-type': 'application/pdf' } })
  })
  const ok = await fetchAuthorizedAsset(session, signal, 'asset-1')
  assert.equal(ok.contentType, 'application/pdf')
  assert.equal(ok.bytes.byteLength, 4)
  status = 404
  await assert.rejects(fetchAuthorizedAsset(session, signal, 'asset-1'), /ASSET_NOT_FOUND/)
  status = 401
  await assert.rejects(fetchAuthorizedAsset(session, signal, 'asset-1'), /SESSION/)
  assert.match(errorText(new Error('ASSIGNMENT_DEADLINE_PASSED'), 'x'), /deadline/i)
  assert.match(errorText(new Error('IDEMPOTENCY_CONFLICT'), 'x'), /conflict/i)
  assert.match(errorText(new Error('WRONG_FILE_PURPOSE'), 'x'), /cannot be used/i)
  assert.match(errorText(new Error('INVALID_CURSOR'), 'x'), /refresh/i)
})

test('refreshNotices and refreshCoursework invalidate exact TanStack Query scopes', async () => {
  const client = createSessionClient()
  for (const key of ['notices', 'home', 'assignments', 'assignment', 'materials', 'progress', 'schedule']) {
    client.setQueryData([key, 's1'], 1)
  }
  await refreshNotices(client)
  assert.equal(client.getQueryState(['notices', 's1']).isInvalidated, true)
  assert.equal(client.getQueryState(['home', 's1']).isInvalidated, true)
  assert.equal(client.getQueryState(['schedule', 's1']).isInvalidated, false)

  await refreshCoursework(client)
  for (const key of ['assignments', 'assignment', 'materials', 'progress', 'home']) {
    assert.equal(client.getQueryState([key, 's1']).isInvalidated, true)
  }
  assert.equal(client.getQueryState(['schedule', 's1']).isInvalidated, false)
})
