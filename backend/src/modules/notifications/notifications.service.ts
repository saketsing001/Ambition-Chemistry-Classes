import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { Prisma } from '../../generated/prisma/client'
import { parseBooleanQuery, parseUuid } from '../batches/schedule.utils'
import { decodeCursor, encodeCursor, parseLimit } from '../directory/directory.utils'
import { fail, type Principal } from '../identity/identity.service'
import { AudienceResolverService } from './audience-resolver.service'

export type NoticeItemDto = {
  id: string
  kind: string
  title: string
  summary: string
  sourceRef: string
  createdAt: string
  readAt: string | null
}

export type NoticeReadResultDto = {
  id: string
  readAt: string
}

const MAX_SCAN_ROUNDS = 5
const MAX_OUTBOX_ATTEMPTS = 5
const BASE_RETRY_MS = 60_000
const MAX_RETRY_MS = 3_600_000

@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly resolver: AudienceResolverService,
  ) {}

  /**
   * Materializes Notice rows for one OutboxEvent transactionally and idempotently.
   * Deduplicates recipients by (eventId, recipientId, role).
   */
  async dispatchEvent(eventIdRaw: string): Promise<{ processed: boolean; createdCount: number }> {
    const eventId = parseUuid(eventIdRaw, 'event ID')
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "OutboxEvent" WHERE id = ${eventId}::uuid FOR UPDATE`
      const event = await tx.outboxEvent.findUnique({ where: { id: eventId } })
      if (!event || event.processedAt) {
        return { processed: false, createdCount: 0 }
      }
      const now = new Date()
      const recipients = await this.resolver.resolveRecipients(tx, event, now)
      let createdCount = 0
      if (recipients.length > 0) {
        const result = await tx.notice.createMany({
          data: recipients.map(recipient => ({
            eventId: event.id,
            recipientId: recipient.recipientId,
            role: recipient.role,
            grantId: recipient.grantId,
            createdAt: now,
          })),
          skipDuplicates: true,
        })
        createdCount = result.count
      }
      await tx.outboxEvent.update({
        where: { id: event.id },
        data: { processedAt: now, attempts: { increment: 1 } },
      })
      return { processed: true, createdCount }
    })
  }

  /**
   * Materializes Notice rows inside an existing publisher transaction (for #14 or direct hooks).
   */
  async deliverEventInTx(
    tx: Prisma.TransactionClient,
    event: { id: string; eventKey: string; kind: string; sourceRef: string; occurredAt: Date },
    now = new Date(),
  ): Promise<number> {
    await tx.$queryRaw`SELECT id FROM "OutboxEvent" WHERE id = ${event.id}::uuid FOR UPDATE`
    const current = await tx.outboxEvent.findUnique({ where: { id: event.id } })
    if (!current || current.processedAt) {
      return 0
    }
    const recipients = await this.resolver.resolveRecipients(tx, current, now)
    let createdCount = 0
    if (recipients.length > 0) {
      const result = await tx.notice.createMany({
        data: recipients.map(recipient => ({
          eventId: current.id,
          recipientId: recipient.recipientId,
          role: recipient.role,
          grantId: recipient.grantId,
          createdAt: now,
        })),
        skipDuplicates: true,
      })
      createdCount = result.count
    }
    await tx.outboxEvent.update({
      where: { id: current.id },
      data: { processedAt: now, attempts: { increment: 1 } },
    })
    return createdCount
  }

  async processPendingOutbox(limit = 25): Promise<{ processed: number; failed: number }> {
    const now = new Date()
    const bounded = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 100)) : 25
    const pending = await this.db.outboxEvent.findMany({
      where: {
        processedAt: null,
        attempts: { lt: MAX_OUTBOX_ATTEMPTS },
        availableAt: { lte: now },
      },
      orderBy: [{ availableAt: 'asc' }, { id: 'asc' }],
      take: bounded,
      select: { id: true, kind: true, attempts: true },
    })
    let processed = 0
    let failed = 0
    for (const row of pending) {
      try {
        const result = await this.dispatchEvent(row.id)
        if (result.processed) processed++
      } catch (err) {
        failed++
        const nextAttempt = row.attempts + 1
        const backoffMs = Math.min(BASE_RETRY_MS * (2 ** Math.max(0, row.attempts)), MAX_RETRY_MS)
        const errorName = err instanceof Error ? err.name : 'UnknownError'
        console.error(`notifications.dispatch_failed eventId=${row.id} kind=${row.kind} attempt=${nextAttempt} error=${errorName}`)
        await this.db.outboxEvent.updateMany({
          where: { id: row.id, processedAt: null },
          data: {
            attempts: { increment: 1 },
            availableAt: new Date(Date.now() + backoffMs),
          },
        }).catch(() => {})
      }
    }
    return { processed, failed }
  }

  async listMyNotices(
    actor: Principal,
    query: { cursor?: unknown; limit?: unknown; unreadOnly?: unknown },
  ): Promise<{ items: NoticeItemDto[]; nextCursor: string | null }> {
    const limit = parseLimit(query.limit)
    const unreadOnly = parseBooleanQuery(query.unreadOnly, false, 'unreadOnly')
    let cursor = decodeCursor(query.cursor)
    const now = new Date()
    const items: NoticeItemDto[] = []
    let hasMore = false

    for (let round = 0; round < MAX_SCAN_ROUNDS && items.length < limit; round++) {
      const fetchSize = limit + 1
      const rows = await this.db.notice.findMany({
        where: {
          recipientId: actor.accountId,
          role: actor.role,
          grantId: actor.grantId,
          ...(unreadOnly && { readAt: null }),
          ...(cursor && {
            OR: [
              { createdAt: { lt: cursor.date } },
              { createdAt: cursor.date, eventId: { lt: cursor.id } },
            ],
          }),
        },
        include: {
          event: {
            select: { id: true, eventKey: true, kind: true, sourceRef: true, occurredAt: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { eventId: 'desc' }],
        take: fetchSize,
      })

      if (rows.length === 0) {
        hasMore = false
        break
      }

      let lastScanned: { createdAt: Date; eventId: string } | null = null
      let exhaustedBatch = true
      for (const row of rows) {
        if (items.length >= limit) {
          exhaustedBatch = false
          break
        }
        lastScanned = row
        const presentation = await this.resolver.resolveVisiblePresentation(this.db, actor, row.event, now)
        if (!presentation) continue
        items.push({
          id: row.eventId,
          kind: row.event.kind,
          title: presentation.title,
          summary: presentation.summary,
          sourceRef: row.event.sourceRef,
          createdAt: row.createdAt.toISOString(),
          readAt: row.readAt ? row.readAt.toISOString() : null,
        })
      }

      if (!exhaustedBatch) {
        if (lastScanned) {
          cursor = { date: lastScanned.createdAt, id: lastScanned.eventId }
        }
        hasMore = true
        break
      }
      if (rows.length < fetchSize) {
        hasMore = false
        break
      }
      if (lastScanned) {
        cursor = { date: lastScanned.createdAt, id: lastScanned.eventId }
        hasMore = true
      }
    }

    const nextCursor = hasMore && cursor ? encodeCursor(cursor.date, cursor.id) : null
    return { items, nextCursor }
  }

  async markRead(actor: Principal, rawEventId: string): Promise<NoticeReadResultDto> {
    const eventId = parseUuid(rawEventId, 'notice ID')
    const now = new Date()

    const notice = await this.db.notice.findUnique({
      where: {
        eventId_recipientId_role: {
          eventId,
          recipientId: actor.accountId,
          role: actor.role,
        },
      },
      include: {
        event: {
          select: { id: true, eventKey: true, kind: true, sourceRef: true, occurredAt: true },
        },
      },
    })

    if (!notice || notice.grantId !== actor.grantId) {
      fail(404, 'NOTICE_NOT_FOUND', 'Notice not found.')
    }

    const visible = await this.resolver.resolveVisiblePresentation(this.db, actor, notice.event, now)
    if (!visible) {
      fail(404, 'NOTICE_NOT_FOUND', 'Notice not found.')
    }

    if (notice.readAt) {
      return { id: notice.eventId, readAt: notice.readAt.toISOString() }
    }

    await this.db.notice.updateMany({
      where: {
        eventId,
        recipientId: actor.accountId,
        role: actor.role,
        grantId: actor.grantId,
        readAt: null,
      },
      data: { readAt: now },
    })

    const updated = await this.db.notice.findUnique({
      where: {
        eventId_recipientId_role: {
          eventId,
          recipientId: actor.accountId,
          role: actor.role,
        },
      },
      select: { eventId: true, readAt: true },
    })
    if (!updated || !updated.readAt) {
      fail(404, 'NOTICE_NOT_FOUND', 'Notice not found.')
    }
    return { id: updated.eventId, readAt: updated.readAt.toISOString() }
  }
}
