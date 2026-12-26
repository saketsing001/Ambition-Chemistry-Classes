import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { LEVEL_TO_CLASS } from '../batches/schedule.utils'
import { fail, type Principal } from '../identity/identity.service'
import { verifiedLinkWhere } from './access.filters'

@Injectable()
export class GuardianAccessService {
  constructor(private readonly db: PrismaService) { }

  private scope(actor: Principal, now: Date) {
    if (actor.role !== Role.GUARDIAN) fail(403, 'FORBIDDEN', 'Access denied.')
    return { guardianId: actor.accountId, ...verifiedLinkWhere(now) }
  }

  async getLinkedStudents(actor: Principal) {
    const links = await this.db.guardianLink.findMany({
      where: this.scope(actor, new Date()),
      select: {
        relation: true,
        student: { select: { id: true, level: true, account: { select: { name: true } } } },
      },
      orderBy: { studentId: 'asc' },
    })
    return {
      items: links.map(({ student, relation }) => ({
        studentId: student.id,
        name: student.account.name,
        classLevel: LEVEL_TO_CLASS[student.level],
        relation,
      })),
    }
  }

  async assertGuardianAccess(actor: Principal, studentId: string, now = new Date()) {
    const link = await this.db.guardianLink.findFirst({
      where: { ...this.scope(actor, now), studentId },
      select: { id: true },
    })
    if (!link) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
  }
}
