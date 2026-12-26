import assert from 'node:assert/strict'
import test from 'node:test'
import { SessionRequestTimeoutError, withSessionRequestTimeout } from './session-request.ts'

test('session check timeout rejects instead of leaving the auth query pending', async () => {
  await assert.rejects(
    withSessionRequestTimeout(
      signal => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }),
      undefined,
      10,
    ),
    SessionRequestTimeoutError,
  )
})

test('query cancellation is forwarded and is not reported as a timeout', async () => {
  const parent = new AbortController()
  const pending = withSessionRequestTimeout(
    signal => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    }),
    parent.signal,
    1_000,
  )
  parent.abort()
  await assert.rejects(pending, error => error.name === 'AbortError')
})
