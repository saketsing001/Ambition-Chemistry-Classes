import { createBatchTeacherAssignments, parseTeacherIds } from '../staff-teachers/teaching-assignments'
import { parseExcludeDates, SessionsService, validateScheduleRange } from './sessions.service'
import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { Level, Medium, PlanKind, Prisma, Weekday } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'
import { checkOrLockRequestKey, fingerprintPayload, saveRequestKey } from './request-keys'
import {
  assertAllowedKeys,
  formatDateOnly,
  formatTimeOfDay,
  isPlainObject,
  LEVEL_TO_CLASS,
  parseClassLevel,
  parseDateOnly,
  parseMedium,
  parseTimeOfDay,
  parseTimeZone,
  parseTrimmedString,
  parseUuid,
  parseWeekdays,
  utcDateToLocalDateStr,
  type ClassLevel,
} from './schedule.utils'

export type PlanPartDto = {
  sequence: number
  amountPaise: string
  dueOn: string
}

export type FeePlanDto = {
  id: string
  kind: PlanKind
  version: number
  totalPaise: string
  parts: PlanPartDto[]
}

export type BatchSummaryDto = {
  id: string
  name: string
  classLevel: ClassLevel
  medium: Medium
  defaultStartTime: string
  defaultEndTime: string
  defaultWeekdays: Weekday[]
  startsOn: string
  endsOn: string | null
  timeZone: string
}

export type BatchDetailDto = BatchSummaryDto & {
  plans: FeePlanDto[]
}

export type StaffBatchDetailDto = BatchDetailDto & {
  archivedAt: string | null
}

type NormalizedPlan = {
  kind: PlanKind
  totalPaise: bigint
  totalPaiseStr: string
  parts: Array<{
    sequence: number
    amountPaise: bigint
    amountPaiseStr: string
    dueOn: Date
    dueOnStr: string
  }>
}

type NormalizedCreate = {
  name: string
  level: Level
  classLevel: ClassLevel
  medium: Medium
  defaultStartTime: Date
  defaultStartTimeStr: string
  defaultEndTime: Date
  defaultEndTimeStr: string
  defaultWeekdays: Weekday[]
  startsOn: Date
  startsOnStr: string
  endsOn: Date | null
  endsOnStr: string | null
  timeZone: string
  plans: NormalizedPlan[]
  teacherIds: string[]
  initialSchedule?: { from?: string; until: string; excludeDates: string[] }
}

type NormalizedUpdate = {
  name?: string
  level?: Level
  classLevel?: ClassLevel
  medium?: Medium
  defaultStartTime?: Date
  defaultStartTimeStr?: string
  defaultEndTime?: Date
  defaultEndTimeStr?: string
  defaultWeekdays?: Weekday[]
  startsOn?: Date
  startsOnStr?: string
  endsOn?: Date | null
  endsOnStr?: string | null
  timeZone?: string
  archived?: boolean
  plans?: NormalizedPlan[]
}

const PAISE_PATTERN = /^[1-9][0-9]{0,15}$/
const MAX_BIGINT = 9223372036854775807n

