import { createHash } from 'node:crypto'
import { Prisma } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000

export function fingerprintPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export async function checkOrLockRequestKey(
  tx: Prisma.TransactionClient,
  actor: Principal,
  operation: string,
  key: string,
  fingerprint: string,
  now: Date,
): Promise<string | null> {
  const lockScope = `${actor.accountId}:${actor.role}:${operation}:${key}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockScope}, 0))`

  const pk = {
    accountId: actor.accountId,
    role: actor.role,
    operation,
    key,
  }
  const existing = await tx.requestKey.findUnique({
    where: { accountId_role_operation_key: pk },
  })
  if (!existing) return null

  if (existing.expiresAt <= now) {
    await tx.requestKey.delete({
      where: { accountId_role_operation_key: pk },
    })
    return null
  }

  // Enforce grant identity alongside fingerprint and expiry so keys cannot cross grant lifecycles.
  if (existing.grantId !== actor.grantId || existing.fingerprint !== fingerprint) {
    fail(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was already used with a different request.')
  }

  return existing.resourceRef
}

export async function saveRequestKey(
  tx: Prisma.TransactionClient,
  actor: Principal,
  operation: string,
  key: string,
  fingerprint: string,
  resourceRef: string,
  now: Date,
): Promise<void> {
  await tx.requestKey.create({
    data: {
      grantId: actor.grantId,
      accountId: actor.accountId,
      role: actor.role,
      operation,
      key,
      fingerprint,
      resourceRef,
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
    },
  })
}
