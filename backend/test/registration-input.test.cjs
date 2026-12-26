const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseRegistration, parseRegistrationKey } = require('../dist/modules/students/dto/register-student.dto')
const contract = require('../contracts/openapi.json')
const registration = contract.paths['/students'].post
const example = registration.requestBody.content['application/json'].example

function rejectsInput(parse, value) {
  assert.throws(() => parse(value), error => {
    assert.equal(error.getStatus(), 400)
    assert.deepEqual(error.getResponse(), registration.responses[400].content['application/json'].example)
    return true
  })
}

test('registration accepts the published example, each class and trimmed Unicode names', () => {
  assert.deepEqual(parseRegistration(example), example)
  for (const classLevel of contract.components.schemas.StudentRegistration.properties.classLevel.enum) {
    const input = { ...example, name: '  उदाहरण छात्र  ', fatherName: '𐐀'.repeat(120), classLevel }
    assert.deepEqual(parseRegistration(input), { ...input, name: 'उदाहरण छात्र' })
  }
})

test('registration accepts only the four required own fields', () => {
  for (const body of [null, undefined, 1, '', [], [example], Object.create(example)]) {
    rejectsInput(parseRegistration, body)
  }
  for (const field of Object.keys(example)) {
    const body = { ...example }
    delete body[field]
    rejectsInput(parseRegistration, body)
    for (const value of [null, 1, true, [], {}, '', '  ']) {
      rejectsInput(parseRegistration, { ...example, [field]: value })
    }
  }
  for (const field of ['accountId', 'studentId', 'guardianId', 'role', 'verifiedAt', 'enrolled', '__proto__']) {
    rejectsInput(parseRegistration, { ...example, [field]: 'unexpected' })
  }
})

test('registration rejects malformed names, class labels and international numbers without echoing input', () => {
  for (const field of ['name', 'fatherName']) {
    for (const value of ['a'.repeat(121), 'a\0b', 'a\nb', '\ud800']) {
      rejectsInput(parseRegistration, { ...example, [field]: value })
    }
  }
  for (const classLevel of ['10th', 'CLASS_11', 'dropper', 'constructor']) {
    rejectsInput(parseRegistration, { ...example, classLevel })
  }
  for (const guardianMobile of ['12345678', '+01234567', '+1234567', '+1234567890123456', '+1234 5678', '+1234567a']) {
    rejectsInput(parseRegistration, { ...example, guardianMobile })
  }
})

test('registration requires one nonblank idempotency key of at most 128 characters', () => {
  for (const key of ['x', 'x'.repeat(128)]) assert.equal(parseRegistrationKey(key), key)
  for (const key of [undefined, null, [], 42, '', ' ', 'x'.repeat(129)]) rejectsInput(parseRegistrationKey, key)
})
