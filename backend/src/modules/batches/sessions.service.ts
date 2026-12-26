import { HttpException, Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Medium, Prisma, Role, Weekday } from '../../generated/prisma/client'
import { activeTeachingWhere } from '../access/access.filters'
import { fail, type Principal } from '../identity/identity.service'
import { checkOrLockRequestKey, fingerprintPayload, saveRequestKey } from './request-keys'
import {
  addDaysToDateStr,
  assertAllowedKeys,
  daysBetweenDateStr,
  formatDateOnly,
  formatTimeOfDay,
  isPlainObject,
  LEVEL_TO_CLASS,
  parseBooleanQuery,
  parseDateOnly,
  parseIsoInstant,
  parseTimeOfDay,
  parseUuid,
  parseWeekdays,
  utcDateToLocalDateStr,
  weekdayOfDateStr,
  zonedLocalToUtc,
  type ClassLevel,
} from './schedule.utils'

export type StaffSessionDto = {
  id: string
  hasAttendance?: boolean
  batchId: string
  teacherId: string | null
  startsAt: string
  endsAt: string
  closesAt: string
  rescheduledAt: string | null
  closedAt: string | null
  cancelledAt: string | null
}

export type BulkGenerateSessionsDto = {
  batchId: string
  createdCount: number
  skippedOutOfRangeDates: number
  skippedHolidayDates: number
  sessions: StaffSessionDto[]
}

export type StudentSessionDto = {
  id: string
  batchId: string
  batchName: string
  classLevel: ClassLevel
  medium: Medium
  startsAt: string
  endsAt: string
  closesAt: string
  timeZone: string
  cancelledAt: string | null
}

const MAX_BULK_DAYS = 366
const MAX_CLOSE_OFFSET_MINUTES = 24 * 60

type BatchScheduleRow = {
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
  archivedAt: Date | null
}

type SessionRow = {
  id: string
  batchId: string
  teacherId: string | null
  startsAt: Date
  endsAt: Date
  closesAt: Date
  rescheduledAt: Date | null
  closedAt: Date | null
  cancelledAt: Date | null
}

function toStaffSessionDto(row: SessionRow): StaffSessionDto {
  return {
    id: row.id,
    batchId: row.batchId,
    teacherId: row.teacherId,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    closesAt: row.closesAt.toISOString(),
    rescheduledAt: row.rescheduledAt ? row.rescheduledAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
  }
}

function locationPolicyVersion(): string {
  const value = process.env.ATTENDANCE_LOCATION_POLICY_VERSION?.trim()
  return value && value.length > 0 ? value : 'unconfigured'
}

function extractPgErrorText(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const record = error as Record<string, unknown>
  const parts: string[] = []
  if (typeof record.code === 'string') parts.push(record.code)
  if (typeof record.message === 'string') parts.push(record.message)
  const meta = record.meta as Record<string, unknown> | undefined
  if (meta) {
    if (typeof meta.code === 'string') parts.push(meta.code)
    if (typeof meta.constraint === 'string') parts.push(meta.constraint)
    if (typeof meta.message === 'string') parts.push(meta.message)
    const driver = meta.driverAdapterError as Record<string, unknown> | undefined
    const cause = driver?.cause as Record<string, unknown> | undefined
    if (cause) {
      if (typeof cause.originalCode === 'string') parts.push(cause.originalCode)
      if (typeof cause.originalMessage === 'string') parts.push(cause.originalMessage)
      if (typeof cause.constraint === 'string') parts.push(cause.constraint)
    }
  }
  return parts.join(' ')
}

function rethrowScheduleDbError(error: unknown): never {
  if (error instanceof HttpException) throw error
  const detail = extractPgErrorText(error)
  if (detail.includes('ClassSession_teacher_no_overlap')) {
    fail(409, 'TEACHER_SCHEDULE_CONFLICT', 'The assigned teacher already has an overlapping class session.')
  }
  if (detail.includes('ClassSession_batch_no_overlap')) {
    fail(409, 'BATCH_SCHEDULE_CONFLICT', 'This batch already has an overlapping class session.')
  }
  if (detail.includes('23P01')) {
    fail(409, 'SCHEDULE_CONFLICT', 'Schedule overlaps with an existing class session.')
  }
  throw error
}

export function validateScheduleRange(from: string, to: string): number {
  if (to < from) fail(400, 'INVALID_INPUT', 'to date must be on or after from date.')
  const spanDays = daysBetweenDateStr(from, to) + 1
  if (spanDays > MAX_BULK_DAYS) {
    fail(400, 'INVALID_INPUT', `Date range cannot exceed ${MAX_BULK_DAYS} days.`)
  }
  return spanDays
}

