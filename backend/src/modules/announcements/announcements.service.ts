import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { checkOrLockRequestKey, fingerprintPayload, saveRequestKey } from '../batches/request-keys'
import {
  assertAllowedKeys,
  isPlainObject,
  parseTrimmedString,
  parseUuid,
} from '../batches/schedule.utils'
import { activeEnrollmentWhere } from '../access/access.filters'
import { decodeCursor, encodeCursor, parseLimit } from '../directory/directory.utils'
import { fail, type Principal } from '../identity/identity.service'

export type AnnouncementResultDto = {
  id: string
  title: string
  body: string
  studentTargetCount: number
  batchTargetCount: number
  distinctActiveAudienceCount: number
  createdAt: string
}

export type StaffAnnouncementHistoryItemDto = {
  id: string
  title: string
  body: string
  createdAt: string
  authorName: string | null
  studentTargetCount: number
  batchTargetCount: number
}

export type StaffAnnouncementHistoryPageDto = {
  items: StaffAnnouncementHistoryItemDto[]
  nextCursor: string | null
  total: number
}

const MAX_STUDENT_TARGETS = 200
const MAX_BATCH_TARGETS = 50

function parseUuidList(value: unknown, max: number, label: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Provide up to ${max} UUIDs.`)
  }
  const set = new Set<string>()
  for (const item of value) {
    set.add(parseUuid(item, label))
  }
  return [...set].sort()
}

@Injectable()
export class AnnouncementsService {
  constructor(private db: PrismaService) {}

  async createAnnouncement(
    actor: Principal,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ announcement: AnnouncementResultDto; replayed: boolean }> {
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['title', 'body', 'studentIds', 'batchIds'])

    const title = parseTrimmedString(body.title, 160, 'title')
    const messageBody = parseTrimmedString(body.body, 4000, 'body')
    const studentIds = parseUuidList(body.studentIds, MAX_STUDENT_TARGETS, 'studentIds')
    const batchIds = parseUuidList(body.batchIds, MAX_BATCH_TARGETS, 'batchIds')

    if (studentIds.length === 0 && batchIds.length === 0) {
      fail(400, 'INVALID_INPUT', 'Select at least one studentId or batchId.')
    }

    const operation = 'CREATE_ANNOUNCEMENT'
    const fingerprint = fingerprintPayload({
      title,
      body: messageBody,
      studentIds,
      batchIds,
    })

    return this.db.$transaction(async tx => {
      const now = new Date()

      if (idempotencyKey) {
        const replayRef = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayRef) {
          const saved = JSON.parse(replayRef) as { id: string; distinctActiveAudienceCount: number }
          const existing = await tx.announcement.findUnique({
            where: { id: saved.id },
            select: {
              id: true,
              title: true,
              body: true,
              createdAt: true,
              _count: { select: { studentTargets: true, batchTargets: true } },
            },
          })
          if (!existing) fail(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.')
          return {
            announcement: {
              id: existing.id,
              title: existing.title,
              body: existing.body,
              studentTargetCount: existing._count.studentTargets,
              batchTargetCount: existing._count.batchTargets,
              distinctActiveAudienceCount: saved.distinctActiveAudienceCount,
              createdAt: existing.createdAt.toISOString(),
            },
            replayed: true,
          }
        }
      }

      // Validate every target atomically before writing anything.
      if (studentIds.length > 0) {
        const foundStudents = await tx.student.count({ where: { id: { in: studentIds } } })
        if (foundStudents !== studentIds.length) {
          fail(400, 'INVALID_TARGET', 'One or more target students do not exist.')
        }
      }

      if (batchIds.length > 0) {
        const foundBatches = await tx.batch.count({
          where: { id: { in: batchIds }, archivedAt: null },
        })
        if (foundBatches !== batchIds.length) {
          fail(400, 'INVALID_TARGET', 'One or more target batches do not exist or are archived.')
        }
      }

      // Compute deduplicated active audience count for confirmation; delivery belongs to #10.
      const audience = new Set<string>(studentIds)
      if (batchIds.length > 0) {
        const activeMembers = await tx.enrollment.findMany({
          where: { batchId: { in: batchIds }, ...activeEnrollmentWhere(now) },
          select: { studentId: true },
        })
        for (const member of activeMembers) {
          audience.add(member.studentId)
        }
      }

      const created = await tx.announcement.create({
        data: {
          authorId: actor.accountId,
          title,
          body: messageBody,
          createdAt: now,
          ...(studentIds.length > 0 && {
            studentTargets: {
              createMany: { data: studentIds.map(studentId => ({ studentId })) },
            },
          }),
          ...(batchIds.length > 0 && {
            batchTargets: {
              createMany: { data: batchIds.map(batchId => ({ batchId })) },
            },
          }),
        },
        select: {
          id: true,
          title: true,
          body: true,
          createdAt: true,
        },
      })

      // Outbox stores only event kind and stable source reference (no PII or message content).
      await tx.outboxEvent.create({
        data: {
          eventKey: `announcement_published:${created.id}`,
          kind: 'ANNOUNCEMENT_PUBLISHED',
          sourceRef: `announcement:${created.id}`,
          occurredAt: now,
        },
      })

      await tx.auditEntry.create({
        data: {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'ANNOUNCEMENT_CREATED',
          subjectRef: `announcement:${created.id}`,
          occurredAt: now,
        },
      })

      const distinctActiveAudienceCount = audience.size

      if (idempotencyKey) {
        await saveRequestKey(
          tx,
          actor,
          operation,
          idempotencyKey,
          fingerprint,
          JSON.stringify({ id: created.id, distinctActiveAudienceCount }),
          now,
        )
      }

      return {
        announcement: {
          id: created.id,
          title: created.title,
          body: created.body,
          studentTargetCount: studentIds.length,
          batchTargetCount: batchIds.length,
          distinctActiveAudienceCount,
          createdAt: created.createdAt.toISOString(),
        },
        replayed: false,
      }
    })
  }

  async listAnnouncements(query: {
    limit?: unknown
    cursor?: unknown
  }): Promise<StaffAnnouncementHistoryPageDto> {
    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const cursorWhere = cursor
      ? {
          OR: [
            { createdAt: { lt: cursor.date } },
            { createdAt: cursor.date, id: { lt: cursor.id } },
          ],
        }
      : undefined

    const [total, rows] = await this.db.$transaction([
      this.db.announcement.count(),
      this.db.announcement.findMany({
        where: cursorWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          title: true,
          body: true,
          createdAt: true,
          author: { select: { name: true } },
          _count: { select: { studentTargets: true, batchTargets: true } },
        },
      }),
    ], { isolationLevel: 'RepeatableRead' })

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const last = pageRows[pageRows.length - 1]
    const nextCursor = hasMore && last ? encodeCursor(last.createdAt, last.id) : null

    return {
      items: pageRows.map(row => ({
        id: row.id,
        title: row.title,
        body: row.body,
        createdAt: row.createdAt.toISOString(),
        authorName: row.author.name,
        studentTargetCount: row._count.studentTargets,
        batchTargetCount: row._count.batchTargets,
      })),
      nextCursor,
      total,
    }
  }
}
