import { Injectable } from '@nestjs/common'
import type { Prisma } from '../../generated/prisma/client'

// Transaction boundary for #10. Resolve recipients in notifications, never in the HTTP caller.
@Injectable()
export class AbsenceEvents {
  async record(tx: Prisma.TransactionClient, sessionId: string, enrollmentIds: string[], occurredAt: Date) {
    if (!enrollmentIds.length) return
    await tx.outboxEvent.createMany({
      data: enrollmentIds.map(enrollmentId => ({
        eventKey: 'attendance_absent:' + sessionId + ':' + enrollmentId,
        kind: 'ATTENDANCE_ABSENT',
        sourceRef: 'attendance:' + sessionId + ':' + enrollmentId,
        occurredAt,
      })),
    })
  }
}
