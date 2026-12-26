import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'
import { activeTeachingWhere } from './access.filters'

@Injectable()
export class StaffAccessService {
  constructor(private readonly db: PrismaService) {}

  async teacherBatchIds(actor: Principal, now = new Date()) {
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')
    const assignments = await this.db.teachingAssignment.findMany({
      where: activeTeachingWhere(actor.accountId, now),
      select: { batchId: true },
    })
    return assignments.map(row => row.batchId)
  }

  async getStaffBatchScope(actor: Principal, now = new Date()) {
    if (actor.role === Role.ADMIN) return { isAdmin: true } as const
    return { isAdmin: false, batchIds: await this.teacherBatchIds(actor, now) } as const
  }

  async assertCanAccessBatch(actor: Principal, batchId: string) {
    if (actor.role === Role.ADMIN) return
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')
    const assignment = await this.db.teachingAssignment.findFirst({
      where: { ...activeTeachingWhere(actor.accountId, new Date()), batchId },
      select: { id: true },
    })
    if (!assignment) fail(403, 'FORBIDDEN', 'You are not assigned to this batch.')
  }
}
