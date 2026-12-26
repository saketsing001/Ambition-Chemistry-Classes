import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { FilePurpose, Result, Role } from '../../generated/prisma/client'
import { activeEnrollmentWhere } from '../access/access.filters'
import { checkOrLockRequestKey, fingerprintPayload, saveRequestKey } from '../batches/request-keys'
import { parseIdempotencyKey, parseUuid } from '../batches/schedule.utils'
import { FilesService } from '../files/files.service'
import { fail, type Principal } from '../identity/identity.service'
import { AttendancePolicy, parseEvidence } from './attendance.policy'
import { lockSession } from './session-lock'

const operation = 'attendance.check-in'

@Injectable()
export class AttendanceService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: AttendancePolicy,
    private readonly files: FilesService,
  ) {}

  async checkIn(actor: Principal, rawId: string, body: unknown, header?: string | string[]) {
    if (actor.role !== Role.STUDENT) fail(403, 'FORBIDDEN', 'Student sign-in required.')
    const sessionId = parseUuid(rawId, 'session ID')
    const input = parseEvidence(body)
    const key = parseIdempotencyKey(header)
    // Only stable evidence references identify a retry. GPS fixes are transient.
    const fingerprint = fingerprintPayload([sessionId, input.assetId, input.captureId])

    return this.db.$transaction(async tx => {
      const session = await lockSession(tx, sessionId)
      // A request may have waited behind check-in or closure. Recheck the signed-in
      // student and their grant using the same transaction before reading a receipt.
      const now = new Date()
      const signedIn = await tx.authSession.findFirst({
        where: {
          id: actor.sessionId, accountId: actor.accountId, grantId: actor.grantId, role: Role.STUDENT,
          revokedAt: null, expiresAt: { gt: now },
          grant: { revokedAt: null, grantedAt: { lte: now }, account: { disabledAt: null, verifiedAt: { not: null } } },
        },
        select: { id: true },
      })
      if (!signedIn) fail(401, 'INVALID_SESSION', 'Please sign in again.')
      const enrollment = await tx.enrollment.findFirst({
        where: {
          batchId: session.batchId, student: { accountId: actor.accountId },
          ...activeEnrollmentWhere(session.startsAt),
        },
        select: { id: true, startsAt: true, endsAt: true },
      })
      if (!enrollment?.startsAt || enrollment.startsAt > now || (enrollment.endsAt && enrollment.endsAt <= now)) {
        fail(403, 'NOT_ENROLLED', 'Active enrollment required.')
      }
      if (session.cancelledAt) fail(409, 'SESSION_CANCELLED', 'This session was cancelled.')
      const enrollmentId = enrollment.id
      const resourceRef = sessionId + ':' + enrollmentId
      const replay = key && await checkOrLockRequestKey(tx, actor, operation, key, fingerprint, now)
      const existing = await tx.attendance.findUnique({
        where: { sessionId_enrollmentId: { sessionId, enrollmentId } },
        select: { result: true, evidenceId: true, recordedAt: true, evidence: { select: { captureId: true } } },
      })
      if (existing?.result === Result.PRESENT) {
        if (existing.evidenceId !== input.assetId || existing.evidence?.captureId !== input.captureId) {
          fail(409, 'ATTENDANCE_CONFLICT', 'Attendance already has different evidence.')
        }
        if (key && !replay) await saveRequestKey(tx, actor, operation, key, fingerprint, resourceRef, now)
        return { created: false, recordedAt: existing.recordedAt }
      }
      if (existing || session.closedAt || replay) fail(409, 'SESSION_CLOSED', 'Check-in has ended.')
      const { policy, opensAt, cutoff } = this.policy.resolve(session)
      if (now < opensAt || now >= cutoff) fail(409, 'OUTSIDE_WINDOW', 'Check-in is not open.')
      this.policy.verifyLocation(input, policy)

      await tx.$queryRaw`SELECT id FROM "Asset" WHERE id = ${input.assetId}::uuid FOR UPDATE`
      const asset = await this.files.assertAssetUsable(tx, {
        assetId: input.assetId, ownerId: actor.accountId, expectedPurpose: FilePurpose.ATTENDANCE,
      })
      const recordedAt = new Date()
      if (enrollment.endsAt && enrollment.endsAt <= recordedAt) {
        fail(403, 'NOT_ENROLLED', 'Active enrollment required.')
      }
      if (recordedAt >= cutoff) fail(409, 'OUTSIDE_WINDOW', 'Check-in has ended.')
      if (!asset.captureIssuedAt || asset.captureId !== input.captureId || asset.captureIssuedAt < opensAt ||
        asset.captureIssuedAt > recordedAt || recordedAt.getTime() - asset.captureIssuedAt.getTime() > 120000) {
        fail(400, 'INVALID_CAPTURE', 'Upload a fresh attendance photo.')
      }
      const used = await tx.attendance.findUnique({ where: { evidenceId: asset.id }, select: { sessionId: true } })
      if (used) fail(409, 'CAPTURE_USED', 'Use a new capture for this session.')
      await tx.attendance.create({
        data: { sessionId, enrollmentId, batchId: session.batchId, result: Result.PRESENT, evidenceId: asset.id, recordedAt },
      })
      if (key) await saveRequestKey(tx, actor, operation, key, fingerprint, resourceRef, recordedAt)
      return { created: true, recordedAt }
    })
  }
}
