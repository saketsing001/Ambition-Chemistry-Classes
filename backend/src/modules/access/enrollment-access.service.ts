import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'
import { activeEnrollmentWhere } from './access.filters'

@Injectable()
export class EnrollmentAccessService {
  constructor(private readonly db: PrismaService) {}

  private async ownStudent(actor: Principal) {
    if (actor.role !== Role.STUDENT) fail(403, 'FORBIDDEN', 'Access denied.')
    return this.db.student.findUnique({ where: { accountId: actor.accountId }, select: { id: true } })
  }

  async assertStudentOwnership(actor: Principal, studentId: string) {
    const student = await this.ownStudent(actor)
    if (!student || student.id !== studentId) fail(404, 'STUDENT_NOT_FOUND', 'Student not found.')
  }

  async getActiveBatchIds(actor: Principal, now = new Date()) {
    const student = await this.ownStudent(actor)
    if (!student) return []
    const rows = await this.db.enrollment.findMany({
      where: { studentId: student.id, ...activeEnrollmentWhere(now) },
      select: { batchId: true },
    })
    return rows.map(row => row.batchId)
  }

  async hasActiveEnrollment(actor: Principal, now = new Date()) {
    const student = await this.ownStudent(actor)
    if (!student) return false
    return Boolean(await this.db.enrollment.findFirst({
      where: { studentId: student.id, ...activeEnrollmentWhere(now) },
      select: { id: true },
    }))
  }

  // For batch-specific writes, resolve both IDs from server records.
  async assertEnrollment(actor: Principal, batchId: string, now = new Date()) {
    const student = await this.ownStudent(actor)
    const enrollment = student && await this.db.enrollment.findFirst({
      where: { studentId: student.id, batchId, ...activeEnrollmentWhere(now) },
      select: { id: true, studentId: true, batchId: true },
    })
    if (!enrollment) fail(403, 'FORBIDDEN', 'An active batch enrollment is required.')
    return enrollment
  }
}
