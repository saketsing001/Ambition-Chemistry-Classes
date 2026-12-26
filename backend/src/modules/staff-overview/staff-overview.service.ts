import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Medium, Prisma, Result, Role } from '../../generated/prisma/client'
import { activeEnrollmentWhere } from '../access/access.filters'
import { StaffAccessService } from '../access/staff-access.service'
import {
  addDaysToDateStr,
  formatDateOnly,
  formatTimeOfDay,
  LEVEL_TO_CLASS,
  parseBooleanQuery,
  parseClassLevel,
  parseDateOnly,
  parseMedium,
  parseUuid,
  startOfLocalDayUtc,
  utcDateToLocalDateStr,
  type ClassLevel,
} from '../batches/schedule.utils'
import type { FeePlanDto } from '../batches/batches.service'
import type { BatchSummaryDto } from '../directory/directory.utils'
import { fail, type Principal } from '../identity/identity.service'

const DEFAULT_OVERVIEW_TIME_ZONE = 'Asia/Kolkata'
const TREND_WEEKS = 6

export type StaffBatchTeacherDto = {
  id: string
  name: string | null
}

export type StaffBatchListItemDto = BatchSummaryDto & {
  archivedAt: string | null
  activeStudentCount: number
  planCount: number
  plans: FeePlanDto[] | null
  teachers: StaffBatchTeacherDto[]
}

export type StaffBatchListResponseDto = {
  items: StaffBatchListItemDto[]
  total: number
}

export type RateMetricDto = {
  eligible: number
  percent: number | null
}

export type AttendanceRateDto = RateMetricDto & {
  present: number
}

export type HomeworkRateDto = RateMetricDto & {
  completed: number
}

export type OverviewClassState = 'SCHEDULED' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED'

export type OverviewClassSessionDto = {
  sessionId: string
  batchId: string
  batchName: string
  classLevel: ClassLevel
  medium: Medium
  startsAt: string
  endsAt: string
  closesAt: string
  timeZone: string
  state: OverviewClassState
  teacherName: string | null
  rescheduledAt: string | null
  closedAt: string | null
  cancelledAt: string | null
}

export type OverviewWeeklyTrendDto = {
  weekStart: string
  label: string
  attendance: AttendanceRateDto
  homework: HomeworkRateDto
}

export type OverviewAnnouncementDto = {
  id: string
  title: string
  body: string
  createdAt: string
  authorName: string | null
  studentTargetCount: number
  batchTargetCount: number
}

export type StaffOverviewDto = {
  role: 'ADMIN' | 'TEACHER'
  staffName: string | null
  date: string
  timeZone: string
  period: {
    from: string
    until: string
  }
  counts: {
    activeStudentCount: number
    activeBatchCount: number
  }
  attendance: AttendanceRateDto
  homework: HomeworkRateDto
  upNext: OverviewClassSessionDto | null
  todaysClasses: OverviewClassSessionDto[]
  weeklyTrends: OverviewWeeklyTrendDto[]
  announcementsAvailable: boolean
  recentAnnouncements: OverviewAnnouncementDto[]
}

const activePlansInclude = {
  plans: {
    where: { retiredAt: null },
    orderBy: [{ kind: 'asc' as const }, { version: 'desc' as const }],
    include: {
      parts: {
        orderBy: { sequence: 'asc' as const },
      },
    },
  },
}

type BatchWithActivePlans = Prisma.BatchGetPayload<{ include: typeof activePlansInclude }>

function computePercent(numerator: number, eligible: number): number | null {
  if (eligible === 0) return null
  return Math.round((numerator / eligible) * 10000) / 100
}

function toPlansDto(plans: BatchWithActivePlans['plans']): FeePlanDto[] {
  return plans.map(plan => ({
    id: plan.id,
    kind: plan.kind,
    version: plan.version,
    totalPaise: plan.totalPaise.toString(),
    parts: plan.parts.map(part => ({
      sequence: part.sequence,
      amountPaise: part.amountPaise.toString(),
      dueOn: formatDateOnly(part.dueOn),
    })),
  }))
}

function toStaffBatchItem(
  batch: BatchWithActivePlans,
  activeStudentCount: number,
  includePlans: boolean,
  teachers: StaffBatchTeacherDto[],
): StaffBatchListItemDto {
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
    archivedAt: batch.archivedAt ? batch.archivedAt.toISOString() : null,
    activeStudentCount,
    planCount: batch.plans.length,
    plans: includePlans ? toPlansDto(batch.plans) : null,
    teachers,
  }
}

