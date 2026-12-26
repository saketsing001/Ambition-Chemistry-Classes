import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { FilePurpose, Prisma, Role } from '../../generated/prisma/client'
import { EnrollmentAccessService } from '../access/enrollment-access.service'
import { StaffAccessService } from '../access/staff-access.service'
import { checkOrLockRequestKey, fingerprintPayload, saveRequestKey } from '../batches/request-keys'
import {
  assertAllowedKeys,
  isPlainObject,
  parseIsoInstant,
  parseTrimmedString,
  parseUuid,
} from '../batches/schedule.utils'
import { decodeCursor, encodeCursor, parseLimit } from '../directory/directory.utils'
import { FilesService } from '../files/files.service'
import { fail, type Principal } from '../identity/identity.service'
import { assignmentPublishedEvent, recordOutboxEvents } from '../notifications/notification-events'
import { NotificationsService } from '../notifications/notifications.service'

export type SubmissionStatus = 'PENDING' | 'SUBMITTED' | 'COMPLETED'

export type MaterialItemDto = {
  id: string
  batchId: string
  title: string
  assetId: string
  publishedAt: string
}

export type StudentSubmissionSummaryDto = {
  status: SubmissionStatus
  assetId: string | null
  submittedAt: string | null
  completedAt: string | null
}

export type AssignmentItemDto = {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string
  dueAt: string
  submissionStatus?: SubmissionStatus
}

export type AssignmentDetailDto = {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string | null
  dueAt: string
  submission?: StudentSubmissionSummaryDto
}

export type SubmissionRecordDto = {
  assignmentId: string
  enrollmentId: string
  studentId: string
  assetId: string
  status: 'SUBMITTED' | 'COMPLETED'
  submittedAt: string
  completedAt: string | null
  reviewerId: string | null
}

export type StaffSubmissionItemDto = SubmissionRecordDto & {
  studentName: string | null
}

function toSubmissionStatus(submission: { completedAt: Date | null } | null | undefined): SubmissionStatus {
  if (!submission) return 'PENDING'
  return submission.completedAt ? 'COMPLETED' : 'SUBMITTED'
}

@Injectable()
export class CourseworkService {
  constructor(
    private readonly db: PrismaService,
    private readonly staffAccess: StaffAccessService,
    private readonly enrollmentAccess: EnrollmentAccessService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  private async ensureBatchExists(batchId: string) {
    const batch = await this.db.batch.findUnique({ where: { id: batchId }, select: { id: true } })
    if (!batch) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')
  }

  private async assertBatchReader(actor: Principal, batchId: string, now: Date) {
    if (actor.role === Role.ADMIN) {
      await this.ensureBatchExists(batchId)
      return { kind: 'staff' as const }
    }
    if (actor.role === Role.TEACHER) {
      await this.staffAccess.assertCanAccessBatch(actor, batchId)
      return { kind: 'staff' as const }
    }
    if (actor.role === Role.STUDENT) {
      const enrollment = await this.enrollmentAccess.assertEnrollment(actor, batchId, now)
      return { kind: 'student' as const, enrollmentId: enrollment.id }
    }
    fail(403, 'FORBIDDEN', 'Access denied.')
  }

  private async assertStaffAssignmentScope(actor: Principal, assignmentId: string) {
    const assignment = await this.db.assignment.findUnique({
      where: { id: assignmentId },
      select: { id: true, batchId: true, publishedAt: true, dueAt: true, cancelledAt: true },
    })
    if (!assignment) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
    if (actor.role === Role.ADMIN) return assignment
    if (actor.role !== Role.TEACHER) fail(403, 'FORBIDDEN', 'Access denied.')
    const batchIds = await this.staffAccess.teacherBatchIds(actor, new Date())
    if (!batchIds.includes(assignment.batchId)) {
      // Conceal cross-batch assignment IDs.
      fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
    }
    return assignment
  }

  async publishMaterial(
    actor: Principal,
    rawBatchId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ item: MaterialItemDto; replayed: boolean }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    await this.staffAccess.assertCanAccessBatch(actor, batchId)

    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['title', 'assetId'])
    const title = parseTrimmedString(body.title, 200, 'title')
    const assetId = parseUuid(body.assetId, 'assetId')

    const operation = 'PUBLISH_MATERIAL'
    const fingerprint = fingerprintPayload({ batchId, title, assetId })

