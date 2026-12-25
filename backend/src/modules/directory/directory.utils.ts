import { createHmac } from 'node:crypto'
import { Medium, Prisma, Weekday } from '../../generated/prisma/client'
import { fail } from '../identity/identity.service'
import {
  formatDateOnly,
  formatTimeOfDay,
  LEVEL_TO_CLASS,
  type ClassLevel,
} from '../batches/schedule.utils'

export type EnrollmentStatus =
  | 'REGISTERED'
  | 'PENDING'
  | 'WITHDRAWN'
  | 'UPCOMING'
  | 'ACTIVE'
  | 'EXPIRED'

export const ENROLLMENT_STATUSES: readonly EnrollmentStatus[] = [
  'REGISTERED',
  'PENDING',
  'WITHDRAWN',
  'UPCOMING',
  'ACTIVE',
  'EXPIRED',
]

// Primary student status precedence when multiple enrollment records exist in scope.
const STATUS_PRECEDENCE: readonly EnrollmentStatus[] = [
  'ACTIVE',
  'UPCOMING',
  'PENDING',
  'EXPIRED',
  'WITHDRAWN',
]

const E164_PHONE_PATTERN = /^\+[1-9][0-9]{7,14}$/
const HEX_64_PATTERN = /^[a-f0-9]{64}$/i
const DEFAULT_LIMIT = 25
const MAX_LIMIT = 100
const MAX_SEARCH_LENGTH = 100

export type BatchSummaryDto = {
  id: string
  name: string
  classLevel: ClassLevel
  medium: Medium
  defaultStartTime: string
  defaultEndTime: string
  defaultWeekdays: Weekday[]
  startsOn: string
  endsOn: string | null
  timeZone: string
}

export type EnrollmentBriefBatch = {
  id: string
  name: string
  classLevel: ClassLevel
  medium: Medium
}

export type DirectoryStudentItemDto = {
  id: string
  name: string | null
  classLevel: ClassLevel
  email: string | null
  registeredAt: string
  enrollmentStatus: EnrollmentStatus
  batch: EnrollmentBriefBatch | null
}

export type GuardianSummaryDto = {
  id: string
  guardianAccountId: string
  name: string | null
  relation: 'FATHER' | 'MOTHER' | 'OTHER' | 'UNSPECIFIED'
  email?: string | null
}

export type StudentEnrollmentRecordDto = {
  id: string
  status: Exclude<EnrollmentStatus, 'REGISTERED'>
  batch: BatchSummaryDto
  selectedAt: string
  closedAt: string | null
  startsAt: string | null
  endsAt: string | null
}

export type StudentProfileDto = {
  id: string
  name: string | null
  classLevel: ClassLevel
  fatherName: string
  email: string | null
  dateOfBirth?: string | null
  schoolName?: string | null
  proposedGuardianName?: string | null
  registeredAt: string
  enrollmentStatus: EnrollmentStatus
  currentBatch: EnrollmentBriefBatch | null
  guardians: GuardianSummaryDto[]
  enrollments: StudentEnrollmentRecordDto[]
}

export type RosterStudentItemDto = {
  enrollmentId: string
  studentId: string
  name: string | null
  classLevel: ClassLevel
  email: string | null
  enrolledAt: string
  endsAt: string | null
}

export type BatchRowForSummary = {
  id: string
  name: string
  level: 'CLASS_11' | 'CLASS_12' | 'DROPPER'
  medium: Medium
  defaultStartTime: Date
  defaultEndTime: Date
  defaultWeekdays: Weekday[]
  startsOn: Date
  endsOn: Date | null
  timeZone: string
}

export type EnrollmentStatusFields = {
  startsAt: Date | null
  endsAt: Date | null
  closedAt: Date | null
}

export function toBatchSummaryDto(batch: BatchRowForSummary): BatchSummaryDto {
  return {
    id: batch.id,
    name: batch.name,
    classLevel: LEVEL_TO_CLASS[batch.level],
    medium: batch.medium,
    defaultStartTime: formatTimeOfDay(batch.defaultStartTime),
    defaultEndTime: formatTimeOfDay(batch.defaultEndTime),
    defaultWeekdays: batch.defaultWeekdays,
    startsOn: formatDateOnly(batch.startsOn),
    endsOn: batch.endsOn ? formatDateOnly(batch.endsOn) : null,
    timeZone: batch.timeZone,
  }
}

export function toBriefBatchDto(batch: {
  id: string
  name: string
  level: 'CLASS_11' | 'CLASS_12' | 'DROPPER'
  medium: Medium
}): EnrollmentBriefBatch {
  return {
    id: batch.id,
    name: batch.name,
    classLevel: LEVEL_TO_CLASS[batch.level],
    medium: batch.medium,
  }
}

export function classifyEnrollment(row: EnrollmentStatusFields, now: Date): Exclude<EnrollmentStatus, 'REGISTERED'> {
  if (row.startsAt === null) {
    return row.closedAt === null ? 'PENDING' : 'WITHDRAWN'
  }
  if (row.startsAt > now) {
    return 'UPCOMING'
  }
  if (row.endsAt !== null && row.endsAt <= now) {
    return 'EXPIRED'
  }
  return 'ACTIVE'
}

