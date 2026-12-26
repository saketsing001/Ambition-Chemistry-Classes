import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { PrismaService } from '../../database/prisma.service'
import type { Level } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'

type Choice = { batchId: string; planId: string | null }
const fields = { id: true, batchId: true, planId: true } as const
const pending = { startsAt: null, closedAt: null }
const operation = 'POST /v1/me/selections'
const retryWindowMs = 24 * 60 * 60 * 1000

// Current and scheduled memberships both supersede a pending choice.
function membershipFor(studentId: string) {
  return { studentId, startsAt: { not: null }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }
}

function view(row: Choice & { id: string }) {
  return { id: row.id, batchId: row.batchId, planId: row.planId, state: 'pending' }
}

function conflict(): never {
  fail(409, 'SELECTION_CONFLICT', 'Refresh your selections before trying again.')
}

function missingProfile(): never {
  fail(409, 'REGISTRATION_REQUIRED', 'Complete student registration first.')
}

@Injectable()
export class SelectionsService {
  constructor(private readonly db: PrismaService) {}

  async list(user: Principal) {
    const student = await this.db.student.findUnique({
      where: { accountId: user.accountId }, select: { id: true, level: true },
    })
    if (!student) missingProfile()
    const rows = await this.db.enrollment.findMany({
      where: {
        studentId: student.id, ...pending,
        batch: { level: student.level, archivedAt: null, plans: { some: { retiredAt: null } },
          enrollments: { none: membershipFor(student.id) } },
        OR: [{ planId: null }, { plan: { retiredAt: null } }],
      },
      orderBy: [{ selectedAt: 'desc' }, { id: 'desc' }],
      select: fields,
    })
    return rows.map(view)
  }

  async save(user: Principal, choice: Choice, key: string) {
    const { accountId, role, grantId } = user
    const { batchId, planId } = choice
    const scope = { accountId, role, operation, key }
    const fingerprint = createHash('sha256').update(JSON.stringify([batchId, planId])).digest('hex')
    return this.db.$transaction(async tx => {
      // Serialize only this student's choices, including concurrent requests with different keys.
      const [student] = await tx.$queryRaw<{ id: string; level: Level }[]>`
        SELECT id, level FROM "Student" WHERE "accountId" = ${accountId}::uuid FOR UPDATE`
      if (!student) missingProfile()
      const prior = await tx.requestKey.findUnique({ where: { accountId_role_operation_key: scope } })
      if (prior && (prior.fingerprint !== fingerprint || prior.grantId !== grantId ||
          prior.expiresAt <= new Date())) conflict()

      // Hold eligibility stable through commit, including when accepting a replay.
      const batches = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Batch" WHERE id = ${batchId}::uuid AND "archivedAt" IS NULL
          AND level = ${student.level}::"Level" FOR SHARE`
      if (!batches.length) fail(404, 'BATCH_UNAVAILABLE', 'Choose an available batch for your class.')
      const plans = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "FeePlan" WHERE "batchId" = ${batchId}::uuid
          AND "retiredAt" IS NULL AND (${planId}::uuid IS NULL OR id = ${planId}::uuid)
        LIMIT 1 FOR SHARE`
      if (!plans.length) {
        if (planId) fail(400, 'PLAN_UNAVAILABLE', 'Choose a current plan for this batch.')
        fail(404, 'BATCH_UNAVAILABLE', 'Choose an available batch for your class.')
      }

      const target = { studentId: student.id, batchId }
      const membership = await tx.enrollment.findFirst({
        where: { batchId, ...membershipFor(student.id) },
        select: { id: true },
      })
      if (membership) conflict()
      const existing = await tx.enrollment.findFirst({
        where: { ...target, ...pending }, select: { ...fields, plan: { select: { retiredAt: true } } },
      })
      if (prior) {
        if (!existing || existing.id !== prior.resourceRef || existing.planId !== planId) conflict()
        return { created: false, selection: view(existing) }
      }

      // Allow a first plan or a replacement for a retired offer. Preserve the old choice.
      const replace = existing && (existing.plan?.retiredAt != null || (!existing.planId && planId !== null))
      if (replace) {
        const closed = await tx.enrollment.updateMany({
          where: { id: existing.id, ...pending }, data: { closedAt: new Date() },
        })
        if (closed.count !== 1) conflict()
      } else if (existing && existing.planId !== planId) conflict()

      const reuse = existing && !replace
      const row = reuse ? existing : await tx.enrollment.create({
        data: { ...target, planId }, select: fields,
      })
      await tx.requestKey.create({
        data: { ...scope, grantId, fingerprint, resourceRef: row.id, expiresAt: new Date(Date.now() + retryWindowMs) },
      })
      return { created: !reuse, selection: view(row) }
    })
  }
}