export function parseExcludeDates(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_BULK_DAYS) {
    fail(400, 'INVALID_INPUT', 'Invalid excludeDates. Provide up to 366 YYYY-MM-DD dates.')
  }
  const set = new Set<string>()
  for (const item of value) {
    set.add(parseDateOnly(item, 'excludeDates').str)
  }
  return [...set].sort()
}

function parseRangeBound(value: unknown, label: string, timeZone: string, endOfDay: boolean): Date | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const { str } = parseDateOnly(value, label)
    if (endOfDay) return zonedLocalToUtc(addDaysToDateStr(str, 1), '00:00', timeZone)
    return zonedLocalToUtc(str, '00:00', timeZone)
  }
  return parseIsoInstant(value, label)
}

function assertLocalDateWithinBatch(instant: Date, batch: BatchScheduleRow) {
  const localDate = utcDateToLocalDateStr(instant, batch.timeZone)
  const startsOn = formatDateOnly(batch.startsOn)
  const endsOn = batch.endsOn ? formatDateOnly(batch.endsOn) : null
  if (localDate < startsOn || (endsOn !== null && localDate > endsOn)) {
    fail(400, 'OUTSIDE_BATCH_DATES', 'Session date must fall within the batch start and end dates.')
  }
}

function parseBulkResourceRef(raw: string): { batchId: string; sessionIds: string[]; skippedOutOfRangeDates: number; skippedHolidayDates: number } {
  const parsed = JSON.parse(raw) as {
    batchId: string
    sessionIds: string[]
    skippedOutOfRangeDates: number
    skippedHolidayDates: number
  }
  return parsed
}

@Injectable()
export class SessionsService {
  constructor(private db: PrismaService) {}

  private async ensureBatchWriteScope(tx: Prisma.TransactionClient, actor: Principal, batchId: string): Promise<void> {
    if (actor.role === Role.ADMIN) return
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')
    const assignment = await tx.teachingAssignment.findFirst({
      where: { ...activeTeachingWhere(actor.accountId, new Date()), batchId },
      select: { id: true },
    })
    if (!assignment) fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
  }

  private async ensureSessionScope(tx: Prisma.TransactionClient, actor: Principal, batchId: string): Promise<void> {
    if (actor.role === Role.ADMIN) return
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')
    const assignment = await tx.teachingAssignment.findFirst({
      where: { ...activeTeachingWhere(actor.accountId, new Date()), batchId },
      select: { id: true },
    })
    // Return 404 on single-session lookups so unassigned teachers cannot probe cross-batch IDs.
    if (!assignment) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
  }

  private async resolveSessionTeacher(
    tx: Prisma.TransactionClient,
    actor: Principal,
    batchId: string,
    requestedTeacherId: string | null | undefined,
  ): Promise<{ teacherId: string | null; teachingAssignmentId: string | null }> {
    let targetTeacherId: string | null
    if (actor.role === Role.TEACHER) {
      if (requestedTeacherId !== undefined && requestedTeacherId !== actor.accountId) {
        fail(403, 'FORBIDDEN', 'Teachers can only assign themselves to scheduled sessions.')
      }
      targetTeacherId = actor.accountId
    } else if (actor.role === Role.ADMIN) {
      targetTeacherId = requestedTeacherId === undefined ? null : requestedTeacherId
    } else {
      fail(403, 'FORBIDDEN', 'Access denied.')
    }

    if (targetTeacherId === null) {
      return { teacherId: null, teachingAssignmentId: null }
    }

    const teacherAccount = await tx.account.findFirst({
      where: {
        id: targetTeacherId,
        disabledAt: null,
        verifiedAt: { not: null },
        grants: { some: { role: Role.TEACHER, revokedAt: null } },
      },
      select: { id: true },
    })
    if (!teacherAccount) {
      fail(400, 'INVALID_TEACHER', 'Assigned teacher must have an active verified TEACHER account.')
    }

    const assignment = await tx.teachingAssignment.findFirst({
      where: { ...activeTeachingWhere(targetTeacherId, new Date()), batchId },
      select: { id: true },
    })
    if (!assignment) {
      fail(400, 'TEACHER_NOT_ASSIGNED', 'Assigned teacher must have an active assignment for this batch.')
    }

    return { teacherId: targetTeacherId, teachingAssignmentId: assignment.id }
  }

