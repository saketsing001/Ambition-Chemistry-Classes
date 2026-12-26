import type { StudentSession } from './homeData'
import type { Route } from './navigation'

export type NoticeKind =
  | 'ATTENDANCE_ABSENT'
  | 'ANNOUNCEMENT_PUBLISHED'
  | 'ASSIGNMENT_PUBLISHED'
  | 'SESSION_RESCHEDULED'
  | 'SESSION_CANCELLED'

export type NoticeItem = {
  id: string
  kind: NoticeKind | string
  title: string
  summary: string
  sourceRef: string
  createdAt: string
  readAt: string | null
}

export type NoticePage = { items: NoticeItem[]; nextCursor: string | null }

export type BatchRef = { batchId: string; batchName: string; classLevel: string }

export type MaterialItem = {
  id: string
  batchId: string
  title: string
  assetId: string
  publishedAt: string
}

export type SubmissionStatus = 'PENDING' | 'SUBMITTED' | 'COMPLETED'

export type AssignmentItem = {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string
  dueAt: string
  submissionStatus?: SubmissionStatus
}

export type AssignmentDetail = {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string | null
  dueAt: string
  submission?: {
    status: SubmissionStatus
    assetId: string | null
    submittedAt: string | null
    completedAt: string | null
  }
}

export type SubmissionRecord = {
  assignmentId: string
  enrollmentId: string
  studentId: string
  assetId: string
  status: 'SUBMITTED' | 'COMPLETED'
  submittedAt: string
  completedAt: string | null
  reviewerId: string | null
}

const base = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'

function assertStudent(session: StudentSession, signal?: AbortSignal) {
  if (session.role !== 'STUDENT' || !session.token || !session.studentId) {
    throw Error('STUDENT_SESSION_REQUIRED')
  }
  if (signal?.aborted) {
    throw signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' })
  }
}

