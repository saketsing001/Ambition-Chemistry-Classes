import type { Prisma } from '../../generated/prisma/client'
import { fail } from '../identity/identity.service'

export async function lockSession(tx: Prisma.TransactionClient, id: string) {
  // Scheduling, cancellation, check-in and closure all serialize on this row.
  await tx.$queryRaw`SELECT id FROM "ClassSession" WHERE id = ${id}::uuid FOR UPDATE`
  const session = await tx.classSession.findUnique({ where: { id } })
  if (!session) fail(404, 'SESSION_NOT_FOUND', 'Class session not found.')
  return session
}