function parsePaise(value: unknown, label: string): { amount: bigint; str: string } {
  if (typeof value !== 'string' || !PAISE_PATTERN.test(value)) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Provide a positive integer string in paise.`)
  }
  const amount = BigInt(value)
  if (amount <= 0n || amount > MAX_BIGINT) fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  return { amount, str: value }
}

function parsePlans(value: unknown): NormalizedPlan[] {
  if (!Array.isArray(value) || value.length > 2) {
    fail(400, 'INVALID_PLAN', 'Provide at most one ONE_TIME and one INSTALLMENT plan.')
  }
  const seenKinds = new Set<PlanKind>()
  const normalized: NormalizedPlan[] = []

  for (const rawPlan of value) {
    if (!isPlainObject(rawPlan)) fail(400, 'INVALID_PLAN', 'Invalid fee plan.')
    assertAllowedKeys(rawPlan, ['kind', 'totalPaise', 'parts'])
    const kind = rawPlan.kind
    if (kind !== PlanKind.ONE_TIME && kind !== PlanKind.INSTALLMENT) {
      fail(400, 'INVALID_PLAN', 'Invalid plan kind. Use ONE_TIME or INSTALLMENT.')
    }
    if (seenKinds.has(kind)) fail(400, 'INVALID_PLAN', 'Duplicate plan kind in request.')
    seenKinds.add(kind)

    const total = parsePaise(rawPlan.totalPaise, 'totalPaise')
    if (!Array.isArray(rawPlan.parts) || rawPlan.parts.length < 1) {
      fail(400, 'INVALID_PLAN', 'Fee plan must include at least one part.')
    }
    if (kind === PlanKind.ONE_TIME && rawPlan.parts.length !== 1) {
      fail(400, 'INVALID_PLAN', 'ONE_TIME plan must have exactly one part.')
    }
    if (kind === PlanKind.INSTALLMENT && rawPlan.parts.length < 2) {
      fail(400, 'INVALID_PLAN', 'INSTALLMENT plan must have at least two parts.')
    }

    const parts: NormalizedPlan['parts'] = []
    for (const rawPart of rawPlan.parts) {
      if (!isPlainObject(rawPart)) fail(400, 'INVALID_PLAN', 'Invalid plan part.')
      assertAllowedKeys(rawPart, ['sequence', 'amountPaise', 'dueOn'])
      if (typeof rawPart.sequence !== 'number' || !Number.isInteger(rawPart.sequence) || rawPart.sequence < 1) {
        fail(400, 'INVALID_PLAN', 'Part sequence must be a positive integer.')
      }
      const partAmount = parsePaise(rawPart.amountPaise, 'amountPaise')
      const due = parseDateOnly(rawPart.dueOn, 'dueOn')
      parts.push({
        sequence: rawPart.sequence,
        amountPaise: partAmount.amount,
        amountPaiseStr: partAmount.str,
        dueOn: due.date,
        dueOnStr: due.str,
      })
    }

    parts.sort((a, b) => a.sequence - b.sequence)
    let sum = 0n
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].sequence !== i + 1) {
        fail(400, 'INVALID_PLAN', 'Part sequences must be contiguous starting from 1.')
      }
      if (i > 0 && parts[i].dueOnStr < parts[i - 1].dueOnStr) {
        fail(400, 'INVALID_PLAN', 'Part due dates must be in non-decreasing order.')
      }
      sum += parts[i].amountPaise
    }
    if (sum !== total.amount) {
      fail(400, 'INVALID_PLAN', 'Sum of plan parts must equal totalPaise.')
    }

    normalized.push({
      kind,
      totalPaise: total.amount,
      totalPaiseStr: total.str,
      parts,
    })
  }

  normalized.sort((a, b) => a.kind.localeCompare(b.kind))
  return normalized
}

function serializePlansForHash(plans: NormalizedPlan[]) {
  return plans.map(plan => ({
    kind: plan.kind,
    totalPaise: plan.totalPaiseStr,
    parts: plan.parts.map(part => ({
      sequence: part.sequence,
      amountPaise: part.amountPaiseStr,
      dueOn: part.dueOnStr,
    })),
  }))
}

function parseCreateInput(body: unknown): NormalizedCreate {
  if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
  assertAllowedKeys(body, [
    'name',
    'classLevel',
    'medium',
    'defaultStartTime',
    'defaultEndTime',
    'defaultWeekdays',
    'startsOn',
    'endsOn',
    'timeZone',
    'plans',
    'teacherIds',
    'initialSchedule',
  ])
  const name = parseTrimmedString(body.name, 120, 'name')
  const { classLevel, level } = parseClassLevel(body.classLevel)
  const medium = parseMedium(body.medium)
  const defaultStart = parseTimeOfDay(body.defaultStartTime, 'defaultStartTime')
  const defaultEnd = parseTimeOfDay(body.defaultEndTime, 'defaultEndTime')
  if (defaultEnd.str <= defaultStart.str) {
    fail(400, 'INVALID_INPUT', 'defaultEndTime must be after defaultStartTime.')
  }
  const defaultWeekdays = parseWeekdays(body.defaultWeekdays)
  const startsOn = parseDateOnly(body.startsOn, 'startsOn')
  let endsOn: Date | null = null
  let endsOnStr: string | null = null
  if (body.endsOn !== undefined && body.endsOn !== null) {
    const parsedEnd = parseDateOnly(body.endsOn, 'endsOn')
    if (parsedEnd.str < startsOn.str) {
      fail(400, 'INVALID_INPUT', 'endsOn must be on or after startsOn.')
    }
    endsOn = parsedEnd.date
    endsOnStr = parsedEnd.str
  }
  const timeZone = parseTimeZone(body.timeZone)
  const plans = body.plans === undefined ? [] : parsePlans(body.plans)
  const teacherIds = body.teacherIds === undefined ? [] : parseTeacherIds(body.teacherIds)
  let initialSchedule: NormalizedCreate['initialSchedule']
  if (body.initialSchedule !== undefined) {
    const schedule = body.initialSchedule
    if (!isPlainObject(schedule)) fail(400, 'INVALID_INPUT', 'Invalid initial schedule.')
    assertAllowedKeys(schedule, ['from', 'until', 'excludeDates'])
    const from = schedule.from === undefined ? startsOn.str : parseDateOnly(schedule.from, 'initialSchedule.from').str
    const until = parseDateOnly(schedule.until, 'initialSchedule.until').str
    validateScheduleRange(from, until)
    if (from < startsOn.str || (endsOnStr && until > endsOnStr)) {
      fail(400, 'INVALID_INPUT', 'The initial schedule must fall within the batch dates.')
    }
    const excludeDates = parseExcludeDates(schedule.excludeDates)
    if (excludeDates.some(date => date < from || date > until)) {
      fail(400, 'INVALID_INPUT', 'Holidays must fall within the initial schedule.')
    }
    initialSchedule = { ...(from !== startsOn.str && { from }), until, excludeDates }
  }
  return {
    name,
    level,
    classLevel,
    medium,
    defaultStartTime: defaultStart.date,
    defaultStartTimeStr: defaultStart.str,
    defaultEndTime: defaultEnd.date,
    defaultEndTimeStr: defaultEnd.str,
    defaultWeekdays,
    startsOn: startsOn.date,
    startsOnStr: startsOn.str,
    endsOn,
    endsOnStr,
    timeZone,
    plans,
    teacherIds,
    initialSchedule,
  }
}

function parseUpdateInput(body: unknown): NormalizedUpdate {
  if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
  assertAllowedKeys(body, [
    'name',
    'classLevel',
    'medium',
    'defaultStartTime',
    'defaultEndTime',
    'defaultWeekdays',
    'startsOn',
    'endsOn',
    'timeZone',
    'archived',
    'plans',
  ])
  if (Object.keys(body).length === 0) {
    fail(400, 'INVALID_INPUT', 'Provide at least one field to update.')
  }
  const update: NormalizedUpdate = {}
  if (body.name !== undefined) update.name = parseTrimmedString(body.name, 120, 'name')
  if (body.classLevel !== undefined) {
    const parsed = parseClassLevel(body.classLevel)
    update.classLevel = parsed.classLevel
    update.level = parsed.level
  }
  if (body.medium !== undefined) update.medium = parseMedium(body.medium)
  if (body.defaultStartTime !== undefined) {
    const parsed = parseTimeOfDay(body.defaultStartTime, 'defaultStartTime')
    update.defaultStartTime = parsed.date
    update.defaultStartTimeStr = parsed.str
  }
  if (body.defaultEndTime !== undefined) {
    const parsed = parseTimeOfDay(body.defaultEndTime, 'defaultEndTime')
    update.defaultEndTime = parsed.date
    update.defaultEndTimeStr = parsed.str
  }
  if (body.defaultWeekdays !== undefined) update.defaultWeekdays = parseWeekdays(body.defaultWeekdays)
  if (body.startsOn !== undefined) {
    const parsed = parseDateOnly(body.startsOn, 'startsOn')
    update.startsOn = parsed.date
    update.startsOnStr = parsed.str
  }
  if (body.endsOn !== undefined) {
    if (body.endsOn === null) {
      update.endsOn = null
      update.endsOnStr = null
    } else {
      const parsed = parseDateOnly(body.endsOn, 'endsOn')
      update.endsOn = parsed.date
      update.endsOnStr = parsed.str
    }
  }
  if (body.timeZone !== undefined) update.timeZone = parseTimeZone(body.timeZone)
  if (body.archived !== undefined) {
    if (typeof body.archived !== 'boolean') fail(400, 'INVALID_INPUT', 'Invalid archived flag.')
    update.archived = body.archived
  }
  if (body.plans !== undefined) update.plans = parsePlans(body.plans)
  return update
}

const activePlansInclude = {
  plans: {
    where: { retiredAt: null },
    orderBy: [{ kind: 'asc' as const }, { version: 'desc' as const }],
    include: {
      parts: {
        orderBy: { sequence: 'asc' as const },
      },
    },
  },
}

type BatchWithPlans = Prisma.BatchGetPayload<{ include: typeof activePlansInclude }>

function toBatchSummary(batch: {
  id: string
  name: string
  level: Level
  medium: Medium
  defaultStartTime: Date
  defaultEndTime: Date
  defaultWeekdays: Weekday[]
  startsOn: Date
  endsOn: Date | null
  timeZone: string
}): BatchSummaryDto {
  return {
    id: batch.id,
    name: batch.name,
    classLevel: LEVEL_TO_CLASS[batch.level],
    medium: batch.medium,
    defaultStartTime: formatTimeOfDay(batch.defaultStartTime),
    defaultEndTime: formatTimeOfDay(batch.defaultEndTime),
    defaultWeekdays: batch.defaultWeekdays,
    startsOn: formatDateOnly(batch.startsOn),
    endsOn: batch.endsOn ? formatDateOnly(batch.endsOn) : null,
    timeZone: batch.timeZone,
  }
}

function toPlansDto(plans: BatchWithPlans['plans']): FeePlanDto[] {
  return plans.map(plan => ({
    id: plan.id,
    kind: plan.kind,
    version: plan.version,
    totalPaise: plan.totalPaise.toString(),
    parts: plan.parts.map(part => ({
      sequence: part.sequence,
      amountPaise: part.amountPaise.toString(),
      dueOn: formatDateOnly(part.dueOn),
    })),
  }))
}

function toBatchDetail(batch: BatchWithPlans): BatchDetailDto {
  return {
    ...toBatchSummary(batch),
    plans: toPlansDto(batch.plans),
  }
}

function toStaffBatchDetail(batch: BatchWithPlans): StaffBatchDetailDto {
  return {
    ...toBatchDetail(batch),
    archivedAt: batch.archivedAt ? batch.archivedAt.toISOString() : null,
  }
}

@Injectable()
export class BatchesService {
  constructor(private db: PrismaService, private sessions: SessionsService) {}

  async listAvailable(classLevel?: string, mediumParam?: string): Promise<BatchSummaryDto[]> {
    const level = classLevel === undefined ? undefined : parseClassLevel(classLevel).level
    const medium = mediumParam === undefined ? undefined : parseMedium(mediumParam)
    const batches = await this.db.batch.findMany({
      where: {
        archivedAt: null,
        // Publicly available paid batches must have at least one active fee plan.
        plans: { some: { retiredAt: null } },
        ...(level !== undefined && { level }),
        ...(medium !== undefined && { medium }),
      },
      orderBy: [{ startsOn: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        level: true,
        medium: true,
        defaultStartTime: true,
        defaultEndTime: true,
        defaultWeekdays: true,
        startsOn: true,
        endsOn: true,
        timeZone: true,
      },
    })
    return batches.map(toBatchSummary)
  }

  async getAvailable(rawId: string): Promise<BatchDetailDto> {
    const id = parseUuid(rawId, 'batch ID')
    const batch = await this.db.batch.findFirst({
      where: {
        id,
        archivedAt: null,
        plans: { some: { retiredAt: null } },
      },
      include: activePlansInclude,
    })
    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
    return toBatchDetail(batch)
  }

  async createBatch(
    actor: Principal,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ batch: StaffBatchDetailDto; replayed: boolean }> {
    const input = parseCreateInput(body)
    const operation = 'CREATE_BATCH'
    const fingerprint = fingerprintPayload({
      name: input.name,
      classLevel: input.classLevel,
      medium: input.medium,
      defaultStartTime: input.defaultStartTimeStr,
      defaultEndTime: input.defaultEndTimeStr,
      defaultWeekdays: input.defaultWeekdays,
      startsOn: input.startsOnStr,
      endsOn: input.endsOnStr,
      timeZone: input.timeZone,
      plans: serializePlansForHash(input.plans),
      ...(input.teacherIds.length > 0 && { teacherIds: input.teacherIds }),
      ...(input.initialSchedule && { initialSchedule: input.initialSchedule }),
    })

    return this.db.$transaction(async tx => {
      const now = new Date()
      if (idempotencyKey) {
        const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayId) {
          const existing = await tx.batch.findUnique({ where: { id: replayId }, include: activePlansInclude })
          if (!existing) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
          return { batch: toStaffBatchDetail(existing), replayed: true }
        }
      }

      const created = await tx.batch.create({
        data: {
          name: input.name,
          level: input.level,
          medium: input.medium,
          defaultStartTime: input.defaultStartTime,
          defaultEndTime: input.defaultEndTime,
          defaultWeekdays: input.defaultWeekdays,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          timeZone: input.timeZone,
          plans: {
            create: input.plans.map(plan => ({
              kind: plan.kind,
              version: 1,
              totalPaise: plan.totalPaise,
              parts: {
                create: plan.parts.map(part => ({
                  sequence: part.sequence,
                  amountPaise: part.amountPaise,
                  dueOn: part.dueOn,
                })),
              },
            })),
          },
        },
        include: activePlansInclude,
      })

      if (input.teacherIds.length) {
        await createBatchTeacherAssignments(tx, created.id, input.teacherIds, actor.accountId, now)
      }
      if (input.initialSchedule) {
        await this.sessions.generateInTransaction(tx, actor, created, now, {
          from: input.initialSchedule.from ?? input.startsOnStr,
          to: input.initialSchedule.until,
          excludeDates: input.initialSchedule.excludeDates,
        })
      }

      await tx.auditEntry.create({
        data: {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'BATCH_CREATED',
          subjectRef: 'batch:' + created.id,
          occurredAt: now,
        },
      })

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, created.id, now)
      }

      return { batch: toStaffBatchDetail(created), replayed: false }
    })
  }

  async updateBatch(
    actor: Principal,
    rawId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<StaffBatchDetailDto> {
    const id = parseUuid(rawId, 'batch ID')
    const input = parseUpdateInput(body)
    const operation = 'UPDATE_BATCH:' + id
    const fingerprint = fingerprintPayload({
      id,
      ...(input.name !== undefined && { name: input.name }),
      ...(input.classLevel !== undefined && { classLevel: input.classLevel }),
      ...(input.medium !== undefined && { medium: input.medium }),
      ...(input.defaultStartTimeStr !== undefined && { defaultStartTime: input.defaultStartTimeStr }),
      ...(input.defaultEndTimeStr !== undefined && { defaultEndTime: input.defaultEndTimeStr }),
      ...(input.defaultWeekdays !== undefined && { defaultWeekdays: input.defaultWeekdays }),
      ...(input.startsOnStr !== undefined && { startsOn: input.startsOnStr }),
      ...(input.endsOnStr !== undefined && { endsOn: input.endsOnStr }),
      ...(input.timeZone !== undefined && { timeZone: input.timeZone }),
      ...(input.archived !== undefined && { archived: input.archived }),
      ...(input.plans !== undefined && { plans: serializePlansForHash(input.plans) }),
    })

    return this.db.$transaction(async tx => {
      const now = new Date()
      if (idempotencyKey) {
        const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayId) {
          const existing = await tx.batch.findUnique({ where: { id: replayId }, include: activePlansInclude })
          if (!existing) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
          return toStaffBatchDetail(existing)
        }
      }

      // Serialize updates and plan versioning for the same batch.
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${id}::uuid FOR UPDATE`
      const current = await tx.batch.findUnique({ where: { id } })
      if (!current) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

      const effectiveStartTime = input.defaultStartTimeStr ?? formatTimeOfDay(current.defaultStartTime)
      const effectiveEndTime = input.defaultEndTimeStr ?? formatTimeOfDay(current.defaultEndTime)
      if (effectiveEndTime <= effectiveStartTime) {
        fail(400, 'INVALID_INPUT', 'defaultEndTime must be after defaultStartTime.')
      }

      const effectiveStartsOn = input.startsOnStr ?? formatDateOnly(current.startsOn)
      const effectiveEndsOn =
        input.endsOnStr !== undefined
          ? input.endsOnStr
          : current.endsOn
            ? formatDateOnly(current.endsOn)
            : null
      if (effectiveEndsOn !== null && effectiveEndsOn < effectiveStartsOn) {
        fail(400, 'INVALID_INPUT', 'endsOn must be on or after startsOn.')
      }

      // Prevent batch date/timezone edits from stranding active, closed, or attendance-bearing sessions.
      const effectiveTimeZone = input.timeZone ?? current.timeZone
      if (
        input.startsOnStr !== undefined ||
        input.endsOnStr !== undefined ||
        input.timeZone !== undefined
      ) {
        const guardedSessions = await tx.classSession.findMany({
          where: {
            batchId: id,
            OR: [
              { cancelledAt: null },
              { closedAt: { not: null } },
              { marks: { some: {} } },
            ],
          },
          select: { id: true, startsAt: true },
        })
        for (const session of guardedSessions) {
          const localDate = utcDateToLocalDateStr(session.startsAt, effectiveTimeZone)
          if (localDate < effectiveStartsOn || (effectiveEndsOn !== null && localDate > effectiveEndsOn)) {
            fail(
              409,
              'BATCH_DATES_CONFLICT',
              'Cannot change batch dates because existing scheduled or historical sessions fall outside the new range.',
            )
          }
        }
      }

      const data: Prisma.BatchUpdateInput = {}
      if (input.name !== undefined) data.name = input.name
      if (input.level !== undefined) data.level = input.level
      if (input.medium !== undefined) data.medium = input.medium
      if (input.defaultStartTime !== undefined) data.defaultStartTime = input.defaultStartTime
      if (input.defaultEndTime !== undefined) data.defaultEndTime = input.defaultEndTime
      if (input.defaultWeekdays !== undefined) data.defaultWeekdays = input.defaultWeekdays
      if (input.startsOn !== undefined) data.startsOn = input.startsOn
      if (input.endsOn !== undefined) data.endsOn = input.endsOn
      if (input.timeZone !== undefined) data.timeZone = input.timeZone

      let action = 'BATCH_UPDATED'
      if (input.archived === true && current.archivedAt === null) {
        data.archivedAt = now
        action = 'BATCH_ARCHIVED'
      } else if (input.archived === false && current.archivedAt !== null) {
        data.archivedAt = null
        action = 'BATCH_RESTORED'
      }

      if (Object.keys(data).length > 0) {
        await tx.batch.update({ where: { id }, data })
      }

      if (input.plans && input.plans.length > 0) {
        for (const plan of input.plans) {
          await tx.feePlan.updateMany({
            where: { batchId: id, kind: plan.kind, retiredAt: null },
            data: { retiredAt: now },
          })
          const max = await tx.feePlan.aggregate({
            where: { batchId: id, kind: plan.kind },
            _max: { version: true },
          })
          await tx.feePlan.create({
            data: {
              batchId: id,
              kind: plan.kind,
              version: (max._max.version ?? 0) + 1,
              totalPaise: plan.totalPaise,
              parts: {
                create: plan.parts.map(part => ({
                  sequence: part.sequence,
                  amountPaise: part.amountPaise,
                  dueOn: part.dueOn,
                })),
              },
            },
          })
        }
      }

      const updated = await tx.batch.findUniqueOrThrow({ where: { id }, include: activePlansInclude })

      await tx.auditEntry.create({
        data: {
          actorId: actor.accountId,
          actorRole: actor.role,
          action,
          subjectRef: 'batch:' + id,
          occurredAt: now,
        },
      })

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, id, now)
      }

      return toStaffBatchDetail(updated)
    })
  }
}
