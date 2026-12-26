import type { Prisma } from '../../generated/prisma/client'
import { fail } from '../identity/identity.service'

/**
 * Closed Priority 1 notification event contract shared by:
 * - #12 Ayush (announcements)
 * - #13 Yash (attendance absence events)
 * - #14 Kishan (assignment published events)
 * - #4 Ayush (session reschedule/cancel events)
 *
 * Payment, installment reminder and exam events are intentionally deferred.
 */
export const P1_EVENT_KINDS = [
  'ATTENDANCE_ABSENT',
  'ANNOUNCEMENT_PUBLISHED',
  'ASSIGNMENT_PUBLISHED',
  'SESSION_RESCHEDULED',
  'SESSION_CANCELLED',
] as const

export type P1EventKind = (typeof P1_EVENT_KINDS)[number]

export type OutboxEventInput = {
  kind: P1EventKind
  eventKey: string
  sourceRef: string
  occurredAt: Date
}

export function isP1EventKind(kind: string): kind is P1EventKind {
  return (P1_EVENT_KINDS as readonly string[]).includes(kind)
}

export function assertSupportedEventKind(kind: string): P1EventKind {
  if (!isP1EventKind(kind)) {
    fail(400, 'UNSUPPORTED_EVENT_KIND', 'Notification event kind is not supported.')
  }
  return kind
}

export function assignmentPublishedEvent(assignmentId: string, occurredAt: Date): OutboxEventInput {
  return {
    kind: 'ASSIGNMENT_PUBLISHED',
    eventKey: `assignment_published:${assignmentId}`,
    sourceRef: `assignment:${assignmentId}`,
    occurredAt,
  }
}

export function announcementPublishedEvent(announcementId: string, occurredAt: Date): OutboxEventInput {
  return {
    kind: 'ANNOUNCEMENT_PUBLISHED',
    eventKey: `announcement_published:${announcementId}`,
    sourceRef: `announcement:${announcementId}`,
    occurredAt,
  }
}

export function attendanceAbsentEvent(sessionId: string, enrollmentId: string, occurredAt: Date): OutboxEventInput {
  return {
    kind: 'ATTENDANCE_ABSENT',
    eventKey: `attendance_absent:${sessionId}:${enrollmentId}`,
    sourceRef: `attendance:${sessionId}:${enrollmentId}`,
    occurredAt,
  }
}

export async function recordOutboxEvents(tx: Prisma.TransactionClient, events: OutboxEventInput[]) {
  if (events.length === 0) return
  for (const event of events) {
    assertSupportedEventKind(event.kind)
  }
  await tx.outboxEvent.createMany({
    data: events.map(event => ({
      eventKey: event.eventKey,
      kind: event.kind,
      sourceRef: event.sourceRef,
      occurredAt: event.occurredAt,
      availableAt: event.occurredAt,
    })),
    skipDuplicates: true,
  })
}
