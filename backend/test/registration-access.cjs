const assert = require('node:assert/strict')
const { paths } = require('../contracts/openapi.json')

// Proposed #8 and #9 routes. Never treat a missing route as evidence of authorization.
module.exports = async function access(t, { base, db, loginGranted, auth, batchId, studentId, otherId }) {
  const get = (path, headers) => fetch(base + path, { headers })
  const ids = async response => {
    assert.equal(response.status, 200)
    const body = await response.json()
    const rows = Array.isArray(body) ? body : body.items
    assert.ok(Array.isArray(rows), 'Check list envelope against the published contract')
    return rows.map(row => row.studentId ?? row.id)
  }
  const missing = (response, path) => response.status === 404 && !paths[path]?.get

  await t.test('directory includes a pending student and roster counts only enrolled students', async t => {
    const admin = await loginGranted(64, 'ADMIN')
    const directory = await get('/staff/students', admin.headers)
    if (missing(directory, '/staff/students')) return t.skip('Awaiting directory API #8')
    const students = await ids(directory)
    assert.ok(students.includes(studentId))
    assert.ok(students.includes(otherId))
    const path = '/staff/batches/' + batchId + '/roster'
    const roster = await get(path, admin.headers)
    if (missing(roster, '/staff/batches/{id}/roster')) return t.skip('Awaiting roster API #8')
    assert.deepEqual(await ids(roster.clone()), [otherId])
    assert.equal((await roster.json()).total, 1)
    for (const route of ['/staff/students', path]) assert.equal((await get(route, auth)).status, 403)
  })

  await t.test('guardian sees only the linked student and loses access on revocation', async t => {
    const guardian = await loginGranted(65, 'GUARDIAN')
    const unrelated = await loginGranted(66, 'GUARDIAN')
    const path = '/me/linked-students'
    const linked = user => get(path, user.headers)
    const before = await linked(guardian)
    if (missing(before, path)) return t.skip('Awaiting guardian API #9')
    assert.deepEqual(await ids(before), [])
    const link = await db.guardianLink.create({ data: {
      studentId: otherId, guardianId: guardian.id, relation: 'UNSPECIFIED', verifiedAt: new Date(),
    } })
    assert.deepEqual(await ids(await linked(guardian)), [otherId])
    assert.deepEqual(await ids(await linked(unrelated)), [])
    assert.equal((await get(path, auth)).status, 403)
    await db.guardianLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } })
    assert.deepEqual(await ids(await linked(guardian)), [])
  })
}
