import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'
import { activeEnrollmentWhere } from './access.filters'
import { EnrollmentAccessService } from './enrollment-access.service'
import { GuardianAccessService } from './guardian-access.service'
import { StaffAccessService } from './staff-access.service'

@Injectable()
export class AccessService {
  constructor(
    private readonly db: PrismaService,
    private readonly guardians: GuardianAccessService,
    private readonly enrollments: EnrollmentAccessService,
    private readonly staff: StaffAccessService,
  ) {}

  assertCanAccessBatch(actor: Principal, batchId: string) {
    return this.staff.assertCanAccessBatch(actor, batchId)
  }

  async resolveStudentAttendanceScope(
    actor: Principal, studentId: string, batchId: string | undefined, now: Date,
  ) {
    let assigned: string[] | undefined
    switch (actor.role) {
      case Role.STUDENT:
        await this.enrollments.assertStudentOwnership(actor, studentId)
        break
      case Role.GUARDIAN:
        await this.guardians.assertGuardianAccess(actor, studentId, now)
        break
      case Role.TEACHER:
        assigned = await this.staff.teacherBatchIds(actor, now)
        if (batchId && !assigned.includes(batchId)) {
          fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
        }
        break
      case Role.ADMIN: {
        const student = await this.db.student.findUnique({ where: { id: studentId }, select: { id: true } })
        if (!student) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
        break
      }
      default:
        fail(403, 'FORBIDDEN', 'Access denied.')
    }

    // Teachers need current membership. Other viewers can read earlier activated periods.
    const rows = await this.db.enrollment.findMany({
      where: {
        studentId,
        ...(assigned
          ? { ...activeEnrollmentWhere(now), batchId: { in: batchId ? [batchId] : assigned } }
          : { startsAt: { not: null }, batchId }),
      },
      select: {
        id: true, batchId: true, startsAt: true, endsAt: true,
        batch: { select: { name: true, timeZone: true } },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    })
    if (!rows.length && assigned) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
    if (!rows.length && batchId) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
    return rows.map(row => ({
      id: row.id, batchId: row.batchId, startsAt: row.startsAt!, endsAt: row.endsAt,
      batchName: row.batch.name, timeZone: row.batch.timeZone,
    }))
  }
}
