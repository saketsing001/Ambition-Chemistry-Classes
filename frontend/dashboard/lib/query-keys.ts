import type { ClassLevel, EnrollmentStatus, Medium, SessionScope } from './types'

// Session-scoped TanStack Query v5 key factory.
// NEVER include credentials, session tokens, phone numbers, OTPs, or secrets in query keys.

function scopePrefix(scope: SessionScope) {
  return ['staff', scope.accountId, scope.role] as const
}

// Synchronous dual-lane FNV-1a 64-bit hex digest so raw search strings
// (names, emails, phone numbers) are never stored in TanStack Query keys.
const FNV_MASK = 0xffffffffn
const textEncoder = new TextEncoder()

export function opaqueSearchToken(raw?: string | null): string | null {
  const normalized = raw?.trim().toLowerCase()
  if (!normalized) return null
  const bytes = textEncoder.encode(normalized)
  let h1 = 0x811c9dc5n
  let h2 = 0x9e3779b9n
  for (let i = 0; i < bytes.length; i++) {
    const b = BigInt(bytes[i])
    h1 ^= b
    h1 = (h1 * 0x01000193n) & FNV_MASK
    h2 ^= b + BigInt(i & 0xff)
    h2 = (h2 * 0x85ebca6bn) & FNV_MASK
  }
  const part1 = h1.toString(16).padStart(8, '0')
  const part2 = h2.toString(16).padStart(8, '0')
  return `s:${part1}${part2}`
}

export interface BatchListParams {
  includeArchived?: boolean
  classLevel?: ClassLevel
  medium?: Medium
}

export interface BatchSessionsParams {
  from?: string
  until?: string
  includeCancelled?: boolean
}

export interface StudentListParams {
  search?: string
  batchId?: string
  classLevel?: ClassLevel
  status?: EnrollmentStatus
  limit?: number
  cursor?: string | null
}

export interface RosterParams {
  search?: string
  limit?: number
  cursor?: string | null
}

export interface StudentAttendanceParams {
  batchId?: string
  from?: string
  until?: string
  limit?: number
  cursor?: string | null
}

export interface StudentProgressParams {
  batchId?: string
  from: string
  until: string
}

export interface CursorPageParams {
  limit?: number
  cursor?: string | null
}

export interface NoticeListParams {
  unreadOnly?: boolean
  limit?: number
  cursor?: string | null
}

export const queryKeys = {
  session: {
    current: () => ['auth', 'session'] as const,
  },

  privateRoot: (scope: SessionScope) => scopePrefix(scope),

  overview: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'overview'] as const,
    detail: (scope: SessionScope, date?: string) =>
      [...scopePrefix(scope), 'overview', { date: date ?? null }] as const,
  },

  batches: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'batches'] as const,
    list: (scope: SessionScope, params?: BatchListParams) =>
      [
        ...scopePrefix(scope),
        'batches',
        'list',
        {
          includeArchived: params?.includeArchived ?? true,
          classLevel: params?.classLevel ?? null,
          medium: params?.medium ?? null,
        },
      ] as const,
    detail: (scope: SessionScope, batchId: string) =>
      [...scopePrefix(scope), 'batches', 'detail', batchId] as const,
    sessions: (scope: SessionScope, batchId: string, params?: BatchSessionsParams) =>
      [
        ...scopePrefix(scope),
        'batches',
        batchId,
        'sessions',
        {
          from: params?.from ?? null,
          until: params?.until ?? null,
          includeCancelled: params?.includeCancelled ?? true,
        },
      ] as const,
    roster: (scope: SessionScope, batchId: string, params?: RosterParams) =>
      [
        ...scopePrefix(scope),
        'batches',
        batchId,
        'roster',
        {
          searchHash: opaqueSearchToken(params?.search),
          limit: params?.limit ?? null,
          cursor: params?.cursor ?? null,
        },
      ] as const,
    attendance: (scope: SessionScope, batchId: string, date: string) =>
      [...scopePrefix(scope), 'batches', batchId, 'attendance', { date }] as const,
    materials: (scope: SessionScope, batchId: string, params?: CursorPageParams) =>
      [
        ...scopePrefix(scope),
        'batches',
        batchId,
        'materials',
        { limit: params?.limit ?? null, cursor: params?.cursor ?? null },
      ] as const,
    assignments: (scope: SessionScope, batchId: string, params?: CursorPageParams) =>
      [
        ...scopePrefix(scope),
        'batches',
        batchId,
        'assignments',
        { limit: params?.limit ?? null, cursor: params?.cursor ?? null },
      ] as const,
  },

  staffTeachers: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'teachers'] as const,
  },

  assignments: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'assignments'] as const,
    detail: (scope: SessionScope, assignmentId: string) =>
      [...scopePrefix(scope), 'assignments', 'detail', assignmentId] as const,
    submissions: (scope: SessionScope, assignmentId: string, params?: CursorPageParams) =>
      [
        ...scopePrefix(scope),
        'assignments',
        assignmentId,
        'submissions',
        { limit: params?.limit ?? null, cursor: params?.cursor ?? null },
      ] as const,
  },

  students: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'students'] as const,
    list: (scope: SessionScope, params?: StudentListParams) =>
      [
        ...scopePrefix(scope),
        'students',
        'list',
        {
          searchHash: opaqueSearchToken(params?.search),
          batchId: params?.batchId ?? null,
          classLevel: params?.classLevel ?? null,
          status: params?.status ?? null,
          limit: params?.limit ?? null,
          cursor: params?.cursor ?? null,
        },
      ] as const,
    detail: (scope: SessionScope, studentId: string) =>
      [...scopePrefix(scope), 'students', 'detail', studentId] as const,
    attendance: (scope: SessionScope, studentId: string, params?: StudentAttendanceParams) =>
      [
        ...scopePrefix(scope),
        'students',
        studentId,
        'attendance',
        {
          batchId: params?.batchId ?? null,
          from: params?.from ?? null,
          until: params?.until ?? null,
          limit: params?.limit ?? null,
          cursor: params?.cursor ?? null,
        },
      ] as const,
    progress: (scope: SessionScope, studentId: string, params: StudentProgressParams) =>
      [
        ...scopePrefix(scope),
        'students',
        studentId,
        'progress',
        {
          batchId: params.batchId ?? null,
          from: params.from,
          until: params.until,
        },
      ] as const,
  },

  announcements: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'announcements'] as const,
    list: (scope: SessionScope, params?: CursorPageParams) =>
      [
        ...scopePrefix(scope),
        'announcements',
        'list',
        { limit: params?.limit ?? null, cursor: params?.cursor ?? null },
      ] as const,
  },

  notices: {
    all: (scope: SessionScope) => [...scopePrefix(scope), 'notices'] as const,
    list: (scope: SessionScope, params?: NoticeListParams) =>
      [
        ...scopePrefix(scope),
        'notices',
        'list',
        {
          unreadOnly: params?.unreadOnly ?? false,
          limit: params?.limit ?? null,
          cursor: params?.cursor ?? null,
        },
      ] as const,
  },
} as const
