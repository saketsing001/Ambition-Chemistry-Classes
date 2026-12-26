import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Result } from '../../generated/prisma/client'
import { AccessService } from '../access/access.service'
import { fail, type Principal } from '../identity/identity.service'

@Injectable()
export class AttendanceCountsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService) {}

  // Internal #16 input. Closure supplies exactly one final mark per eligible enrollment.
  async forStudent(actor: Principal, studentId: string, period: {
    from: Date; until: Date; asOf: Date; batchId?: string
  }) {
    const { from, until, asOf, batchId } = period
    if (!(from < until) || !Number.isFinite(asOf.getTime())) fail(400, 'INVALID_INPUT', 'Invalid progress period.')
    const scope = await this.access.resolveStudentAttendanceScope(actor, studentId, batchId, new Date())
    const rows = await this.db.attendance.groupBy({
      by: ['result'],
      where: {
        // A corrected enrollment can exclude an already recorded mark.
        OR: scope.map(row => ({
          enrollmentId: row.id,
          session: { startsAt: { gte: row.startsAt, lt: row.endsAt ?? until } },
        })),
        session: { startsAt: { gte: from, lt: until }, closedAt: { lte: asOf }, cancelledAt: null },
      },
      _count: true,
    })
    const present = rows.find(row => row.result === Result.PRESENT)?._count ?? 0
    const absent = rows.find(row => row.result === Result.ABSENT)?._count ?? 0
    return { eligible: present + absent, present }
  }
}
