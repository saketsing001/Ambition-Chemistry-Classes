import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { DirectoryAccess } from '../directory/directory-access'
import { activeEnrollmentWhere } from '../directory/directory.utils'
import { fail, type Principal } from '../identity/identity.service'

/**
 * Narrow internal access seam for #12 until Yash's shared #9 access module lands.
 * Enforces student ownership, active verified guardian links, and active teacher assignments.
 */
@Injectable()
export class AnnouncementsAccess {
  constructor(
    private db: PrismaService,
    private directoryAccess: DirectoryAccess,
  ) {}

  async assertCanAccessBatch(actor: Principal, batchId: string): Promise<void> {
    return this.directoryAccess.assertCanAccessBatch(actor, batchId)
  }

  async resolveStudentAttendanceScope(
    actor: Principal,
    studentId: string,
    batchIdFilter: string | undefined,
    now: Date,
  ): Promise<
    Array<{
      id: string
      batchId: string
      startsAt: Date
      endsAt: Date | null
      batchName: string
      timeZone: string
    }>
  > {
    if (actor.role === Role.STUDENT) {
      const student = await this.db.student.findFirst({
        where: { id: studentId, accountId: actor.accountId },
        select: { id: true },
      })
      if (!student) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
    } else if (actor.role === Role.GUARDIAN) {
      const link = await this.db.guardianLink.findFirst({
        where: {
          studentId,
          guardianId: actor.accountId,
          revokedAt: null,
          verifiedAt: { lte: now },
        },
        select: { id: true },
      })
      if (!link) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
    } else if (actor.role === Role.TEACHER) {
      const staffScope = await this.directoryAccess.getStaffBatchScope(actor)
      if (staffScope.isAdmin) fail(403, 'FORBIDDEN', 'Access denied.')
      if (batchIdFilter !== undefined && !staffScope.batchIds.includes(batchIdFilter)) {
        fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
      }
      if (staffScope.batchIds.length === 0) {
        fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
      }

      const activeBatchIds = batchIdFilter !== undefined ? [batchIdFilter] : staffScope.batchIds
      const rows = await this.db.enrollment.findMany({
        where: {
          studentId,
          batchId: { in: activeBatchIds },
          ...activeEnrollmentWhere(now),
        },
        select: {
          id: true,
          batchId: true,
          startsAt: true,
          endsAt: true,
          batch: { select: { name: true, timeZone: true } },
        },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      })
      if (rows.length === 0) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
      return rows.map(r => ({
        id: r.id,
        batchId: r.batchId,
        startsAt: r.startsAt!,
        endsAt: r.endsAt,
        batchName: r.batch.name,
        timeZone: r.batch.timeZone,
      }))
    } else if (actor.role === Role.ADMIN) {
      const student = await this.db.student.findUnique({
        where: { id: studentId },
        select: { id: true },
      })
      if (!student) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
    } else {
      fail(403, 'FORBIDDEN', 'Access denied.')
    }

    // Student, linked Guardian, and Admin see activated enrollment periods (startsAt != null).
    const rows = await this.db.enrollment.findMany({
      where: {
        studentId,
        startsAt: { not: null },
        ...(batchIdFilter !== undefined && { batchId: batchIdFilter }),
      },
      select: {
        id: true,
        batchId: true,
        startsAt: true,
        endsAt: true,
        batch: { select: { name: true, timeZone: true } },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    })

    if (batchIdFilter !== undefined && rows.length === 0) {
      fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
    }

    return rows.map(r => ({
      id: r.id,
      batchId: r.batchId,
      startsAt: r.startsAt!,
      endsAt: r.endsAt,
      batchName: r.batch.name,
      timeZone: r.batch.timeZone,
    }))
  }
}
