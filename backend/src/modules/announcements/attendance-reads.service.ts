import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Prisma, Result } from '../../generated/prisma/client'
import {
  addDaysToDateStr,
  parseDateOnly,
  parseIsoInstant,
  parseUuid,
  startOfLocalDayUtc,
} from '../batches/schedule.utils'
import {
  decodeCursor,
  encodeCursor,
  parseLimit,
  toBatchSummaryDto,
  type BatchSummaryDto,
} from '../directory/directory.utils'
import { fail, type Principal } from '../identity/identity.service'
import { AnnouncementsAccess } from './announcements-access'

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'UNMARKED'

export type AttendanceTotalsDto = {
  eligible: number
  present: number
  absent: number
  unmarked: number
}

export type StaffBatchSessionAttendanceDto = {
  sessionId: string
  startsAt: string
  endsAt: string
  closesAt: string
  closedAt: string | null
  cancelledAt: string | null
  state: 'CANCELLED' | 'CLOSED' | 'OPEN'
  totals: AttendanceTotalsDto
  students: Array<{
    enrollmentId: string
    studentId: string
    name: string | null
    status: AttendanceStatus
    recordedAt: string | null
  }>
}

export type StaffBatchAttendanceDto = {
  batch: BatchSummaryDto
  date: string
  timeZone: string
  sessions: StaffBatchSessionAttendanceDto[]
}

export type StudentAttendanceItemDto = {
  sessionId: string
  batchId: string
  batchName: string
  startsAt: string
  endsAt: string
  closedAt: string | null
  status: AttendanceStatus
  recordedAt: string | null
}

export type StudentAttendanceHistoryDto = {
  studentId: string
  batchId: string | null
  items: StudentAttendanceItemDto[]
  nextCursor: string | null
  totals: AttendanceTotalsDto
}

const BATCH_SUMMARY_SELECT = {
  id: true,
  name: true,
  level: true,
  medium: true,
  defaultStartTime: true,
  defaultEndTime: true,
  defaultWeekdays: true,
  startsOn: true,
  endsOn: true,
  timeZone: true,
} satisfies Prisma.BatchSelect

function parseDateOrInstant(
  value: unknown,
  label: string,
  timeZone: string,
  endOfDay: boolean,
): Date | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const { str } = parseDateOnly(value, label)
    return endOfDay
      ? startOfLocalDayUtc(addDaysToDateStr(str, 1), timeZone)
      : startOfLocalDayUtc(str, timeZone)
  }
  return parseIsoInstant(value, label)
}

@Injectable()
export class AttendanceReadsService {
  constructor(
    private db: PrismaService,
    private access: AnnouncementsAccess,
  ) {}

  async getStaffBatchAttendance(
    actor: Principal,
    rawBatchId: string,
    rawDate: unknown,
  ): Promise<StaffBatchAttendanceDto> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    const { str: dateStr } = parseDateOnly(rawDate, 'date')

    // Check active teaching assignment / admin role before reading batch existence.
    await this.access.assertCanAccessBatch(actor, batchId)

    const batch = await this.db.batch.findUnique({
      where: { id: batchId },
      select: BATCH_SUMMARY_SELECT,
    })
    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

    const dayStartUtc = startOfLocalDayUtc(dateStr, batch.timeZone)
    const dayEndUtc = startOfLocalDayUtc(addDaysToDateStr(dateStr, 1), batch.timeZone)