function mondayOfWeek(dateStr: string): string {
  const { date } = parseDateOnly(dateStr, 'date')
  const day = date.getUTCDay()
  const diffToMonday = day === 0 ? -6 : 1 - day
  return addDaysToDateStr(dateStr, diffToMonday)
}

function formatWeekLabel(weekStart: string): string {
  const { date } = parseDateOnly(weekStart, 'weekStart')
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function deriveSessionState(
  session: { startsAt: Date; endsAt: Date; closedAt: Date | null; cancelledAt: Date | null },
  now: Date,
): OverviewClassState {
  if (session.cancelledAt !== null) return 'CANCELLED'
  if (session.closedAt !== null) return 'CLOSED'
  if (session.startsAt <= now && session.endsAt > now) return 'IN_PROGRESS'
  return 'SCHEDULED'
}

function enrollmentCovers(
  enrollment: { startsAt: Date | null; endsAt: Date | null },
  instant: Date,
): boolean {
  if (enrollment.startsAt === null) return false
  return enrollment.startsAt <= instant && (enrollment.endsAt === null || enrollment.endsAt > instant)
}

export function isBatchCurrentlyRunning(
  batch: {
    archivedAt: Date | null
    startsOn: Date
    endsOn: Date | null
    timeZone: string
  },
  referenceDateOrInstant: Date | string,
): boolean {
  if (batch.archivedAt !== null) return false
  const localDateStr =
    typeof referenceDateOrInstant === 'string'
      ? referenceDateOrInstant
      : utcDateToLocalDateStr(referenceDateOrInstant, batch.timeZone)
  const startsOnStr = formatDateOnly(batch.startsOn)
  const endsOnStr = batch.endsOn ? formatDateOnly(batch.endsOn) : null
  return startsOnStr <= localDateStr && (endsOnStr === null || endsOnStr >= localDateStr)
}

@Injectable()
export class StaffOverviewService {
  constructor(
    private readonly db: PrismaService,
    private readonly staffAccess: StaffAccessService,
  ) {}

  async listStaffBatches(
    actor: Principal,
    query: { includeArchived?: unknown; classLevel?: unknown; medium?: unknown },
  ): Promise<StaffBatchListResponseDto> {
    const includeArchived = parseBooleanQuery(query.includeArchived, true, 'includeArchived')
    const level = query.classLevel === undefined ? undefined : parseClassLevel(query.classLevel).level
    const medium = query.medium === undefined ? undefined : parseMedium(query.medium)

    const now = new Date()
    const scope = await this.staffAccess.getStaffBatchScope(actor, now)

    if (!scope.isAdmin && scope.batchIds.length === 0) {
      return { items: [], total: 0 }
    }

    const where: Prisma.BatchWhereInput = {
      ...(!scope.isAdmin && { id: { in: scope.batchIds } }),
      ...(!includeArchived && { archivedAt: null }),
      ...(level !== undefined && { level }),
      ...(medium !== undefined && { medium }),
    }

    const [batches, enrollmentGroups, assignments] = await this.db.$transaction([
      this.db.batch.findMany({
        where,
        orderBy: [{ archivedAt: 'asc' }, { startsOn: 'asc' }, { id: 'asc' }],
        include: activePlansInclude,
      }),
      this.db.enrollment.groupBy({
        by: ['batchId', 'studentId'],
        where: {
          ...(!scope.isAdmin && { batchId: { in: scope.batchIds } }),
          ...activeEnrollmentWhere(now),
        },
        _count: { _all: true },
        orderBy: [{ batchId: 'asc' }, { studentId: 'asc' }],
      }),
      this.db.teachingAssignment.findMany({
        where: {
          ...(!scope.isAdmin && { batchId: { in: scope.batchIds } }),
          grantedAt: { lte: now },
          revokedAt: null,
        },
        orderBy: [{ grantedAt: 'asc' }, { teacherId: 'asc' }],
        select: {
          batchId: true,
          teacher: { select: { id: true, name: true } },
        },
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    const activeCountByBatch = new Map<string, number>()
    for (const row of enrollmentGroups) {
      activeCountByBatch.set(row.batchId, (activeCountByBatch.get(row.batchId) ?? 0) + 1)
    }

    const teachersByBatch = new Map<string, StaffBatchTeacherDto[]>()
    const seenTeacherByBatch = new Map<string, Set<string>>()
    for (const assignment of assignments) {
      let seen = seenTeacherByBatch.get(assignment.batchId)
      if (!seen) {
        seen = new Set<string>()
        seenTeacherByBatch.set(assignment.batchId, seen)
      }
      if (seen.has(assignment.teacher.id)) continue
      seen.add(assignment.teacher.id)
      const list = teachersByBatch.get(assignment.batchId) ?? []
      list.push({ id: assignment.teacher.id, name: assignment.teacher.name })
      teachersByBatch.set(assignment.batchId, list)
    }

    const items = batches.map(batch =>
      toStaffBatchItem(
        batch,
        activeCountByBatch.get(batch.id) ?? 0,
        scope.isAdmin,
        teachersByBatch.get(batch.id) ?? [],
      ),
    )

    return { items, total: items.length }
  }

  async getStaffBatch(actor: Principal, rawBatchId: string): Promise<StaffBatchListItemDto> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    // Enforce teaching assignment / admin role before reading batch existence.
    await this.staffAccess.assertCanAccessBatch(actor, batchId)
    const isAdmin = actor.role === Role.ADMIN
    const now = new Date()

    const [batch, activeStudents, assignments] = await this.db.$transaction([
      this.db.batch.findUnique({
        where: { id: batchId },
        include: activePlansInclude,
      }),
      this.db.enrollment.groupBy({
        by: ['studentId'],
        where: {
          batchId,
          ...activeEnrollmentWhere(now),
        },
        _count: { _all: true },
        orderBy: { studentId: 'asc' },
      }),
      this.db.teachingAssignment.findMany({
        where: {
          batchId,
          grantedAt: { lte: now },
          revokedAt: null,
        },
        orderBy: [{ grantedAt: 'asc' }, { teacherId: 'asc' }],
        select: {
          teacher: { select: { id: true, name: true } },
        },
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
    const seenTeachers = new Set<string>()
    const teachers: StaffBatchTeacherDto[] = []
    for (const a of assignments) {
      if (seenTeachers.has(a.teacher.id)) continue
      seenTeachers.add(a.teacher.id)
      teachers.push({ id: a.teacher.id, name: a.teacher.name })
    }
    return toStaffBatchItem(batch, activeStudents.length, isAdmin, teachers)
  }

  async getOverview(actor: Principal, query: { date?: unknown }): Promise<StaffOverviewDto> {
    if (actor.role !== Role.ADMIN && actor.role !== Role.TEACHER) {
      fail(403, 'FORBIDDEN', 'Access denied.')
    }
    const role: 'ADMIN' | 'TEACHER' = actor.role === Role.ADMIN ? 'ADMIN' : 'TEACHER'
    const now = new Date()
    const scope = await this.staffAccess.getStaffBatchScope(actor, now)

    const referenceTimeZone = DEFAULT_OVERVIEW_TIME_ZONE
    const explicitDate = query.date !== undefined
    const dateStr = explicitDate
      ? parseDateOnly(query.date, 'date').str
      : utcDateToLocalDateStr(now, referenceTimeZone)
    const activeBatchReference: Date | string = explicitDate ? dateStr : now

    const currentWeekStart = mondayOfWeek(dateStr)
    const periodFrom = addDaysToDateStr(currentWeekStart, -(TREND_WEEKS - 1) * 7)
    const periodUntil = addDaysToDateStr(currentWeekStart, 7)

    const weekStarts: string[] = []
    for (let i = 0; i < TREND_WEEKS; i++) {
      weekStarts.push(addDaysToDateStr(periodFrom, i * 7))
    }

    const emptyTrends: OverviewWeeklyTrendDto[] = weekStarts.map(weekStart => ({
      weekStart,
      label: formatWeekLabel(weekStart),
      attendance: { present: 0, eligible: 0, percent: null },
      homework: { completed: 0, eligible: 0, percent: null },
    }))

    const announcementsAvailable = scope.isAdmin

    if (!scope.isAdmin && scope.batchIds.length === 0) {
      const account = await this.db.account.findUnique({
        where: { id: actor.accountId },
        select: { name: true },
      })
      return {
        role,
        staffName: account?.name ?? null,
        date: dateStr,
        timeZone: referenceTimeZone,
        period: { from: periodFrom, until: periodUntil },
        counts: { activeStudentCount: 0, activeBatchCount: 0 },
        attendance: { present: 0, eligible: 0, percent: null },
        homework: { completed: 0, eligible: 0, percent: null },
        upNext: null,
        todaysClasses: [],
        weeklyTrends: emptyTrends,
        announcementsAvailable: false,
        recentAnnouncements: [],
      }
    }

    return this.db.$transaction(async tx => {
      const [actorAccount, batches] = await Promise.all([
        tx.account.findUnique({
          where: { id: actor.accountId },
          select: { name: true },
        }),
        tx.batch.findMany({
          where: scope.isAdmin ? {} : { id: { in: scope.batchIds } },
          select: {
            id: true,
            name: true,
            level: true,
            medium: true,
            startsOn: true,
            endsOn: true,
            timeZone: true,
            archivedAt: true,
          },
        }),
      ])
      const staffName = actorAccount?.name ?? null

      const permittedBatchIds = batches.map(b => b.id)
      const unarchivedBatchIds = batches.filter(b => b.archivedAt === null).map(b => b.id)
      const runningBatchIds = batches
        .filter(b => isBatchCurrentlyRunning(b, activeBatchReference))
        .map(b => b.id)
      const batchById = new Map(batches.map(b => [b.id, b]))

      if (permittedBatchIds.length === 0) {
        const recentAnnouncements = announcementsAvailable
          ? await this.loadRecentAnnouncements(tx)
          : []
        return {
          role,
          staffName,
          date: dateStr,
          timeZone: referenceTimeZone,
          period: { from: periodFrom, until: periodUntil },
          counts: { activeStudentCount: 0, activeBatchCount: 0 },
          attendance: { present: 0, eligible: 0, percent: null },
          homework: { completed: 0, eligible: 0, percent: null },
          upNext: null,
          todaysClasses: [],
          weeklyTrends: emptyTrends,
          announcementsAvailable,
          recentAnnouncements,
        }
      }

      // Compute per-batch UTC bounds for `dateStr` and the 6-week window in each batch's time zone.
      const dayBoundsByBatch = new Map<string, { start: Date; end: Date }>()
      const weekBoundsByBatch = new Map<string, Array<{ start: Date; end: Date }>>()
      let minWindowUtc = new Date(8640000000000000)
      let maxWindowUtc = new Date(-8640000000000000)
      let minDayUtc = new Date(8640000000000000)
      let maxDayUtc = new Date(-8640000000000000)

      for (const batch of batches) {
        const dayStart = startOfLocalDayUtc(dateStr, batch.timeZone)
        const dayEnd = startOfLocalDayUtc(addDaysToDateStr(dateStr, 1), batch.timeZone)
        dayBoundsByBatch.set(batch.id, { start: dayStart, end: dayEnd })
        if (dayStart < minDayUtc) minDayUtc = dayStart
        if (dayEnd > maxDayUtc) maxDayUtc = dayEnd

        const bounds: Array<{ start: Date; end: Date }> = []
        for (const weekStart of weekStarts) {
          const start = startOfLocalDayUtc(weekStart, batch.timeZone)
          const end = startOfLocalDayUtc(addDaysToDateStr(weekStart, 7), batch.timeZone)
          bounds.push({ start, end })
          if (start < minWindowUtc) minWindowUtc = start
          if (end > maxWindowUtc) maxWindowUtc = end
        }
        weekBoundsByBatch.set(batch.id, bounds)
      }

      const [
        activeEnrollmentStudents,
        candidateTodaySessions,
        upNextSession,
        closedSessionsInWindow,
        assignmentsInWindow,
        recentAnnouncements,
      ] = await Promise.all([
        runningBatchIds.length > 0
          ? tx.enrollment.groupBy({
              by: ['studentId'],
              where: {
                batchId: { in: runningBatchIds },
                ...activeEnrollmentWhere(now),
              },
              _count: { _all: true },
              orderBy: { studentId: 'asc' },
            })
          : Promise.resolve([]),
        tx.classSession.findMany({
          where: {
            batchId: { in: permittedBatchIds },
            startsAt: { gte: minDayUtc, lt: maxDayUtc },
          },
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            batchId: true,
            startsAt: true,
            endsAt: true,
            closesAt: true,
            rescheduledAt: true,
            closedAt: true,
            cancelledAt: true,
            teacher: { select: { name: true } },
          },
        }),
        unarchivedBatchIds.length > 0
          ? tx.classSession.findFirst({
              where: {
                batchId: { in: unarchivedBatchIds },
                cancelledAt: null,
                closedAt: null,
                endsAt: { gt: now },
              },
              orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                batchId: true,
                startsAt: true,
                endsAt: true,
                closesAt: true,
                rescheduledAt: true,
                closedAt: true,
                cancelledAt: true,
                teacher: { select: { name: true } },
              },
            })
          : Promise.resolve(null),
        tx.classSession.findMany({
          where: {
            batchId: { in: permittedBatchIds },
            cancelledAt: null,
            closedAt: { not: null, lte: now },
            startsAt: { gte: minWindowUtc, lt: maxWindowUtc },
          },
          select: {
            id: true,
            batchId: true,
            startsAt: true,
            marks: {
              select: {
                result: true,
                enrollment: {
                  select: { startsAt: true, endsAt: true },
                },
              },
            },
          },
        }),
        tx.assignment.findMany({
          where: {
            batchId: { in: permittedBatchIds },
            publishedAt: { not: null, lte: now },
            cancelledAt: null,
            AND: [
              { dueAt: { gte: minWindowUtc, lt: maxWindowUtc } },
              { dueAt: { lte: now } },
            ],
          },
          select: {
            id: true,
            batchId: true,
            dueAt: true,
          },
        }),
        announcementsAvailable
          ? this.loadRecentAnnouncements(tx)
          : Promise.resolve([] as OverviewAnnouncementDto[]),
      ])

      const toOverviewClass = (row: {
        id: string
        batchId: string
        startsAt: Date
        endsAt: Date
        closesAt: Date
        rescheduledAt: Date | null
        closedAt: Date | null
        cancelledAt: Date | null
        teacher: { name: string | null } | null
      }): OverviewClassSessionDto => {
        const batch = batchById.get(row.batchId)!
        return {
          sessionId: row.id,
          batchId: row.batchId,
          batchName: batch.name,
          classLevel: LEVEL_TO_CLASS[batch.level],
          medium: batch.medium,
          startsAt: row.startsAt.toISOString(),
          endsAt: row.endsAt.toISOString(),
          closesAt: row.closesAt.toISOString(),
          timeZone: batch.timeZone,
          state: deriveSessionState(row, now),
          teacherName: row.teacher?.name ?? null,
          rescheduledAt: row.rescheduledAt ? row.rescheduledAt.toISOString() : null,
          closedAt: row.closedAt ? row.closedAt.toISOString() : null,
          cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
        }
      }

      const todaysClasses = candidateTodaySessions
        .filter(session => {
          const bounds = dayBoundsByBatch.get(session.batchId)
          return bounds !== undefined && session.startsAt >= bounds.start && session.startsAt < bounds.end
        })
        .map(toOverviewClass)

      const upNext = upNextSession ? toOverviewClass(upNextSession) : null

      // Bucket attendance counts strictly by eligible enrollment-covered marks per batch-local week.
      const attendanceBuckets = weekStarts.map(() => ({ present: 0, eligible: 0 }))
      for (const session of closedSessionsInWindow) {
        const bounds = weekBoundsByBatch.get(session.batchId)
        if (!bounds) continue
        const weekIndex = bounds.findIndex(w => session.startsAt >= w.start && session.startsAt < w.end)
        if (weekIndex === -1) continue

        for (const mark of session.marks) {
          if (!enrollmentCovers(mark.enrollment, session.startsAt)) continue
          if (mark.result === Result.PRESENT) {
            attendanceBuckets[weekIndex].present++
            attendanceBuckets[weekIndex].eligible++
          } else if (mark.result === Result.ABSENT) {
            attendanceBuckets[weekIndex].eligible++
          }
        }
      }

      // Bucket homework counts strictly matching CourseworkCountsService semantics per student per batch-local week.
      const homeworkBuckets = weekStarts.map(() => ({ completed: 0, eligible: 0 }))
      const eligibleAssignments: Array<{ id: string; batchId: string; dueAt: Date; weekIndex: number }> = []
      for (const assignment of assignmentsInWindow) {
        const bounds = weekBoundsByBatch.get(assignment.batchId)
        if (!bounds) continue
        const weekIndex = bounds.findIndex(w => assignment.dueAt >= w.start && assignment.dueAt < w.end)
        if (weekIndex === -1) continue
        eligibleAssignments.push({ ...assignment, weekIndex })
      }

      if (eligibleAssignments.length > 0) {
        const assignmentBatchIds = [...new Set(eligibleAssignments.map(a => a.batchId))]
        const assignmentIds = eligibleAssignments.map(a => a.id)
        const [enrollments, submissions] = await Promise.all([
          tx.enrollment.findMany({
            where: {
              batchId: { in: assignmentBatchIds },
              startsAt: { not: null, lte: now },
            },
            orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              batchId: true,
              studentId: true,
              startsAt: true,
              endsAt: true,
            },
          }),
          tx.submission.findMany({
            where: {
              assignmentId: { in: assignmentIds },
              batchId: { in: assignmentBatchIds },
              submittedAt: { lte: now },
            },
            select: {
              assignmentId: true,
              enrollmentId: true,
              completedAt: true,
            },
          }),
        ])

        const enrollmentsByBatch = new Map<string, typeof enrollments>()
        for (const enrollment of enrollments) {
          const list = enrollmentsByBatch.get(enrollment.batchId) ?? []
          list.push(enrollment)
          enrollmentsByBatch.set(enrollment.batchId, list)
        }

        const completedKeys = new Set<string>()
        for (const submission of submissions) {
          if (submission.completedAt && submission.completedAt <= now) {
            completedKeys.add(`${submission.assignmentId}:${submission.enrollmentId}`)
          }
        }

        for (const assignment of eligibleAssignments) {
          const batchEnrollments = enrollmentsByBatch.get(assignment.batchId) ?? []
          const seenStudents = new Set<string>()
          for (const enrollment of batchEnrollments) {
            if (!enrollmentCovers(enrollment, assignment.dueAt)) continue
            if (seenStudents.has(enrollment.studentId)) continue
            seenStudents.add(enrollment.studentId)
            homeworkBuckets[assignment.weekIndex].eligible++
            if (completedKeys.has(`${assignment.id}:${enrollment.id}`)) {
              homeworkBuckets[assignment.weekIndex].completed++
            }
          }
        }
      }

      let totalPresent = 0
      let totalAttendanceEligible = 0
      let totalCompleted = 0
      let totalHomeworkEligible = 0

      const weeklyTrends: OverviewWeeklyTrendDto[] = weekStarts.map((weekStart, idx) => {
        const att = attendanceBuckets[idx]
        const hw = homeworkBuckets[idx]
        totalPresent += att.present
        totalAttendanceEligible += att.eligible
        totalCompleted += hw.completed
        totalHomeworkEligible += hw.eligible
        return {
          weekStart,
          label: formatWeekLabel(weekStart),
          attendance: {
            present: att.present,
            eligible: att.eligible,
            percent: computePercent(att.present, att.eligible),
          },
          homework: {
            completed: hw.completed,
            eligible: hw.eligible,
            percent: computePercent(hw.completed, hw.eligible),
          },
        }
      })

      return {
        role,
        staffName,
        date: dateStr,
        timeZone: referenceTimeZone,
        period: { from: periodFrom, until: periodUntil },
        counts: {
          activeStudentCount: activeEnrollmentStudents.length,
          activeBatchCount: runningBatchIds.length,
        },
        attendance: {
          present: totalPresent,
          eligible: totalAttendanceEligible,
          percent: computePercent(totalPresent, totalAttendanceEligible),
        },
        homework: {
          completed: totalCompleted,
          eligible: totalHomeworkEligible,
          percent: computePercent(totalCompleted, totalHomeworkEligible),
        },
        upNext,
        todaysClasses,
        weeklyTrends,
        announcementsAvailable,
        recentAnnouncements,
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
  }

  private async loadRecentAnnouncements(
    tx: Prisma.TransactionClient,
  ): Promise<OverviewAnnouncementDto[]> {
    const rows = await tx.announcement.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        author: { select: { name: true } },
        _count: { select: { studentTargets: true, batchTargets: true } },
      },
    })
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      authorName: row.author.name,
      studentTargetCount: row._count.studentTargets,
      batchTargetCount: row._count.batchTargets,
    }))
  }
}
