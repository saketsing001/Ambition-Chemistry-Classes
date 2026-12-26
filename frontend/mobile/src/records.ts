export type Viewer = { role: 'STUDENT' | 'GUARDIAN'; token: string; studentId: string }
export type Mark = {
  sessionId: string; batchName: string; startsAt: string; closedAt: string | null
  status: 'PRESENT' | 'ABSENT' | 'UNMARKED'
}
export type Summary = {
  attendance: { eligible: number; present: number; absent: number; percentage: number | null }
  homework: { eligible: number; completed: number; percentage: number | null }
}
const base = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'

export async function request<T>(token: string, signal: AbortSignal, path: string, body?: BodyInit, type = 'application/json'): Promise<T> {
  if (!token || signal.aborted) throw Error('SESSION')
  const response = await fetch(base + path, {
    signal, credentials: 'omit', method: body ? 'POST' : 'GET', body,
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': type } : {}) },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw Error(response.status === 401 ? 'SESSION' : data?.error?.code || String(response.status))
  }
  return response.json()
}

// Institute calendar days in Asia/Kolkata, independent of the device time zone.
export function day(value: string | number) {
  return new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10)
}
export function monthStart(month: string, offset = 0) {
  const [year, m] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m - 1 + offset, 1) - 330 * 60000)
}
export function period(month: string) {
  return 'from=' + monthStart(month).toISOString() + '&until=' + monthStart(month, 1).toISOString()
}
export function progress(viewer: Viewer, month: string, signal: AbortSignal) {
  return request<Summary>(viewer.token, signal, '/students/' + viewer.studentId + '/progress?' + period(month))
}
export async function records(viewer: Viewer, month: string, signal: AbortSignal) {
  const items: Mark[] = []
  let cursor: string | null = null
  do {
    const page: { items: Mark[]; nextCursor: string | null } = await request(viewer.token, signal,
      '/students/' + viewer.studentId + '/attendance?limit=100&' + period(month) +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
    items.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return items
}
export type Evidence = { assetId: string; captureId: string; latitude: number; longitude: number; accuracyMeters: number }
export async function submit(viewer: Viewer, signal: AbortSignal, sessionId: string, evidence: Evidence) {
  if (viewer.role !== 'STUDENT') throw Error('SESSION')
  const receipt = await request<{ result: string; recordedAt: string }>(viewer.token, signal,
    '/sessions/' + sessionId + '/attendance', JSON.stringify(evidence))
  if (receipt.result !== 'PRESENT' || !receipt.recordedAt) throw Error('INVALID_RECEIPT')
}
