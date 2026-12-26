import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { AccessService } from '../access/access.service'
import { fail, type Principal } from '../identity/identity.service'

/**
 * Internal #16 input, matching AttendanceCountsService.forStudent().
 * Counts distinct eligible published non-cancelled assignments due in [from, until) by asOf
 * where the student held an active enrollment at the assignment's dueAt.
 * Submitted-only work never counts as completed.
 */
@Injectable()
export class CourseworkCountsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  async forStudent(
    actor: Principal,
    studentId: string,
    period: { from: Date; until: Date; asOf: Date; batchId?: string },
  ): Promise<{ eligible: number; submitted: number; completed: number }> {
    const { from, until, asOf, batchId } = period
    if (!(from < until) || !Number.isFinite(asOf.getTime())) {
      fail(400, 'INVALID_INPUT', 'Invalid progress period.')
    }

    const scope = await this.access.resolveStudentAttendanceScope(actor, studentId, batchId, new Date())
    if (scope.length === 0) {
      return { eligible: 0, submitted: 0, completed: 0 }
    }

    const batchIds = [...new Set(scope.map(row => row.batchId))]
    const enrollmentIds = scope.map(row => row.id)

    if (from > asOf) {
      return { eligible: 0, submitted: 0, completed: 0 }
    }

    const assignments = await this.db.assignment.findMany({
      where: {
        batchId: { in: batchIds },
        publishedAt: { not: null, lte: asOf },
        cancelledAt: null,
        AND: [
          { dueAt: { gte: from, lt: until } },
          { dueAt: { lte: asOf } },
        ],
      },
      select: { id: true, batchId: true, dueAt: true },
    })

    // Match each eligible assignment to the enrollment period covering dueAt (avoiding double counts).
    const eligiblePairs = new Map<string, { assignmentId: string; enrollmentId: string }>()
    for (const assignment of assignments) {
      const covering = scope.find(
        row =>
          row.batchId === assignment.batchId &&
          row.startsAt <= assignment.dueAt &&
          (row.endsAt === null || row.endsAt > assignment.dueAt),
      )
      if (covering && !eligiblePairs.has(assignment.id)) {
        eligiblePairs.set(assignment.id, { assignmentId: assignment.id, enrollmentId: covering.id })
      }
    }

    if (eligiblePairs.size === 0) {
      return { eligible: 0, submitted: 0, completed: 0 }
    }

    const submissions = await this.db.submission.findMany({
      where: {
        assignmentId: { in: [...eligiblePairs.keys()] },
        enrollmentId: { in: enrollmentIds },
        submittedAt: { lte: asOf },
      },
      select: { assignmentId: true, enrollmentId: true, completedAt: true },
    })

    let submitted = 0
    let completed = 0
    for (const submission of submissions) {
      const expected = eligiblePairs.get(submission.assignmentId)
      if (!expected || expected.enrollmentId !== submission.enrollmentId) continue
      submitted++
      if (submission.completedAt && submission.completedAt <= asOf) {
        completed++
      }
    }

    return { eligible: eligiblePairs.size, submitted, completed }
  }
}
