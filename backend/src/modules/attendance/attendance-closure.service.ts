import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Result } from '../../generated/prisma/client'
import { activeEnrollmentWhere } from '../access/access.filters'
import { parseUuid } from '../batches/schedule.utils'
import { fail } from '../identity/identity.service'
import { AbsenceEvents } from '../notifications/absence-events'
import { AttendancePolicy } from './attendance.policy'
import { lockSession } from './session-lock'

@Injectable()
export class AttendanceClosureService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: AttendancePolicy,
    private readonly events: AbsenceEvents,
  ) {}

  // Internal operation only. Never accept a client clock, roster or recipient list.
  async close(rawId: string) {
    const sessionId = parseUuid(rawId, 'session ID')
    return this.db.$transaction(async tx => {
      const session = await lockSession(tx, sessionId)
      if (session.cancelledAt) fail(409, 'SESSION_CANCELLED', 'Cancelled sessions cannot be closed.')
      if (!session.closedAt) {
        const { cutoff } = this.policy.resolve(session)
        const now = new Date()
        if (now < cutoff) fail(409, 'SESSION_OPEN', 'Check-in is still open.')
        const missing = await tx.enrollment.findMany({
          where: {
            batchId: session.batchId, ...activeEnrollmentWhere(session.startsAt),
            marks: { none: { sessionId } },
          },
          select: { id: true },
        })
        if (missing.length) {
          await tx.attendance.createMany({
            data: missing.map(({ id }) => ({
              sessionId, enrollmentId: id, batchId: session.batchId, result: Result.ABSENT, recordedAt: now,
            })),
          })
          await this.events.record(tx, sessionId, missing.map(row => row.id), now)
        }
        await tx.classSession.update({ where: { id: sessionId }, data: { closedAt: now } })
      }

      const totals = await tx.attendance.groupBy({
        by: ['result'],
        where: { sessionId, enrollment: activeEnrollmentWhere(session.startsAt) },
        _count: true,
      })
      const present = totals.find(row => row.result === Result.PRESENT)?._count ?? 0
      const absent = totals.find(row => row.result === Result.ABSENT)?._count ?? 0
      return { eligible: present + absent, present, absent }
    })
  }
}
