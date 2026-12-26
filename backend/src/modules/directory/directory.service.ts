import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Prisma } from '../../generated/prisma/client'
import { activeEnrollmentWhere, verifiedLinkWhere } from '../access/access.filters'
import { fail, type Principal } from '../identity/identity.service'
import { formatDateOnly, LEVEL_TO_CLASS, parseClassLevel, parseUuid } from '../batches/schedule.utils'
import { StaffAccessService } from '../access/staff-access.service'
import {
  buildPrimaryStatusWhere,
  classifyEnrollment,
  computePhoneLookupForSearch,
  decodeCursor,
  encodeCursor,
  parseEnrollmentStatus,
  parseLimit,
  parseSearch,
  pickPrimaryEnrollment,
  toBatchSummaryDto,
  toBriefBatchDto,
  type BatchSummaryDto,
  type DirectoryStudentItemDto,
  type RosterStudentItemDto,
  type StudentProfileDto,
} from './directory.utils'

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

@Injectable()
export class DirectoryService {
  constructor(
    private db: PrismaService,
    private access: StaffAccessService,
  ) {}

  async listStudents(
    actor: Principal,
    query: {
      search?: unknown
      batchId?: unknown
      classLevel?: unknown
      status?: unknown
      limit?: unknown
      cursor?: unknown
    },
  ): Promise<{ items: DirectoryStudentItemDto[]; nextCursor: string | null; total: number }> {
    const search = parseSearch(query.search)
    const batchIdFilter = query.batchId === undefined ? undefined : parseUuid(query.batchId, 'batchId')
    const levelFilter = query.classLevel === undefined ? undefined : parseClassLevel(query.classLevel).level
    const statusFilter = parseEnrollmentStatus(query.status)
    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const now = new Date()
    const staffScope = await this.access.getStaffBatchScope(actor, now)

    // Scope is enforced before any search, filter, count, or pagination.
    if (!staffScope.isAdmin) {
      if (batchIdFilter !== undefined && !staffScope.batchIds.includes(batchIdFilter)) {
        fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
      }
      if (staffScope.batchIds.length === 0) {
        return { items: [], nextCursor: null, total: 0 }
      }
    }

    const enrollmentScope: Prisma.EnrollmentWhereInput =
      batchIdFilter !== undefined
        ? staffScope.isAdmin
          ? { batchId: batchIdFilter }
          : { batchId: batchIdFilter, ...activeEnrollmentWhere(now) }
        : staffScope.isAdmin
          ? {}
          : { batchId: { in: staffScope.batchIds }, ...activeEnrollmentWhere(now) }

    const filters: Prisma.StudentWhereInput[] = []

    if (!staffScope.isAdmin || batchIdFilter !== undefined) {
      // Teachers only see students actively enrolled in their assigned batches.
      // When filtering by batchId as Admin, restrict to students with an enrollment row for that batch.
      filters.push({ enrollments: { some: enrollmentScope } })
    }

    if (levelFilter !== undefined) {
      filters.push({ level: levelFilter })
    }

    if (statusFilter !== undefined) {
      filters.push(buildPrimaryStatusWhere(statusFilter, enrollmentScope, now))
    }

    if (search !== undefined) {
      const orClauses: Prisma.AccountWhereInput[] = [
        { name: { contains: search, mode: 'insensitive' } },
      ]
      if (staffScope.isAdmin) {
        orClauses.push({ email: { contains: search, mode: 'insensitive' } })
        const phoneLookup = computePhoneLookupForSearch(search)
        if (phoneLookup !== null) {
          orClauses.push({ phoneLookup })
        }
      }
      filters.push({ account: { OR: orClauses } })
    }

    const where: Prisma.StudentWhereInput = filters.length > 0 ? { AND: filters } : {}

    const cursorWhere: Prisma.StudentWhereInput = cursor
      ? {
          OR: [
            { registeredAt: { lt: cursor.date } },
            { registeredAt: cursor.date, id: { lt: cursor.id } },
          ],
        }
      : {}

    const [total, rows] = await this.db.$transaction([
      this.db.student.count({ where }),
      this.db.student.findMany({
        where: cursor ? { AND: [where, cursorWhere] } : where,
        orderBy: [{ registeredAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          level: true,
          registeredAt: true,
          account: {
            select: {
              name: true,
              ...(staffScope.isAdmin && { email: true }),
            },
          },
          enrollments: {
            where: enrollmentScope,
            select: {
              id: true,
              selectedAt: true,
              closedAt: true,
              startsAt: true,
              endsAt: true,
              batch: {
                select: {
                  id: true,
                  name: true,
                  level: true,
                  medium: true,
                },
              },
            },
          },
        },
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const last = pageRows[pageRows.length - 1]
    const nextCursor = hasMore && last ? encodeCursor(last.registeredAt, last.id) : null

    const items: DirectoryStudentItemDto[] = pageRows.map(student => {
      const primary = pickPrimaryEnrollment(student.enrollments, now)
      return {
        id: student.id,
        name: student.account.name,
        classLevel: LEVEL_TO_CLASS[student.level],
        email: staffScope.isAdmin ? (student.account.email ?? null) : null,
        registeredAt: student.registeredAt.toISOString(),
        enrollmentStatus: primary.status,
        batch: primary.row ? toBriefBatchDto(primary.row.batch) : null,
      }
    })

    return { items, nextCursor, total }
  }

  async getStudentProfile(actor: Principal, rawStudentId: string): Promise<StudentProfileDto> {
    const studentId = parseUuid(rawStudentId, 'student ID')
    const now = new Date()
    const staffScope = await this.access.getStaffBatchScope(actor, now)
    if (!staffScope.isAdmin && staffScope.batchIds.length === 0) {
      fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
    }

    const enrollmentScope: Prisma.EnrollmentWhereInput = staffScope.isAdmin
      ? {}
      : { batchId: { in: staffScope.batchIds }, ...activeEnrollmentWhere(now) }

    const student = await this.db.student.findFirst({
      where: {
        id: studentId,
        ...(!staffScope.isAdmin && { enrollments: { some: enrollmentScope } }),
      },
      select: {
        id: true,
        level: true,
        fatherName: true,
        registeredAt: true,
        ...(staffScope.isAdmin && {
          dateOfBirth: true,
          schoolName: true,
          proposedGuardianName: true,
        }),
        account: {
          select: {
            name: true,
            ...(staffScope.isAdmin && { email: true }),
          },
        },
        guardianLinks: {
          where: verifiedLinkWhere(now),
          orderBy: [{ verifiedAt: 'desc' }, { id: 'asc' }],
          select: {
            id: true,
            relation: true,
            guardian: {
              select: {
                id: true,
                name: true,
                ...(staffScope.isAdmin && { email: true }),
              },
            },
          },
        },
        enrollments: {
          where: enrollmentScope,
          orderBy: [{ selectedAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            selectedAt: true,
            closedAt: true,
            startsAt: true,
            endsAt: true,
            batch: { select: BATCH_SUMMARY_SELECT },
          },
        },
      },
    })

    if (!student) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')

    const primary = pickPrimaryEnrollment(student.enrollments, now)

    return {
      id: student.id,
      name: student.account.name,
      classLevel: LEVEL_TO_CLASS[student.level],
      fatherName: student.fatherName,
      email: staffScope.isAdmin ? (student.account.email ?? null) : null,
      ...(staffScope.isAdmin && {
        dateOfBirth: student.dateOfBirth ? formatDateOnly(student.dateOfBirth) : null,
        schoolName: student.schoolName ?? null,
        proposedGuardianName: student.proposedGuardianName ?? null,
      }),
      registeredAt: student.registeredAt.toISOString(),
      enrollmentStatus: primary.status,
      currentBatch: primary.row ? toBriefBatchDto(primary.row.batch) : null,
      guardians: student.guardianLinks.map(link => ({
        id: link.id,
        guardianAccountId: link.guardian.id,
        name: link.guardian.name,
        relation: link.relation,
        ...(staffScope.isAdmin && { email: link.guardian.email ?? null }),
      })),
      enrollments: student.enrollments.map(row => ({
        id: row.id,
        status: classifyEnrollment(row, now),
        batch: toBatchSummaryDto(row.batch),
        selectedAt: row.selectedAt.toISOString(),
        closedAt: row.closedAt ? row.closedAt.toISOString() : null,
        startsAt: row.startsAt ? row.startsAt.toISOString() : null,
        endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      })),
    }
  }

  async getBatchRoster(
    actor: Principal,
    rawBatchId: string,
    query: { search?: unknown; limit?: unknown; cursor?: unknown },
  ): Promise<{
    batch: BatchSummaryDto
    items: RosterStudentItemDto[]
    nextCursor: string | null
    total: number
  }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    const search = parseSearch(query.search)
    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    // Enforce permission scope before checking batch existence or counting.
    await this.access.assertCanAccessBatch(actor, batchId)
    const isAdmin = actor.role === 'ADMIN'

    const batch = await this.db.batch.findUnique({
      where: { id: batchId },
      select: BATCH_SUMMARY_SELECT,
    })
    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

    const now = new Date()
    const filters: Prisma.EnrollmentWhereInput[] = [
      { batchId },
      activeEnrollmentWhere(now),
    ]

    if (search !== undefined) {
      const orClauses: Prisma.AccountWhereInput[] = [
        { name: { contains: search, mode: 'insensitive' } },
      ]
      if (isAdmin) {
        orClauses.push({ email: { contains: search, mode: 'insensitive' } })
        const phoneLookup = computePhoneLookupForSearch(search)
        if (phoneLookup !== null) {
          orClauses.push({ phoneLookup })
        }
      }
      filters.push({ student: { account: { OR: orClauses } } })
    }

    const where: Prisma.EnrollmentWhereInput = { AND: filters }
    const cursorWhere: Prisma.EnrollmentWhereInput = cursor
      ? {
          OR: [
            { startsAt: { lt: cursor.date } },
            { startsAt: cursor.date, id: { lt: cursor.id } },
          ],
        }
      : {}

    const [total, rows] = await this.db.$transaction([
      this.db.enrollment.count({ where }),
      this.db.enrollment.findMany({
        where: cursor ? { AND: [where, cursorWhere] } : where,
        orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          student: {
            select: {
              id: true,
              level: true,
              account: {
                select: {
                  name: true,
                  ...(isAdmin && { email: true }),
                },
              },
            },
          },
        },
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const last = pageRows[pageRows.length - 1]
    const nextCursor = hasMore && last && last.startsAt ? encodeCursor(last.startsAt, last.id) : null

    const items: RosterStudentItemDto[] = pageRows.map(row => ({
      enrollmentId: row.id,
      studentId: row.student.id,
      name: row.student.account.name,
      classLevel: LEVEL_TO_CLASS[row.student.level],
      email: isAdmin ? (row.student.account.email ?? null) : null,
      enrolledAt: row.startsAt!.toISOString(),
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    }))

    return {
      batch: toBatchSummaryDto(batch),
      items,
      nextCursor,
      total,
    }
  }
}
