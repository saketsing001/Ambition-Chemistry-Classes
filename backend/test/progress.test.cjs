const { test } = require('node:test')
const assert = require('node:assert/strict')
const { studentProgress } = require('../src/modules/progress/progress.ts')

const period = { from: new Date(0), until: new Date(1000), asOf: new Date(2000), batchId: 'batch' }
const source = counts => ({
  async forStudent(...args) {
    assert.deepEqual(args, ['viewer', 'student', period])
    return counts
  },
})
const run = (attendance, homework) => studentProgress('viewer', 'student', period, attendance, homework)

test('both sources receive the same scope and period, with independent ratios', async () => {
  const result = await run(source({ eligible: 2, present: 1 }), source({ eligible: 2, completed: 1 }))
  assert.deepEqual(result.attendance, { eligible: 2, present: 1, absent: 1, percentage: 50 })
  assert.deepEqual(result.homework, { eligible: 2, completed: 1, percentage: 50 })
  const other = await run(source({ eligible: 3, present: 1 }), source({ eligible: 4, completed: 3 }))
  assert.equal(other.attendance.percentage, 33.33)
  assert.equal(other.homework.percentage, 75)
})

test('empty periods differ from zero achievement', async () => {
  const empty = await run(source({ eligible: 0, present: 0 }), source({ eligible: 0, completed: 0 }))
  assert.equal(empty.attendance.percentage, null)
  assert.equal(empty.homework.percentage, null)
  const partial = await run(source({ eligible: 2, present: 0 }), source({ eligible: 1, submitted: 1, completed: 0 }))
  assert.equal(partial.attendance.percentage, 0)
  assert.equal(partial.homework.percentage, 0)
})

test('authorization failures propagate without leaking partial results', async () => {
  const denied = { async forStudent() { throw new Error('denied') } }
  let called = false
  await assert.rejects(run(denied, { async forStudent() { called = true } }), /denied/)
  assert.equal(called, false)
  await assert.rejects(run(source({ eligible: 1, present: 1 }), denied), /denied/)
})

test('invalid counts cannot produce misleading percentages', async () => {
  await assert.rejects(run(source({ eligible: 1, present: 2 }), source({ eligible: 0, completed: 0 })), /Inconsistent/)
})
