import { Prisma, Role } from '../../generated/prisma/client'
import { fail } from '../identity/identity.service'
import { parseUuid } from '../batches/schedule.utils'

const MAX_TEACHERS_PER_BATCH = 50

export function eligibleTeacherWhere(now: Date): Prisma.AccountWhereInput {
  return {
    disabledAt: null,
    verifiedAt: { not: null },
    grants: { some: { role: Role.TEACHER, grantedAt: { lte: now }, revokedAt: null } },
  }
}

export function parseTeacherIds(rawTeacherIds: unknown): string[] {
  if (!Array.isArray(rawTeacherIds) || rawTeacherIds.length > MAX_TEACHERS_PER_BATCH) {
    fail(400, 'INVALID_TEACHER_IDS', `Provide an array of at most ${MAX_TEACHERS_PER_BATCH} teacher IDs.`)
  }

  const seen = new Set<string>()
  for (const value of rawTeacherIds) {
    const id = parseUuid(value, 'teacher ID')
    if (seen.has(id)) fail(400, 'INVALID_TEACHER_IDS', 'Teacher IDs must not contain duplicates.')
    seen.add(id)
  }

  return [...seen].sort()
}

export async function createBatchTeacherAssignments(
  tx: Prisma.TransactionClient,
  batchId: string,
  teacherIds: string[],
  actorId: string,
  now = new Date(),
): Promise<void> {
  if (teacherIds.length === 0) return

  const activeCount = await tx.account.count({
    where: { ...eligibleTeacherWhere(now), id: { in: teacherIds } },
  })
  if (activeCount !== teacherIds.length) {
    fail(400, 'INVALID_TEACHER_IDS', 'One or more selected teachers are not active and authorized.')
  }

  await tx.teachingAssignment.createMany({
    data: teacherIds.map(teacherId => ({ teacherId, batchId, grantedAt: now })),
  })
  await tx.auditEntry.createMany({
    data: teacherIds.map(teacherId => ({
      actorId,
      actorRole: Role.ADMIN,
      action: 'TEACHER_ASSIGNED_TO_BATCH',
      subjectRef: `batch:${batchId}:teacher:${teacherId}`,
      occurredAt: now,
    })),
  })
}