  private async assertNoOverlaps(
    tx: Prisma.TransactionClient,
    batchId: string,
    teacherId: string | null,
    intervals: Array<{ startsAt: Date; endsAt: Date }>,
    excludeSessionId?: string,
  ): Promise<void> {
    if (intervals.length === 0) return

    const sorted = [...intervals].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].startsAt.getTime() < sorted[i - 1].endsAt.getTime()) {
        fail(409, 'BATCH_SCHEDULE_CONFLICT', 'Generated sessions overlap with each other.')
      }
    }

    const windowStart = sorted[0].startsAt
    const windowEnd = sorted.reduce(
      (max, item) => (item.endsAt.getTime() > max.getTime() ? item.endsAt : max),
      sorted[0].endsAt,
    )

    const existingBatch = await tx.classSession.findMany({
      where: {
        batchId,
        cancelledAt: null,
        startsAt: { lt: windowEnd },
        endsAt: { gt: windowStart },
        ...(excludeSessionId !== undefined && { id: { not: excludeSessionId } }),
      },
      select: { id: true, startsAt: true, endsAt: true },
    })

    for (const candidate of sorted) {
      if (existingBatch.some(e => e.startsAt < candidate.endsAt && e.endsAt > candidate.startsAt)) {
        fail(409, 'BATCH_SCHEDULE_CONFLICT', 'This batch already has an overlapping class session.')
      }
    }

    if (teacherId !== null) {
      const existingTeacher = await tx.classSession.findMany({
        where: {
          teacherId,
          cancelledAt: null,
          startsAt: { lt: windowEnd },
          endsAt: { gt: windowStart },
          ...(excludeSessionId !== undefined && { id: { not: excludeSessionId } }),
        },
        select: { id: true, startsAt: true, endsAt: true },
      })

      for (const candidate of sorted) {
        if (existingTeacher.some(e => e.startsAt < candidate.endsAt && e.endsAt > candidate.startsAt)) {
          fail(409, 'TEACHER_SCHEDULE_CONFLICT', 'The assigned teacher already has an overlapping class session.')
        }
      }
    }
  }

  // The caller owns the transaction and has either just created or locked the batch.
  async generateInTransaction(
    tx: Prisma.TransactionClient,
    actor: Principal,
    batch: BatchScheduleRow,
    now: Date,
    options: {
      from: string
      to: string
      weekdays?: Weekday[]
      excludeDates: string[]
      startTime?: string
      endTime?: string
      closeOffsetMinutes?: number
      requestedTeacherId?: string | null
    },
  ) {
    const batchId = batch.id
    const { from, to, weekdays, excludeDates, startTime, endTime, closeOffsetMinutes, requestedTeacherId } = options
    const spanDays = validateScheduleRange(from, to)
    const effectiveStartStr = startTime ?? formatTimeOfDay(batch.defaultStartTime)
    const effectiveEndStr = endTime ?? formatTimeOfDay(batch.defaultEndTime)
    if (effectiveEndStr <= effectiveStartStr) {
      fail(400, 'INVALID_INPUT', 'endTime must be after startTime.')
    }

    const activeWeekdays = new Set<Weekday>(weekdays ?? batch.defaultWeekdays)
    const holidays = new Set(excludeDates)
    const batchStartStr = formatDateOnly(batch.startsOn)
    const batchEndStr = batch.endsOn ? formatDateOnly(batch.endsOn) : null

    const teacher = await this.resolveSessionTeacher(tx, actor, batchId, requestedTeacherId)
    const policyVersion = locationPolicyVersion()

    const candidates: Array<{ startsAt: Date; endsAt: Date; closesAt: Date }> = []
    let skippedOutOfRangeDates = 0
    let skippedHolidayDates = 0

    for (let i = 0; i < spanDays; i++) {
      const dateStr = addDaysToDateStr(from, i)
      if (!activeWeekdays.has(weekdayOfDateStr(dateStr))) continue
      if (dateStr < batchStartStr || (batchEndStr !== null && dateStr > batchEndStr)) {
        skippedOutOfRangeDates++
        continue
      }
      if (holidays.has(dateStr)) {
        skippedHolidayDates++
        continue
      }
      const startsAt = zonedLocalToUtc(dateStr, effectiveStartStr, batch.timeZone)
      const endsAt = zonedLocalToUtc(dateStr, effectiveEndStr, batch.timeZone)
      if (endsAt <= startsAt) {
        fail(400, 'INVALID_SCHEDULE_TIME', 'Session end time must be after start time.')
      }
      const closesAt =
        closeOffsetMinutes !== undefined
          ? new Date(startsAt.getTime() + closeOffsetMinutes * 60_000)
          : endsAt
      candidates.push({ startsAt, endsAt, closesAt })
    }

    if (candidates.length === 0) {
      fail(400, 'NO_SESSIONS_TO_GENERATE', 'No class sessions matched the selected range and filters.')
    }

    await this.assertNoOverlaps(tx, batchId, teacher.teacherId, candidates)

    const created = await tx.classSession.createManyAndReturn({
      data: candidates.map(item => ({
        ...item,
        batchId,
        teacherId: teacher.teacherId,
        teachingAssignmentId: teacher.teachingAssignmentId,
        locationPolicyVersion: policyVersion,
      })),
    })
    // PostgreSQL does not guarantee the order of RETURNING rows.
    created.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())

    await tx.auditEntry.create({
      data: {
        actorId: actor.accountId,
        actorRole: actor.role,
        action: 'SESSION_BULK_GENERATED',
        subjectRef: 'batch:' + batchId,
        occurredAt: now,
      },
    })

    return { created, skippedOutOfRangeDates, skippedHolidayDates }
  }

  async bulkGenerateSessions(
    actor: Principal,
    rawBatchId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ result: BulkGenerateSessionsDto; replayed: boolean }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, [
      'from',
      'to',
      'weekdays',
      'excludeDates',
      'startTime',
      'endTime',
      'attendanceCloseOffsetMinutes',
      'teacherId',
    ])

    const from = parseDateOnly(body.from, 'from')
    const to = parseDateOnly(body.to, 'to')
    validateScheduleRange(from.str, to.str)

    const weekdays = body.weekdays === undefined ? undefined : parseWeekdays(body.weekdays, 'weekdays')
    const excludeDates = parseExcludeDates(body.excludeDates)
    const startTime = body.startTime === undefined ? undefined : parseTimeOfDay(body.startTime, 'startTime')
    const endTime = body.endTime === undefined ? undefined : parseTimeOfDay(body.endTime, 'endTime')

    let closeOffsetMinutes: number | undefined
    if (body.attendanceCloseOffsetMinutes !== undefined) {
      if (
        typeof body.attendanceCloseOffsetMinutes !== 'number' ||
        !Number.isInteger(body.attendanceCloseOffsetMinutes) ||
        body.attendanceCloseOffsetMinutes < 1 ||
        body.attendanceCloseOffsetMinutes > MAX_CLOSE_OFFSET_MINUTES
      ) {
        fail(400, 'INVALID_INPUT', 'attendanceCloseOffsetMinutes must be an integer between 1 and 1440.')
      }
      closeOffsetMinutes = body.attendanceCloseOffsetMinutes
    }

    let requestedTeacherId: string | null | undefined
    if (body.teacherId === null) {
      requestedTeacherId = null
    } else if (body.teacherId !== undefined) {
      requestedTeacherId = parseUuid(body.teacherId, 'teacherId')
    }

    const operation = 'BULK_CREATE_SESSIONS:' + batchId
    const fingerprint = fingerprintPayload({
      batchId,
      from: from.str,
      to: to.str,
      weekdays: weekdays ?? null,
      excludeDates,
      startTime: startTime?.str ?? null,
      endTime: endTime?.str ?? null,
      attendanceCloseOffsetMinutes: closeOffsetMinutes ?? null,
      teacherId: requestedTeacherId === undefined ? '__default__' : requestedTeacherId,
    })

    try {
      return await this.db.$transaction(async tx => {
        const now = new Date()
        await this.ensureBatchWriteScope(tx, actor, batchId)

        if (idempotencyKey) {
          const replayRef = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
          if (replayRef) {
            const meta = parseBulkResourceRef(replayRef)
            const rows = await tx.classSession.findMany({
              where: { id: { in: meta.sessionIds }, batchId },
              orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
            })
            return {
              result: {
                batchId,
                createdCount: rows.length,
                skippedOutOfRangeDates: meta.skippedOutOfRangeDates,
                skippedHolidayDates: meta.skippedHolidayDates,
                sessions: rows.map(toStaffSessionDto),
              },
              replayed: true,
            }
          }
        }

        await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${batchId}::uuid FOR UPDATE`
        const batch = await tx.batch.findUnique({ where: { id: batchId } })
        if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
        if (batch.archivedAt !== null) fail(409, 'BATCH_ARCHIVED', 'Cannot schedule sessions for an archived batch.')

        const { created, skippedOutOfRangeDates, skippedHolidayDates } = await this.generateInTransaction(
          tx, actor, batch, now, {
            from: from.str, to: to.str, weekdays, excludeDates,
            startTime: startTime?.str, endTime: endTime?.str, closeOffsetMinutes, requestedTeacherId,
          },
        )

        if (idempotencyKey) {
          const resourceRef = JSON.stringify({
            batchId,
            sessionIds: created.map(s => s.id),
            skippedOutOfRangeDates,
            skippedHolidayDates,
          })
          await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, resourceRef, now)
        }

        return {
          result: {
            batchId,
            createdCount: created.length,
            skippedOutOfRangeDates,
            skippedHolidayDates,
            sessions: created.map(toStaffSessionDto),
          },
          replayed: false,
        }
      })
    } catch (error) {
      rethrowScheduleDbError(error)
    }
  }

  async listStaffSessions(
    actor: Principal,
    rawBatchId: string,
    query: { from?: unknown; until?: unknown; includeCancelled?: unknown },
  ): Promise<{ batchId: string; timeZone: string; items: StaffSessionDto[] }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    const includeCancelled = parseBooleanQuery(query.includeCancelled, true, 'includeCancelled')

    await this.ensureBatchWriteScope(this.db, actor, batchId)
    const batch = await this.db.batch.findUnique({ where: { id: batchId }, select: { id: true, timeZone: true } })
    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

    const fromInstant = parseRangeBound(query.from, 'from', batch.timeZone, false)
    const untilInstant = parseRangeBound(query.until, 'until', batch.timeZone, true)
    if (fromInstant && untilInstant && untilInstant <= fromInstant) {
      fail(400, 'INVALID_INPUT', 'until must be after from.')
    }

    const rows = await this.db.classSession.findMany({
      where: {
        batchId,
        ...(!includeCancelled && { cancelledAt: null }),
        ...(fromInstant !== undefined && { endsAt: { gt: fromInstant } }),
        ...(untilInstant !== undefined && { startsAt: { lt: untilInstant } }),
      },
      include: { _count: { select: { marks: true } } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    })

    return {
      batchId: batch.id,
      timeZone: batch.timeZone,
      items: rows.map(row => ({ ...toStaffSessionDto(row), hasAttendance: row._count.marks > 0 })),
    }
  }

  async createSession(
    actor: Principal,
    rawBatchId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ session: StaffSessionDto; replayed: boolean }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['startsAt', 'endsAt', 'closesAt', 'teacherId'])

    const startsAt = parseIsoInstant(body.startsAt, 'startsAt')
    const endsAt = parseIsoInstant(body.endsAt, 'endsAt')
    if (endsAt <= startsAt) fail(400, 'INVALID_INPUT', 'endsAt must be after startsAt.')
    const closesAt = body.closesAt === undefined ? endsAt : parseIsoInstant(body.closesAt, 'closesAt')
    if (closesAt <= startsAt) fail(400, 'INVALID_INPUT', 'closesAt must be after startsAt.')

    let requestedTeacherId: string | null | undefined
    if (body.teacherId === null) {
      requestedTeacherId = null
    } else if (body.teacherId !== undefined) {
      requestedTeacherId = parseUuid(body.teacherId, 'teacherId')
    }

    const operation = 'CREATE_SESSION:' + batchId
    const fingerprint = fingerprintPayload({
      batchId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      closesAt: closesAt.toISOString(),
      teacherId: requestedTeacherId === undefined ? '__default__' : requestedTeacherId,
    })

    try {
      return await this.db.$transaction(async tx => {
        const now = new Date()
        await this.ensureBatchWriteScope(tx, actor, batchId)

        if (idempotencyKey) {
          const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
          if (replayId) {
            const existing = await tx.classSession.findFirst({ where: { id: replayId, batchId } })
            if (!existing) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
            return { session: toStaffSessionDto(existing), replayed: true }
          }
        }

        await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${batchId}::uuid FOR UPDATE`
        const batch = await tx.batch.findUnique({ where: { id: batchId } })
        if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
        if (batch.archivedAt !== null) fail(409, 'BATCH_ARCHIVED', 'Cannot schedule sessions for an archived batch.')

        assertLocalDateWithinBatch(startsAt, batch)

        const teacher = await this.resolveSessionTeacher(tx, actor, batchId, requestedTeacherId)
        await this.assertNoOverlaps(tx, batchId, teacher.teacherId, [{ startsAt, endsAt }])

        const created = await tx.classSession.create({
          data: {
            batchId,
            teacherId: teacher.teacherId,
            teachingAssignmentId: teacher.teachingAssignmentId,
            startsAt,
            endsAt,
            closesAt,
            locationPolicyVersion: locationPolicyVersion(),
          },
        })

        await tx.auditEntry.create({
          data: {
            actorId: actor.accountId,
            actorRole: actor.role,
            action: 'SESSION_CREATED',
            subjectRef: 'session:' + created.id,
            occurredAt: now,
          },
        })

        if (idempotencyKey) {
          await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, created.id, now)
        }

        return { session: toStaffSessionDto(created), replayed: false }
      })
    } catch (error) {
      rethrowScheduleDbError(error)
    }
  }

  async updateSession(
    actor: Principal,
    rawSessionId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<StaffSessionDto> {
    const sessionId = parseUuid(rawSessionId, 'session ID')
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['startsAt', 'endsAt', 'closesAt', 'teacherId'])
    if (Object.keys(body).length === 0) fail(400, 'INVALID_INPUT', 'Provide at least one field to update.')

    const startsAtInput = body.startsAt === undefined ? undefined : parseIsoInstant(body.startsAt, 'startsAt')
    const endsAtInput = body.endsAt === undefined ? undefined : parseIsoInstant(body.endsAt, 'endsAt')
    const closesAtInput = body.closesAt === undefined ? undefined : parseIsoInstant(body.closesAt, 'closesAt')

    let requestedTeacherId: string | null | undefined
    if (body.teacherId === null) {
      requestedTeacherId = null
    } else if (body.teacherId !== undefined) {
      requestedTeacherId = parseUuid(body.teacherId, 'teacherId')
    }

    const operation = 'UPDATE_SESSION:' + sessionId
    const fingerprint = fingerprintPayload({
      sessionId,
      ...(startsAtInput !== undefined && { startsAt: startsAtInput.toISOString() }),
      ...(endsAtInput !== undefined && { endsAt: endsAtInput.toISOString() }),
      ...(closesAtInput !== undefined && { closesAt: closesAtInput.toISOString() }),
      ...(requestedTeacherId !== undefined && { teacherId: requestedTeacherId }),
    })

    try {
      return await this.db.$transaction(async tx => {
        const now = new Date()
        const initial = await tx.classSession.findUnique({ where: { id: sessionId } })
        if (!initial) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')

        await this.ensureSessionScope(tx, actor, initial.batchId)

        if (idempotencyKey) {
          const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
          if (replayId) {
            const existing = await tx.classSession.findUnique({ where: { id: replayId } })
            if (!existing) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
            return toStaffSessionDto(existing)
          }
        }

        await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${initial.batchId}::uuid FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM "ClassSession" WHERE id = ${sessionId}::uuid FOR UPDATE`
        const current = await tx.classSession.findUnique({ where: { id: sessionId } })
        if (!current) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
        if (current.closedAt !== null || current.cancelledAt !== null) {
          fail(409, 'SESSION_LOCKED', 'Closed or cancelled sessions cannot be modified.')
        }
        const attendanceCount = await tx.attendance.count({ where: { sessionId } })
        if (attendanceCount > 0) {
          fail(409, 'SESSION_LOCKED', 'Sessions with recorded attendance cannot be modified.')
        }

        const batch = await tx.batch.findUniqueOrThrow({ where: { id: current.batchId } })
        if (batch.archivedAt !== null) fail(409, 'BATCH_ARCHIVED', 'Cannot modify sessions for an archived batch.')

        const newStartsAt = startsAtInput ?? current.startsAt
        const newEndsAt = endsAtInput ?? current.endsAt
        if (newEndsAt <= newStartsAt) fail(400, 'INVALID_INPUT', 'endsAt must be after startsAt.')

        const timeChanged =
          newStartsAt.getTime() !== current.startsAt.getTime() ||
          newEndsAt.getTime() !== current.endsAt.getTime()
        const newClosesAt = closesAtInput ?? (timeChanged ? newEndsAt : current.closesAt)
        if (newClosesAt <= newStartsAt) fail(400, 'INVALID_INPUT', 'closesAt must be after startsAt.')

        assertLocalDateWithinBatch(newStartsAt, batch)

        let teacherUpdate: { teacherId: string | null; teachingAssignmentId: string | null } = {
          teacherId: current.teacherId,
          teachingAssignmentId: current.teachingAssignmentId,
        }
        if (requestedTeacherId !== undefined) {
          teacherUpdate = await this.resolveSessionTeacher(tx, actor, current.batchId, requestedTeacherId)
        }

        await this.assertNoOverlaps(
          tx,
          current.batchId,
          teacherUpdate.teacherId,
          [{ startsAt: newStartsAt, endsAt: newEndsAt }],
          sessionId,
        )

        const updated = await tx.classSession.update({
          where: { id: sessionId },
          data: {
            startsAt: newStartsAt,
            endsAt: newEndsAt,
            closesAt: newClosesAt,
            teacherId: teacherUpdate.teacherId,
            teachingAssignmentId: teacherUpdate.teachingAssignmentId,
            ...(timeChanged && { rescheduledAt: now }),
          },
        })

        if (timeChanged) {
          await tx.outboxEvent.create({
            data: {
              eventKey: `session_rescheduled:${sessionId}:${now.toISOString()}:${newStartsAt.toISOString()}`,
              kind: 'SESSION_RESCHEDULED',
              sourceRef: 'session:' + sessionId,
              occurredAt: now,
            },
          })
        }

        await tx.auditEntry.create({
          data: {
            actorId: actor.accountId,
            actorRole: actor.role,
            action: timeChanged ? 'SESSION_RESCHEDULED' : 'SESSION_UPDATED',
            subjectRef: 'session:' + sessionId,
            occurredAt: now,
          },
        })

        if (idempotencyKey) {
          await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, sessionId, now)
        }

        return toStaffSessionDto(updated)
      })
    } catch (error) {
      rethrowScheduleDbError(error)
    }
  }

  private async recordCancellations(
    tx: Prisma.TransactionClient,
    actor: Principal,
    ids: string[],
    now: Date,
  ) {
    await tx.outboxEvent.createMany({
      data: ids.map(id => ({
        eventKey: 'session_cancelled:' + id,
        kind: 'SESSION_CANCELLED' as const,
        sourceRef: 'session:' + id,
        occurredAt: now,
      })),
    })
    await tx.auditEntry.createMany({
      data: ids.map(id => ({
        actorId: actor.accountId,
        actorRole: actor.role,
        action: 'SESSION_CANCELLED',
        subjectRef: 'session:' + id,
        occurredAt: now,
      })),
    })
  }

  async cancelSelected(actor: Principal, rawBatchId: string, body: unknown, key?: string) {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['sessions'])
    if (!Array.isArray(body.sessions) || !body.sessions.length || body.sessions.length > MAX_BULK_DAYS) {
      fail(400, 'INVALID_INPUT', `Choose between 1 and ${MAX_BULK_DAYS} classes.`)
    }
    const selected = body.sessions.map(row => {
      if (!isPlainObject(row)) fail(400, 'INVALID_INPUT', 'Invalid class selection.')
      assertAllowedKeys(row, ['id', 'startsAt', 'endsAt'])
      return {
        id: parseUuid(row.id, 'session ID'),
        startsAt: parseIsoInstant(row.startsAt, 'startsAt').toISOString(),
        endsAt: parseIsoInstant(row.endsAt, 'endsAt').toISOString(),
      }
    }).sort((a, b) => a.id.localeCompare(b.id))
    const ids = selected.map(row => row.id)
    if (new Set(ids).size !== ids.length) fail(400, 'INVALID_INPUT', 'Duplicate class selection.')
    const operation = 'CANCEL_SESSIONS:' + batchId
    const fingerprint = fingerprintPayload({ batchId, selected })

    return this.db.$transaction(async tx => {
      const now = new Date()
      await this.ensureBatchWriteScope(tx, actor, batchId)
      if (key && await checkOrLockRequestKey(tx, actor, operation, key, fingerprint, now)) {
        return { cancelledCount: ids.length }
      }

      // Lock in a stable order before checking the times shown in the confirmation dialog.
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${batchId}::uuid FOR UPDATE`
      const batch = await tx.batch.findUnique({ where: { id: batchId }, select: { archivedAt: true } })
      if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
      if (batch.archivedAt) fail(409, 'BATCH_ARCHIVED', 'Cannot change an archived batch.')
      const rows = await tx.$queryRaw<Pick<SessionRow, 'id' | 'startsAt' | 'endsAt' | 'closedAt' | 'cancelledAt'>[]>`
        SELECT id, "startsAt", "endsAt", "closedAt", "cancelledAt" FROM "ClassSession"
        WHERE "batchId" = ${batchId}::uuid AND id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
        ORDER BY id FOR UPDATE`
      if (rows.length !== ids.length) fail(404, 'SESSION_NOT_FOUND', 'One or more classes were not found.')
      const expected = new Map(selected.map(row => [row.id, row]))
      for (const row of rows) {
        const snapshot = expected.get(row.id)
        if (snapshot?.startsAt !== row.startsAt.toISOString() || snapshot.endsAt !== row.endsAt.toISOString()) {
          fail(409, 'SESSION_CHANGED', 'A class was rescheduled. Review the updated dates and try again.')
        }
        if (row.closedAt || row.cancelledAt) fail(409, 'SESSION_LOCKED', 'A class was closed or cancelled. Review your selection.')
      }
      const marked = await tx.attendance.findFirst({ where: { sessionId: { in: ids } }, select: { sessionId: true } })
      if (marked) fail(409, 'SESSION_LOCKED', 'Classes with recorded attendance cannot be cancelled.')

      await tx.classSession.updateMany({ where: { batchId, id: { in: ids } }, data: { cancelledAt: now } })
      await this.recordCancellations(tx, actor, ids, now)
      if (key) await saveRequestKey(tx, actor, operation, key, fingerprint, batchId, now)
      return { cancelledCount: ids.length }
    })
  }

  async cancelSession(
    actor: Principal,
    rawSessionId: string,
    idempotencyKey?: string,
  ): Promise<StaffSessionDto> {
    const sessionId = parseUuid(rawSessionId, 'session ID')
    const operation = 'CANCEL_SESSION:' + sessionId
    const fingerprint = fingerprintPayload({ sessionId, action: 'CANCEL' })

    return this.db.$transaction(async tx => {
      const now = new Date()
      const initial = await tx.classSession.findUnique({ where: { id: sessionId } })
      if (!initial) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')

      await this.ensureSessionScope(tx, actor, initial.batchId)

      if (idempotencyKey) {
        const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayId) {
          const existing = await tx.classSession.findUnique({ where: { id: replayId } })
          if (!existing) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
          return toStaffSessionDto(existing)
        }
      }

      await tx.$queryRaw`SELECT id FROM "ClassSession" WHERE id = ${sessionId}::uuid FOR UPDATE`
      const current = await tx.classSession.findUnique({ where: { id: sessionId } })
      if (!current) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')

      if (current.closedAt !== null) {
        fail(409, 'SESSION_LOCKED', 'Closed sessions cannot be cancelled.')
      }
      const attendanceCount = await tx.attendance.count({ where: { sessionId } })
      if (attendanceCount > 0) {
        fail(409, 'SESSION_LOCKED', 'Sessions with recorded attendance cannot be cancelled.')
      }

      // Already cancelled: keep idempotent without emitting a duplicate outbox event.
      if (current.cancelledAt !== null) {
        if (idempotencyKey) {
          await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, sessionId, now)
        }
        return toStaffSessionDto(current)
      }

      const updated = await tx.classSession.update({
        where: { id: sessionId },
        data: { cancelledAt: now },
      })

      await this.recordCancellations(tx, actor, [sessionId], now)

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, sessionId, now)
      }

      return toStaffSessionDto(updated)
    })
  }

  async listMySessions(
    actor: Principal,
    query: { from?: unknown; until?: unknown; batchId?: unknown; includeCancelled?: unknown },
  ): Promise<{ items: StudentSessionDto[] }> {
    const includeCancelled = parseBooleanQuery(query.includeCancelled, false, 'includeCancelled')
    const filterBatchId = query.batchId === undefined ? undefined : parseUuid(query.batchId, 'batchId')

    const student = await this.db.student.findUnique({
      where: { accountId: actor.accountId },
      select: { id: true },
    })
    if (!student) {
      if (filterBatchId) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
      return { items: [] }
    }

    const now = new Date()
    const fromInstant = parseRangeBound(query.from, 'from', 'UTC', false) ?? now
    const untilInstant = parseRangeBound(query.until, 'until', 'UTC', true)
    if (untilInstant && untilInstant <= fromInstant) {
      fail(400, 'INVALID_INPUT', 'until must be after from.')
    }

    const enrollments = await this.db.enrollment.findMany({
      where: {
        studentId: student.id,
        // Pending or withdrawn selections have startsAt = null and never grant schedule access.
        startsAt: { not: null },
        ...(filterBatchId !== undefined && { batchId: filterBatchId }),
        OR: [{ endsAt: null }, { endsAt: { gt: fromInstant } }],
      },
      select: { batchId: true, startsAt: true, endsAt: true },
    })

    if (enrollments.length === 0) {
      if (filterBatchId) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
      return { items: [] }
    }

    const batchIds = [...new Set(enrollments.map(e => e.batchId))]
    const sessions = await this.db.classSession.findMany({
      where: {
        batchId: { in: batchIds },
        ...(!includeCancelled && { cancelledAt: null }),
        endsAt: { gt: fromInstant },
        ...(untilInstant !== undefined && { startsAt: { lt: untilInstant } }),
      },
      include: {
        batch: {
          select: {
            id: true,
            name: true,
            level: true,
            medium: true,
            timeZone: true,
          },
        },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    })

    // Return only occurrences covered by an activated enrollment period for that batch.
    const visible = sessions.filter(session =>
      enrollments.some(
        e =>
          e.batchId === session.batchId &&
          e.startsAt !== null &&
          e.startsAt <= session.startsAt &&
          (e.endsAt === null || session.startsAt < e.endsAt),
      ),
    )

    return {
      items: visible.map(session => ({
        id: session.id,
        batchId: session.batchId,
        batchName: session.batch.name,
        classLevel: LEVEL_TO_CLASS[session.batch.level],
        medium: session.batch.medium,
        startsAt: session.startsAt.toISOString(),
        endsAt: session.endsAt.toISOString(),
        closesAt: session.closesAt.toISOString(),
        timeZone: session.batch.timeZone,
        cancelledAt: session.cancelledAt ? session.cancelledAt.toISOString() : null,
      })),
    }
  }
}