    return this.db.$transaction(async tx => {
      const now = new Date()
      if (idempotencyKey) {
        const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayId) {
          const existing = await tx.material.findUnique({ where: { id: replayId } })
          if (!existing) fail(404, 'MATERIAL_NOT_FOUND', 'Material not found.')
          return {
            item: {
              id: existing.id,
              batchId: existing.batchId,
              title: existing.title,
              assetId: existing.assetId,
              publishedAt: existing.publishedAt!.toISOString(),
            },
            replayed: true,
          }
        }
      }

      const batch = await tx.batch.findUnique({ where: { id: batchId }, select: { id: true, archivedAt: true } })
      if (!batch || batch.archivedAt) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

      await this.files.assertAssetUsable(tx, {
        assetId,
        ownerId: actor.accountId,
        expectedPurpose: FilePurpose.MATERIAL,
        now,
      })

      const created = await tx.material.create({
        data: {
          batchId,
          authorId: actor.accountId,
          title,
          assetId,
          publishedAt: now,
        },
      })

      await tx.auditEntry.create({
        data: {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'MATERIAL_PUBLISHED',
          subjectRef: `material:${created.id}`,
          occurredAt: now,
        },
      })

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, created.id, now)
      }

      return {
        item: {
          id: created.id,
          batchId: created.batchId,
          title: created.title,
          assetId: created.assetId,
          publishedAt: created.publishedAt!.toISOString(),
        },
        replayed: false,
      }
    })
  }

  async publishAssignment(
    actor: Principal,
    rawBatchId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ item: AssignmentItemDto; replayed: boolean }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    await this.staffAccess.assertCanAccessBatch(actor, batchId)

    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['title', 'instructions', 'dueAt', 'assetId'])
    const title = parseTrimmedString(body.title, 200, 'title')
    const instructions = parseTrimmedString(body.instructions, 4000, 'instructions')
    const dueAt = parseIsoInstant(body.dueAt, 'dueAt')
    const assetId = body.assetId === undefined || body.assetId === null ? null : parseUuid(body.assetId, 'assetId')

    const operation = 'PUBLISH_ASSIGNMENT'
    const fingerprint = fingerprintPayload({
      batchId,
      title,
      instructions,
      dueAt: dueAt.toISOString(),
      assetId,
    })

    return this.db.$transaction(async tx => {
      const now = new Date()
      if (idempotencyKey) {
        const replayId = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayId) {
          const existing = await tx.assignment.findUnique({ where: { id: replayId } })
          if (!existing) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
          return {
            item: {
              id: existing.id,
              batchId: existing.batchId,
              title: existing.title,
              instructions: existing.instructions,
              assetId: existing.assetId,
              publishedAt: existing.publishedAt!.toISOString(),
              dueAt: existing.dueAt.toISOString(),
            },
            replayed: true,
          }
        }
      }

      const batch = await tx.batch.findUnique({ where: { id: batchId }, select: { id: true, archivedAt: true } })
      if (!batch || batch.archivedAt) fail(404, 'BATCH_NOT_FOUND', 'Batch not found.')

      // Matches PostgreSQL CHECK ("dueAt" > "publishedAt").
      if (dueAt <= now) {
        fail(400, 'INVALID_DEADLINE', 'Assignment dueAt must be in the future.')
      }

      if (assetId) {
        await this.files.assertAssetUsable(tx, {
          assetId,
          ownerId: actor.accountId,
          expectedPurpose: FilePurpose.ASSIGNMENT,
          now,
        })
      }

      const created = await tx.assignment.create({
        data: {
          batchId,
          authorId: actor.accountId,
          title,
          instructions,
          assetId,
          publishedAt: now,
          dueAt,
        },
      })

      // Emit and materialize exactly one ASSIGNMENT_PUBLISHED notice per active batch member atomically.
      const outboxInput = assignmentPublishedEvent(created.id, now)
      await recordOutboxEvents(tx, [outboxInput])
      const event = await tx.outboxEvent.findUnique({ where: { eventKey: outboxInput.eventKey } })
      if (!event) {
        throw new Error('Failed to persist assignment notification event.')
      }
      await this.notifications.deliverEventInTx(tx, event, now)

      await tx.auditEntry.create({
        data: {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'ASSIGNMENT_PUBLISHED',
          subjectRef: `assignment:${created.id}`,
          occurredAt: now,
        },
      })

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, created.id, now)
      }

      return {
        item: {
          id: created.id,
          batchId: created.batchId,
          title: created.title,
          instructions: created.instructions,
          assetId: created.assetId,
          publishedAt: created.publishedAt!.toISOString(),
          dueAt: created.dueAt.toISOString(),
        },
        replayed: false,
      }
    })
  }

  async listMaterials(
    actor: Principal,
    rawBatchId: string,
    query: { cursor?: unknown; limit?: unknown },
  ): Promise<{ items: MaterialItemDto[]; nextCursor: string | null }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    const now = new Date()
    await this.assertBatchReader(actor, batchId, now)

    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const rows = await this.db.material.findMany({
      where: {
        batchId,
        publishedAt: { not: null, lte: now },
        ...(cursor && {
          OR: [
            { publishedAt: { lt: cursor.date } },
            { publishedAt: cursor.date, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })

    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows
    const last = page[page.length - 1]
    return {
      items: page.map(row => ({
        id: row.id,
        batchId: row.batchId,
        title: row.title,
        assetId: row.assetId,
        publishedAt: row.publishedAt!.toISOString(),
      })),
      nextCursor: hasMore && last ? encodeCursor(last.publishedAt!, last.id) : null,
    }
  }

  async listAssignments(
    actor: Principal,
    rawBatchId: string,
    query: { cursor?: unknown; limit?: unknown },
  ): Promise<{ items: AssignmentItemDto[]; nextCursor: string | null }> {
    const batchId = parseUuid(rawBatchId, 'batch ID')
    const now = new Date()
    const reader = await this.assertBatchReader(actor, batchId, now)

    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const rows = await this.db.assignment.findMany({
      where: {
        batchId,
        publishedAt: { not: null, lte: now },
        cancelledAt: null,
        ...(cursor && {
          OR: [
            { dueAt: { gt: cursor.date } },
            { dueAt: cursor.date, id: { gt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    })

    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows

    let statusByAssignment: Map<string, SubmissionStatus> | null = null
    if (reader.kind === 'student' && page.length > 0) {
      const subs = await this.db.submission.findMany({
        where: {
          enrollmentId: reader.enrollmentId,
          assignmentId: { in: page.map(r => r.id) },
        },
        select: { assignmentId: true, completedAt: true },
      })
      statusByAssignment = new Map(subs.map(s => [s.assignmentId, toSubmissionStatus(s)]))
    }

    const last = page[page.length - 1]
    return {
      items: page.map(row => ({
        id: row.id,
        batchId: row.batchId,
        title: row.title,
        instructions: row.instructions,
        assetId: row.assetId,
        publishedAt: row.publishedAt!.toISOString(),
        dueAt: row.dueAt.toISOString(),
        ...(statusByAssignment && { submissionStatus: statusByAssignment.get(row.id) ?? 'PENDING' }),
      })),
      nextCursor: hasMore && last ? encodeCursor(last.dueAt, last.id) : null,
    }
  }

  async getAssignment(actor: Principal, rawAssignmentId: string): Promise<AssignmentDetailDto> {
    const assignmentId = parseUuid(rawAssignmentId, 'assignment ID')
    const now = new Date()

    const assignment = await this.db.assignment.findUnique({ where: { id: assignmentId } })
    if (!assignment) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')

    if (actor.role === Role.ADMIN) {
      return {
        id: assignment.id,
        batchId: assignment.batchId,
        title: assignment.title,
        instructions: assignment.instructions,
        assetId: assignment.assetId,
        publishedAt: assignment.publishedAt ? assignment.publishedAt.toISOString() : null,
        dueAt: assignment.dueAt.toISOString(),
      }
    }

    if (actor.role === Role.TEACHER) {
      const batchIds = await this.staffAccess.teacherBatchIds(actor, now)
      if (!batchIds.includes(assignment.batchId)) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
      return {
        id: assignment.id,
        batchId: assignment.batchId,
        title: assignment.title,
        instructions: assignment.instructions,
        assetId: assignment.assetId,
        publishedAt: assignment.publishedAt ? assignment.publishedAt.toISOString() : null,
        dueAt: assignment.dueAt.toISOString(),
      }
    }

    if (actor.role === Role.STUDENT) {
      if (!assignment.publishedAt || assignment.publishedAt > now || assignment.cancelledAt) {
        fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
      }
      const student = await this.db.student.findUnique({ where: { accountId: actor.accountId }, select: { id: true } })
      const enrollment = student && await this.db.enrollment.findFirst({
        where: {
          studentId: student.id,
          batchId: assignment.batchId,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: { id: true },
      })
      if (!enrollment) {
        fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
      }
      const submission = await this.db.submission.findUnique({
        where: { assignmentId_enrollmentId: { assignmentId: assignment.id, enrollmentId: enrollment.id } },
        select: { assetId: true, submittedAt: true, completedAt: true },
      })
      return {
        id: assignment.id,
        batchId: assignment.batchId,
        title: assignment.title,
        instructions: assignment.instructions,
        assetId: assignment.assetId,
        publishedAt: assignment.publishedAt.toISOString(),
        dueAt: assignment.dueAt.toISOString(),
        submission: {
          status: toSubmissionStatus(submission),
          assetId: submission ? submission.assetId : null,
          submittedAt: submission ? submission.submittedAt.toISOString() : null,
          completedAt: submission?.completedAt ? submission.completedAt.toISOString() : null,
        },
      }
    }

    fail(403, 'FORBIDDEN', 'Access denied.')
  }

  async submitHomework(
    actor: Principal,
    rawAssignmentId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ item: SubmissionRecordDto; replayed: boolean }> {
    if (actor.role !== Role.STUDENT) {
      fail(403, 'FORBIDDEN', 'Only enrolled students can submit homework.')
    }
    const assignmentId = parseUuid(rawAssignmentId, 'assignment ID')
    if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Invalid request body.')
    assertAllowedKeys(body, ['assetId'])
    const assetId = parseUuid(body.assetId, 'assetId')

    const operation = 'SUBMIT_HOMEWORK'
    const fingerprint = fingerprintPayload({ assignmentId, assetId })

    return this.db.$transaction(async tx => {
      const now = new Date()
      const assignment = await tx.assignment.findUnique({ where: { id: assignmentId } })
      if (!assignment || !assignment.publishedAt || assignment.publishedAt > now || assignment.cancelledAt) {
        fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
      }

      const student = await tx.student.findUnique({ where: { accountId: actor.accountId }, select: { id: true } })
      if (!student) fail(403, 'FORBIDDEN', 'An active batch enrollment is required.')
      const enrollment = await tx.enrollment.findFirst({
        where: {
          studentId: student.id,
          batchId: assignment.batchId,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: { id: true, studentId: true, batchId: true },
      })
      if (!enrollment) {
        fail(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.')
      }

      if (idempotencyKey) {
        const replayRef = await checkOrLockRequestKey(tx, actor, operation, idempotencyKey, fingerprint, now)
        if (replayRef) {
          const [replayAssignmentId, replayEnrollmentId] = replayRef.split(':')
          const existing = replayAssignmentId === assignmentId && replayEnrollmentId
            ? await tx.submission.findUnique({
              where: { assignmentId_enrollmentId: { assignmentId, enrollmentId: replayEnrollmentId } },
            })
            : null
          if (!existing) fail(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.')
          return {
            item: {
              assignmentId: existing.assignmentId,
              enrollmentId: existing.enrollmentId,
              studentId: enrollment.studentId,
              assetId: existing.assetId,
              status: existing.completedAt ? 'COMPLETED' : 'SUBMITTED',
              submittedAt: existing.submittedAt.toISOString(),
              completedAt: existing.completedAt ? existing.completedAt.toISOString() : null,
              reviewerId: existing.reviewerId,
            },
            replayed: true,
          }
        }
      }

      // D7 default: no late submission or replacement after deadline.
      if (now > assignment.dueAt) {
        fail(409, 'ASSIGNMENT_DEADLINE_PASSED', 'The deadline for this assignment has passed.')
      }

      // Serialize concurrent submissions for the same (assignment, enrollment) and asset.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`submit:${assignmentId}:${enrollment.id}`}, 0))`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`submission_asset:${assetId}`}, 0))`

      const already = await tx.submission.findUnique({
        where: { assignmentId_enrollmentId: { assignmentId, enrollmentId: enrollment.id } },
        select: { assignmentId: true },
      })
      if (already) {
        fail(409, 'SUBMISSION_EXISTS', 'A submission has already been recorded for this assignment.')
      }

      await this.files.assertAssetUsable(tx, {
        assetId,
        ownerId: actor.accountId,
        expectedPurpose: FilePurpose.SUBMISSION,
        now,
      })

      const reusedAsset = await tx.submission.findFirst({
        where: { assetId },
        select: { assignmentId: true },
      })
      if (reusedAsset) {
        fail(409, 'ASSET_ALREADY_USED', 'This submission file has already been attached to a submission.')
      }

      let created
      try {
        created = await tx.submission.create({
          data: {
            assignmentId,
            enrollmentId: enrollment.id,
            batchId: assignment.batchId,
            assetId,
            submittedAt: now,
          },
        })
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          fail(409, 'SUBMISSION_EXISTS', 'A submission has already been recorded for this assignment.')
        }
        throw err
      }

      if (idempotencyKey) {
        await saveRequestKey(tx, actor, operation, idempotencyKey, fingerprint, `${assignmentId}:${enrollment.id}`, now)
      }

      return {
        item: {
          assignmentId: created.assignmentId,
          enrollmentId: created.enrollmentId,
          studentId: enrollment.studentId,
          assetId: created.assetId,
          status: 'SUBMITTED',
          submittedAt: created.submittedAt.toISOString(),
          completedAt: null,
          reviewerId: null,
        },
        replayed: false,
      }
    })
  }

  async listStaffSubmissions(
    actor: Principal,
    rawAssignmentId: string,
    query: { cursor?: unknown; limit?: unknown },
  ): Promise<{ items: StaffSubmissionItemDto[]; nextCursor: string | null; total: number }> {
    const assignmentId = parseUuid(rawAssignmentId, 'assignment ID')
    await this.assertStaffAssignmentScope(actor, assignmentId)

    const limit = parseLimit(query.limit)
    const cursor = decodeCursor(query.cursor)

    const baseWhere = { assignmentId }
    const [total, rows] = await Promise.all([
      this.db.submission.count({ where: baseWhere }),
      this.db.submission.findMany({
        where: {
          ...baseWhere,
          ...(cursor && {
            OR: [
              { submittedAt: { lt: cursor.date } },
              { submittedAt: cursor.date, enrollmentId: { lt: cursor.id } },
            ],
          }),
        },
        include: {
          enrollment: {
            select: {
              studentId: true,
              student: { select: { account: { select: { name: true } } } },
            },
          },
        },
        orderBy: [{ submittedAt: 'desc' }, { enrollmentId: 'desc' }],
        take: limit + 1,
      }),
    ])

    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows
    const last = page[page.length - 1]
    return {
      items: page.map(row => ({
        assignmentId: row.assignmentId,
        enrollmentId: row.enrollmentId,
        studentId: row.enrollment.studentId,
        studentName: row.enrollment.student.account.name,
        assetId: row.assetId,
        status: row.completedAt ? 'COMPLETED' : 'SUBMITTED',
        submittedAt: row.submittedAt.toISOString(),
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        reviewerId: row.reviewerId,
      })),
      nextCursor: hasMore && last ? encodeCursor(last.submittedAt, last.enrollmentId) : null,
      total,
    }
  }

  async completeSubmission(
    actor: Principal,
    rawAssignmentId: string,
    rawStudentId: string,
  ): Promise<SubmissionRecordDto> {
    const assignmentId = parseUuid(rawAssignmentId, 'assignment ID')
    const studentId = parseUuid(rawStudentId, 'student ID')
    await this.assertStaffAssignmentScope(actor, assignmentId)

    return this.db.$transaction(async tx => {
      const now = new Date()
      const existing = await tx.submission.findFirst({
        where: {
          assignmentId,
          enrollment: { studentId },
        },
        orderBy: { submittedAt: 'desc' },
        include: { enrollment: { select: { studentId: true } } },
      })
      if (!existing) {
        fail(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.')
      }

      if (existing.completedAt) {
        return {
          assignmentId: existing.assignmentId,
          enrollmentId: existing.enrollmentId,
          studentId: existing.enrollment.studentId,
          assetId: existing.assetId,
          status: 'COMPLETED',
          submittedAt: existing.submittedAt.toISOString(),
          completedAt: existing.completedAt.toISOString(),
          reviewerId: existing.reviewerId,
        }
      }

      const updated = await tx.submission.updateMany({
        where: {
          assignmentId: existing.assignmentId,
          enrollmentId: existing.enrollmentId,
          completedAt: null,
        },
        data: { completedAt: now, reviewerId: actor.accountId },
      })

      if (updated.count > 0) {
        await tx.auditEntry.create({
          data: {
            actorId: actor.accountId,
            actorRole: actor.role,
            action: 'SUBMISSION_COMPLETED',
            subjectRef: `submission:${existing.assignmentId}:${existing.enrollmentId}`,
            occurredAt: now,
          },
        })
      }

      const final = await tx.submission.findUnique({
        where: {
          assignmentId_enrollmentId: {
            assignmentId: existing.assignmentId,
            enrollmentId: existing.enrollmentId,
          },
        },
      })
      if (!final || !final.completedAt) {
        fail(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.')
      }
      return {
        assignmentId: final.assignmentId,
        enrollmentId: final.enrollmentId,
        studentId: existing.enrollment.studentId,
        assetId: final.assetId,
        status: 'COMPLETED',
        submittedAt: final.submittedAt.toISOString(),
        completedAt: final.completedAt.toISOString(),
        reviewerId: final.reviewerId,
      }
    })
  }
}