export function pickPrimaryEnrollment<T extends EnrollmentStatusFields & { selectedAt: Date; id: string }>(
  rows: T[],
  now: Date,
): { status: EnrollmentStatus; row: T | null } {
  if (rows.length === 0) return { status: 'REGISTERED', row: null }

  const classified = rows.map(row => ({ row, status: classifyEnrollment(row, now) }))
  for (const status of STATUS_PRECEDENCE) {
    const matches = classified
      .filter(entry => entry.status === status)
      .sort((a, b) => {
        const aTime = (a.row.startsAt ?? a.row.selectedAt).getTime()
        const bTime = (b.row.startsAt ?? b.row.selectedAt).getTime()
        if (bTime !== aTime) return bTime - aTime
        return b.row.id.localeCompare(a.row.id)
      })
    if (matches.length > 0) return { status, row: matches[0].row }
  }
  return { status: 'REGISTERED', row: null }
}

export function activeEnrollmentWhere(now: Date): Prisma.EnrollmentWhereInput {
  return {
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
  }
}

export function buildPrimaryStatusWhere(
  status: EnrollmentStatus,
  scope: Prisma.EnrollmentWhereInput,
  now: Date,
): Prisma.StudentWhereInput {
  const active: Prisma.EnrollmentWhereInput = { ...scope, ...activeEnrollmentWhere(now) }
  const upcoming: Prisma.EnrollmentWhereInput = { ...scope, startsAt: { gt: now } }
  const pending: Prisma.EnrollmentWhereInput = { ...scope, startsAt: null, closedAt: null }
  const expired: Prisma.EnrollmentWhereInput = { ...scope, startsAt: { not: null }, endsAt: { lte: now } }
  const withdrawn: Prisma.EnrollmentWhereInput = { ...scope, startsAt: null, closedAt: { not: null } }

  switch (status) {
    case 'REGISTERED':
      return { enrollments: { none: scope } }
    case 'ACTIVE':
      return { enrollments: { some: active } }
    case 'UPCOMING':
      return { AND: [{ enrollments: { none: active } }, { enrollments: { some: upcoming } }] }
    case 'PENDING':
      return {
        AND: [
          { enrollments: { none: active } },
          { enrollments: { none: upcoming } },
          { enrollments: { some: pending } },
        ],
      }
    case 'EXPIRED':
      return {
        AND: [
          { enrollments: { none: active } },
          { enrollments: { none: upcoming } },
          { enrollments: { none: pending } },
          { enrollments: { some: expired } },
        ],
      }
    case 'WITHDRAWN':
      return {
        AND: [
          { enrollments: { none: active } },
          { enrollments: { none: upcoming } },
          { enrollments: { none: pending } },
          { enrollments: { none: expired } },
          { enrollments: { some: withdrawn } },
        ],
      }
  }
}

export function parseLimit(raw: unknown): number {
  if (raw === undefined) return DEFAULT_LIMIT
  if (typeof raw !== 'string' || !/^[1-9][0-9]*$/.test(raw)) {
    fail(400, 'INVALID_INPUT', 'Invalid limit. Provide an integer between 1 and 100.')
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_LIMIT) {
    fail(400, 'INVALID_INPUT', 'Invalid limit. Provide an integer between 1 and 100.')
  }
  return value
}

export function parseSearch(raw: unknown): string | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string') fail(400, 'INVALID_INPUT', 'Invalid search parameter.')
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  if (trimmed.length > MAX_SEARCH_LENGTH) {
    fail(400, 'INVALID_INPUT', `Search query cannot exceed ${MAX_SEARCH_LENGTH} characters.`)
  }
  return trimmed
}

export function parseEnrollmentStatus(raw: unknown): EnrollmentStatus | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string' || !ENROLLMENT_STATUSES.includes(raw as EnrollmentStatus)) {
    fail(400, 'INVALID_INPUT', 'Invalid status. Use REGISTERED, PENDING, WITHDRAWN, UPCOMING, ACTIVE, or EXPIRED.')
  }
  return raw as EnrollmentStatus
}

export type CursorPayload = {
  ts: string
  id: string
}

export function encodeCursor(ts: Date, id: string): string {
  return Buffer.from(JSON.stringify({ ts: ts.toISOString(), id }), 'utf8').toString('base64url')
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function decodeCursor(raw: unknown): { date: Date; id: string } | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 256 || !BASE64URL_PATTERN.test(raw)) {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  } catch {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  const obj = parsed as Record<string, unknown>
  if (Object.keys(obj).length !== 2 || typeof obj.ts !== 'string' || typeof obj.id !== 'string') {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  const date = new Date(obj.ts)
  if (Number.isNaN(date.getTime()) || date.toISOString() !== obj.ts) {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  if (!UUID_PATTERN.test(obj.id)) {
    fail(400, 'INVALID_CURSOR', 'Invalid pagination cursor.')
  }
  const id = obj.id.toLowerCase()
  return { date, id }
}

/**
 * Matches IdentityService's HMAC-SHA256 phone lookup derivation so admins can perform
 * exact E.164 phone lookup without storing or scanning plaintext.
 * Returns null if the query is not an E.164 number or OTP/auth config is invalid/disabled.
 */
export function computePhoneLookupForSearch(search: string): string | null {
  if (!E164_PHONE_PATTERN.test(search)) return null
  const mode = process.env.OTP_PROVIDER || 'disabled'
  const key = process.env.AUTH_SECRET || ''
  if ((mode !== 'local' && mode !== 'sms') || !HEX_64_PATTERN.test(key)) return null
  return createHmac('sha256', key).update(mode + ':phone:' + search).digest('hex')
}