    const sessions = await this.db.$transaction(async tx => {
      const daySessions = await tx.classSession.findMany({
        where: {
          batchId,
          startsAt: { gte: dayStartUtc, lt: dayEndUtc },
        },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          closesAt: true,
          closedAt: true,
          cancelledAt: true,
        },
      })

      if (daySessions.length === 0) return []

      const activeDaySessions = daySessions.filter(s => s.cancelledAt === null)
      if (activeDaySessions.length === 0) {
        return daySessions.map<StaffBatchSessionAttendanceDto>(session => ({
          sessionId: session.id,
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          closesAt: session.closesAt.toISOString(),
          closedAt: session.closedAt ? session.closedAt.toISOString() : null,
          cancelledAt: session.cancelledAt!.toISOString(),
          state: 'CANCELLED',
          totals: { eligible: 0, present: 0, absent: 0, unmarked: 0 },
          students: [],
        }))
      }

      const minStart = activeDaySessions[0].startsAt
      const maxStart = activeDaySessions[activeDaySessions.length - 1].startsAt

      const enrollments = await tx.enrollment.findMany({
        where: {
          batchId,
          startsAt: { not: null, lte: maxStart },
          OR: [{ endsAt: null }, { endsAt: { gt: minStart } }],
        },
        select: {
          id: true,
          studentId: true,
          startsAt: true,
          endsAt: true,
          student: {
            select: {
              id: true,
              account: { select: { name: true } },
            },
          },
        },
      })

      // Never select evidenceId, photos, or location fields.
      const marks = await tx.attendance.findMany({
        where: {
          sessionId: { in: activeDaySessions.map(s => s.id) },
          batchId,
        },
        select: {
          sessionId: true,
          enrollmentId: true,
          result: true,
          recordedAt: true,
        },
      })

      const markMap = new Map<string, { result: Result; recordedAt: Date }>()
      for (const mark of marks) {
        markMap.set(`${mark.sessionId}:${mark.enrollmentId}`, {
          result: mark.result,
          recordedAt: mark.recordedAt,
        })
      }

      return daySessions.map<StaffBatchSessionAttendanceDto>(session => {
        if (session.cancelledAt !== null) {
          return {
            sessionId: session.id,
            startsAt: session.startsAt.toISOString(),
            endsAt: session.endsAt.toISOString(),
            closesAt: session.closesAt.toISOString(),
            closedAt: session.closedAt ? session.closedAt.toISOString() : null,
            cancelledAt: session.cancelledAt.toISOString(),
            state: 'CANCELLED',
            totals: { eligible: 0, present: 0, absent: 0, unmarked: 0 },
            students: [],
          }
        }

        const eligible = enrollments.filter(
          e =>
            e.startsAt !== null &&
            e.startsAt <= session.startsAt &&
            (e.endsAt === null || session.startsAt < e.endsAt),
        )

        let present = 0
        let absent = 0
        let unmarked = 0

        const students = eligible
          .map(e => {
            const mark = markMap.get(`${session.id}:${e.id}`)
            let status: AttendanceStatus
            if (!mark) {
              status = 'UNMARKED'
              unmarked++
            } else if (mark.result === Result.PRESENT) {
              status = 'PRESENT'
              present++
            } else {
              status = 'ABSENT'
              absent++
            }
            return {
              enrollmentId: e.id,
              studentId: e.studentId,
              name: e.student.account.name,
              status,
              recordedAt: mark ? mark.recordedAt.toISOString() : null,
            }
          })
          .sort((a, b) => {
            const aName = a.name ?? '\uffff'
            const bName = b.name ?? '\uffff'
            const cmp = aName.localeCompare(bName)
            if (cmp !== 0) return cmp
            return a.studentId.localeCompare(b.studentId)
          })

        return {
          sessionId: session.id,
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          closesAt: session.closesAt.toISOString(),
          closedAt: session.closedAt ? session.closedAt.toISOString() : null,
          cancelledAt: null,
          state: session.closedAt !== null ? 'CLOSED' : 'OPEN',
          totals: {
            eligible: students.length,
            present,
            absent,
            unmarked,
          },
          students,
        }
      })
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    return {
      batch: toBatchSummaryDto(batch),
      date: dateStr,
      timeZone: batch.timeZone,
      sessions,
    }
  }

