export const SESSION_REQUEST_TIMEOUT_MS = 10_000

export class SessionRequestTimeoutError extends Error {
  constructor() {
    super('The staff session check timed out.')
    this.name = 'SessionRequestTimeoutError'
  }
}

export async function withSessionRequestTimeout<T>(
  request: (signal: AbortSignal) => Promise<T>,
  parentSignal?: AbortSignal,
  timeoutMs = SESSION_REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController()
  const abortFromParent = () => controller.abort(parentSignal?.reason)
  if (parentSignal?.aborted) abortFromParent()
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true })

  let timedOut = false
  const timeout = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    return await request(controller.signal)
  } catch (error) {
    if (timedOut) throw new SessionRequestTimeoutError()
    throw error
  } finally {
    clearTimeout(timeout)
    parentSignal?.removeEventListener('abort', abortFromParent)
  }
}
