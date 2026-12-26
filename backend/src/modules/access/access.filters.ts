import type { Prisma } from '../../generated/prisma/client'

// Use the same instant across related queries. Membership is half-open [start, end).
export function activeEnrollmentWhere(now: Date): Prisma.EnrollmentWhereInput {
  return {
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
  }
}

export function activeTeachingWhere(teacherId: string, now: Date) {
  return { teacherId, grantedAt: { lte: now }, revokedAt: null }
}

export function verifiedLinkWhere(now: Date) {
  return { verifiedAt: { lte: now }, revokedAt: null }
}