  async getStudentAttendance(
    actor: Principal,
    rawStudentId: string,
    query: { batchId?: unknown; from?: unknown; until?: unknown; limit?: unknown; cursor?: unknown },
  ): Promise<StudentAttendanceHistoryDto> {
    const studentId = parseUuid(rawStudentId, 'student ID')
    const batchIdFilter = query.batchId === undefined ? undefined : parseUuid(query.batchId, 'batchId')
    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const now = new Date()
    const enrollments = await this.access.resolveStudentAttendanceScope(actor, studentId, batchIdFilter, now)

    const tz = batchIdFilter !== undefined && enrollments.length > 0 ? enrollments[0].timeZone : 'UTC'
    const fromInstant = parseDateOrInstant(query.from, 'from', tz, false)
    const untilInstant = parseDateOrInstant(query.until, 'until', tz, true)
    if (fromInstant && untilInstant && untilInstant <= fromInstant) {
      fail(400, 'INVALID_INPUT', 'until must be after from.')
    }

    if (enrollments.length === 0) {
      return {
        studentId,
        batchId: batchIdFilter ?? null,
        items: [],
        nextCursor: null,
        totals: { eligible: 0, present: 0, absent: 0, unmarked: 0 },
      }
    }

    const enrollmentWindowClauses: Prisma.ClassSessionWhereInput[] = enrollments.map(e => ({
      batchId: e.batchId,
      startsAt: {
        gte: e.startsAt,
        ...(e.endsAt !== null && { lt: e.endsAt }),
      },
    }))

    const timeFilter: Prisma.ClassSessionWhereInput[] = []
    if (fromInstant !== undefined) timeFilter.push({ startsAt: { gte: fromInstant } })
    if (untilInstant !== undefined) timeFilter.push({ startsAt: { lt: untilInstant } })

    const baseSessionWhere: Prisma.ClassSessionWhereInput = {
      cancelledAt: null,
      AND: [{ OR: enrollmentWindowClauses }, ...timeFilter],
    }

    const cursorWhere: Prisma.ClassSessionWhereInput = cursor
      ? {
          OR: [
            { startsAt: { lt: cursor.date } },
            { startsAt: cursor.date, id: { lt: cursor.id } },
          ],
        }
      : {}

    const enrollmentIds = enrollments.map(e => e.id)

    const { eligible, present, absent, rows } = await this.db.$transaction(async tx => {
      const [eligibleCount, presentCount, absentCount, pageCandidates] = await Promise.all([
        tx.classSession.count({ where: baseSessionWhere }),
        tx.attendance.count({
          where: {
            enrollmentId: { in: enrollmentIds },
            result: Result.PRESENT,
            session: baseSessionWhere,
          },
        }),
        tx.attendance.count({
          where: {
            enrollmentId: { in: enrollmentIds },
            result: Result.ABSENT,
            session: baseSessionWhere,
          },
        }),
        tx.classSession.findMany({
          where: cursor ? { AND: [baseSessionWhere, cursorWhere] } : baseSessionWhere,
          orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          select: {
            id: true,
            batchId: true,
            startsAt: true,
            endsAt: true,
            closedAt: true,
            batch: { select: { name: true } },
            marks: {
              where: { enrollmentId: { in: enrollmentIds } },
              select: { result: true, recordedAt: true },
            },
          },
        }),
      ])
      return {
        eligible: eligibleCount,
        present: presentCount,
        absent: absentCount,
        rows: pageCandidates,
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const last = pageRows[pageRows.length - 1]
    const nextCursor = hasMore && last ? encodeCursor(last.startsAt, last.id) : null

    const items: StudentAttendanceItemDto[] = pageRows.map(session => {
      const mark = session.marks[0]
      return {
        sessionId: session.id,
        batchId: session.batchId,
        batchName: session.batch.name,
        startsAt: session.startsAt.toISOString(),
        endsAt: session.endsAt.toISOString(),
        closedAt: session.closedAt ? session.closedAt.toISOString() : null,
        status: !mark ? 'UNMARKED' : mark.result === Result.PRESENT ? 'PRESENT' : 'ABSENT',
        recordedAt: mark ? mark.recordedAt.toISOString() : null,
      }
    })

    return {
      studentId,
      batchId: batchIdFilter ?? null,
      items,
      nextCursor,
      totals: {
        eligible,
        present,
        absent,
        unmarked: Math.max(0, eligible - present - absent),
      },
    }
  }
}