async function apiJson<T>(
  session: StudentSession,
  signal: AbortSignal,
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  assertStudent(session, signal)
  const headers: Record<string, string> = {
    Authorization: 'Bearer ' + session.token,
  }
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey
  const response = await fetch(base + path, {
    method: init.method ?? 'GET',
    signal,
    credentials: 'omit',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw Error(response.status === 401 ? 'SESSION' : data?.error?.code || String(response.status))
  }
  return response.json()
}

export function noticeCategory(kind: string): 'academic' | 'attendance' | 'other' {
  if (kind === 'ATTENDANCE_ABSENT') return 'attendance'
  if (
    kind === 'ASSIGNMENT_PUBLISHED' ||
    kind === 'ANNOUNCEMENT_PUBLISHED' ||
    kind === 'SESSION_RESCHEDULED' ||
    kind === 'SESSION_CANCELLED'
  ) {
    return 'academic'
  }
  return 'other'
}

export function noticeDestination(kind: string): Route | null {
  switch (kind) {
    case 'ATTENDANCE_ABSENT':
      return '/attendance'
    case 'ASSIGNMENT_PUBLISHED':
      return '/assignments'
    case 'SESSION_RESCHEDULED':
    case 'SESSION_CANCELLED':
      return '/schedule'
    default:
      return null
  }
}

export function listNotices(
  session: StudentSession,
  signal: AbortSignal,
  opts: { cursor?: string | null; limit?: number; unreadOnly?: boolean } = {},
): Promise<NoticePage> {
  const params = new URLSearchParams()
  if (opts.limit) params.set('limit', String(opts.limit))
  if (opts.unreadOnly) params.set('unreadOnly', 'true')
  if (opts.cursor) params.set('cursor', opts.cursor)
  const qs = params.toString()
  return apiJson<NoticePage>(session, signal, '/me/notices' + (qs ? '?' + qs : ''))
}

export function markNoticeRead(
  session: StudentSession,
  signal: AbortSignal,
  noticeId: string,
): Promise<{ id: string; readAt: string }> {
  return apiJson<{ id: string; readAt: string }>(
    session,
    signal,
    '/me/notices/' + encodeURIComponent(noticeId) + '/read',
    { method: 'PUT' },
  )
}

export async function listEnrolledBatches(
  session: StudentSession,
  signal: AbortSignal,
): Promise<BatchRef[]> {
  // Pass an explicit 365-day lookback so batches without upcoming sessions are still discovered.
  // Dedicated GET /me/enrollments is flagged as a backend follow-up in ISSUE_22_UI_HANDOFF.md.
  const from = new Date(Date.now() - 365 * 86400000).toISOString()
  const params = new URLSearchParams({ from, includeCancelled: 'true' })
  const data = await apiJson<{
    items: Array<{ batchId: string; batchName: string; classLevel: string }>
  }>(session, signal, '/me/sessions?' + params.toString())
  const map = new Map<string, BatchRef>()
  for (const item of data.items) {
    if (!map.has(item.batchId)) {
      map.set(item.batchId, {
        batchId: item.batchId,
        batchName: item.batchName,
        classLevel: item.classLevel,
      })
    }
  }
  return [...map.values()]
}

export function listMaterials(
  session: StudentSession,
  signal: AbortSignal,
  batchId: string,
  cursor?: string | null,
  limit = 25,
): Promise<{ items: MaterialItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (cursor) params.set('cursor', cursor)
  return apiJson(session, signal, '/batches/' + encodeURIComponent(batchId) + '/materials?' + params.toString())
}

export function listAssignments(
  session: StudentSession,
  signal: AbortSignal,
  batchId: string,
  cursor?: string | null,
  limit = 25,
): Promise<{ items: AssignmentItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (cursor) params.set('cursor', cursor)
  return apiJson(session, signal, '/batches/' + encodeURIComponent(batchId) + '/assignments?' + params.toString())
}

export function getAssignmentDetail(
  session: StudentSession,
  signal: AbortSignal,
  assignmentId: string,
): Promise<AssignmentDetail> {
  return apiJson(session, signal, '/assignments/' + encodeURIComponent(assignmentId))
}

export async function submitHomework(
  session: StudentSession,
  signal: AbortSignal,
  assignmentId: string,
  assetId: string,
  idempotencyKey: string,
): Promise<SubmissionRecord> {
  if (!idempotencyKey || idempotencyKey.length < 8) {
    throw Error('IDEMPOTENCY_KEY_REQUIRED')
  }
  return apiJson<SubmissionRecord>(
    session,
    signal,
    '/assignments/' + encodeURIComponent(assignmentId) + '/submissions',
    { method: 'POST', body: { assetId }, idempotencyKey },
  )
}

export async function fetchAuthorizedAsset(
  session: StudentSession,
  signal: AbortSignal,
  assetId: string,
): Promise<{ contentType: string; bytes: ArrayBuffer }> {
  assertStudent(session, signal)
  const response = await fetch(base + '/assets/' + encodeURIComponent(assetId) + '/content', {
    method: 'GET',
    signal,
    credentials: 'omit',
    headers: { Authorization: 'Bearer ' + session.token },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw Error(response.status === 401 ? 'SESSION' : data?.error?.code || String(response.status))
  }
  const contentType = response.headers.get('content-type') || 'application/octet-stream'
  const bytes = await response.arrayBuffer()
  return { contentType, bytes }
}

export function formatShortIst(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }) + ' · ' + date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function errorText(err: unknown, fallback: string): string {
  const code = err instanceof Error ? err.message : ''
  if (code === 'SESSION' || code === '401') return 'Session expired. Please sign in again.'
  if (code === '403' || code === 'FORBIDDEN') return 'Access denied for this batch or resource.'
  if (code === '404' || code === 'ASSET_NOT_FOUND' || code === 'ASSIGNMENT_NOT_FOUND' || code === 'NOTICE_NOT_FOUND') {
    return 'This item is unavailable or access has been revoked.'
  }
  if (code === 'ASSIGNMENT_DEADLINE_PASSED') return 'The deadline for this assignment has passed.'
  if (code === 'SUBMISSION_EXISTS') return 'A submission has already been recorded.'
  if (code === 'ASSET_ALREADY_USED') return 'This file has already been used for another submission.'
  if (code === 'IDEMPOTENCY_CONFLICT') return 'This retry conflicts with an earlier request. Please start a fresh attempt.'
  if (code === 'WRONG_FILE_PURPOSE') return 'This file cannot be used for this action.'
  if (code === 'INVALID_CURSOR') return 'This list changed. Pull down to refresh.'
  return fallback
}
