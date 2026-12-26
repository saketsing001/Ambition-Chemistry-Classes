import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'

/**
 * Narrow internal access boundary for #8 until Yash's shared #9 access module lands.
 * Enforces active TeachingAssignment scoping directly from PostgreSQL on every request.
 */
@Injectable()
export class DirectoryAccess {
  constructor(private db: PrismaService) {}

  async getStaffBatchScope(actor: Principal): Promise<{ isAdmin: true } | { isAdmin: false; batchIds: string[] }> {
    if (actor.role === Role.ADMIN) return { isAdmin: true }
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')

    const now = new Date()
    const assignments = await this.db.teachingAssignment.findMany({
      where: { teacherId: actor.accountId, revokedAt: null, grantedAt: { lte: now } },
      select: { batchId: true },
    })
    return {
      isAdmin: false,
      batchIds: [...new Set(assignments.map(a => a.batchId))],
    }
  }

  async assertCanAccessBatch(actor: Principal, batchId: string): Promise<void> {
    if (actor.role === Role.ADMIN) return
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')

    const assignment = await this.db.teachingAssignment.findFirst({
      where: { teacherId: actor.accountId, batchId, revokedAt: null, grantedAt: { lte: new Date() } },
      select: { id: true },
    })
    if (!assignment) fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
  }
}
