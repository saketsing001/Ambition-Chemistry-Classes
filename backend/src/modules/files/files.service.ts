import { Injectable } from '@nestjs/common'
import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Readable } from 'node:stream'
import { PrismaService } from '../../database/prisma.service'
import { FilePurpose, Role } from '../../generated/prisma/client'
import type { Principal } from '../identity/identity.service'
import { FilesConfig, FileStorage } from './storage'
import {
  buildStorageKey,
  extensionForMediaType,
  failFile,
  parseAssetId,
  parseDeclaredLength,
  parseIdempotencyKey,
  parseMediaType,
  parsePurpose,
  SNIFF_HEADER_BYTES,
  sniffMediaType,
  type AllowedMediaType,
} from './validation'

export interface AssetReference {
  id: string
  purpose: FilePurpose
  mediaType: string
  bytes: number
  validatedAt: Date
  captureId?: string
  captureIssuedAt?: Date
}

export interface AssetDownload {
  stream: Readable
  id: string
  mediaType: string
  bytes: number
  extension: 'pdf' | 'jpg' | 'png' | 'webp'
}

type AssetRow = {
  id: string
  ownerId: string
  purpose: FilePurpose
  storageKey: string
  mediaType: string
  bytes: bigint
  validatedAt: Date | null
  purgeAfter: Date | null
  purgedAt: Date | null
  captureId: string | null
  captureIssuedAt: Date | null
}

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0]

const UPLOAD_OPERATION = 'asset.upload'

function toReference(asset: AssetRow): AssetReference {
  const base: AssetReference = {
    id: asset.id,
    purpose: asset.purpose,
    mediaType: asset.mediaType,
    bytes: Number(asset.bytes),
    validatedAt: asset.validatedAt!,
  }
  if (asset.purpose === FilePurpose.ATTENDANCE && asset.captureId && asset.captureIssuedAt) {
    base.captureId = asset.captureId
    base.captureIssuedAt = asset.captureIssuedAt
  }
  return base
}

function isUsable(asset: AssetRow | null, now: Date): asset is AssetRow & { validatedAt: Date } {
  if (!asset || !asset.validatedAt || asset.purgedAt) return false
  if (asset.purgeAfter && asset.purgeAfter <= now) return false
  return true
}

@Injectable()
export class FilesService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: FilesConfig,
    private readonly storage: FileStorage,
  ) {}

  private async hasActiveEnrollment(accountId: string, now: Date): Promise<boolean> {
    const student = await this.db.student.findUnique({ where: { accountId }, select: { id: true } })
    if (!student) return false
    const enrollment = await this.db.enrollment.findFirst({
      where: {
        studentId: student.id,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      select: { id: true },
    })
    return Boolean(enrollment)
  }

  private async activeBatchIdsForTeacher(accountId: string, now: Date): Promise<string[]> {
    const rows = await this.db.teachingAssignment.findMany({
      where: { teacherId: accountId, revokedAt: null, grantedAt: { lte: now } },
      select: { batchId: true },
    })
    return rows.map(row => row.batchId)
  }

  private async activeBatchIdsForStudent(accountId: string, now: Date): Promise<string[]> {
    const student = await this.db.student.findUnique({ where: { accountId }, select: { id: true } })
    if (!student) return []
    const rows = await this.db.enrollment.findMany({
      where: {
        studentId: student.id,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      select: { batchId: true },
    })
    return rows.map(row => row.batchId)
  }

  private async authorizeUpload(actor: Principal, purpose: FilePurpose, now: Date): Promise<void> {
    if (purpose === FilePurpose.ATTENDANCE || purpose === FilePurpose.SUBMISSION) {
      if (actor.role !== Role.STUDENT) {
        failFile(403, 'FORBIDDEN', 'Only enrolled students can upload this file purpose.')
      }
      if (!(await this.hasActiveEnrollment(actor.accountId, now))) {
        failFile(403, 'FORBIDDEN', 'An active batch enrollment is required.')
      }
      return
    }
    if (purpose === FilePurpose.MATERIAL || purpose === FilePurpose.ASSIGNMENT) {
      if (actor.role === Role.ADMIN) return
      if (actor.role === Role.TEACHER) {
        const assigned = await this.activeBatchIdsForTeacher(actor.accountId, now)
        if (assigned.length === 0) {
          failFile(403, 'FORBIDDEN', 'An active teaching assignment is required.')
        }
        return
      }
      failFile(403, 'FORBIDDEN', 'Only authorized staff can upload this file purpose.')
    }
    failFile(403, 'FORBIDDEN', 'Access denied.')
  }

  async upload(actor: Principal, req: IncomingMessage, rawPurpose: unknown): Promise<{ created: boolean; asset: AssetReference }> {
    if (this.config.mode === 'disabled') {
      failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
    }
    const now = new Date()
    const purpose = parsePurpose(rawPurpose)
    const mediaType = parseMediaType(req.headers['content-type'], purpose)
    const idempotencyKey = parseIdempotencyKey(req.headers['idempotency-key'])
    const maxBytes = this.config.maxBytesFor(purpose)
    const declaredLength = parseDeclaredLength(req.headers['content-length'])

    if (declaredLength !== undefined && declaredLength > maxBytes) {
      failFile(413, 'FILE_TOO_LARGE', 'File exceeds the permitted size limit.')
    }

    await this.authorizeUpload(actor, purpose, now)

    const assetId = randomUUID()
    const storageKey = buildStorageKey(purpose, assetId, mediaType, now)
    const writeSession = await this.storage.createWriteSession(storageKey)
    let committedToStorage = false
    let receivedBytes = 0
    const hash = createHash('sha256')
    const headChunks: Buffer[] = []
    let headBytes = 0
    let sniffChecked = false

    const verifyMagicBytes = (allowShort: boolean) => {
      if (sniffChecked) return
      if (!allowShort && headBytes < SNIFF_HEADER_BYTES) return
      sniffChecked = true
      const header = Buffer.concat(headChunks, headBytes).subarray(0, SNIFF_HEADER_BYTES)
      const detected = sniffMediaType(header)
      if (!detected || detected !== mediaType) {
        failFile(400, 'INVALID_FILE_TYPE', 'File content does not match the declared media type.')
      }
    }

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false
        let chain = Promise.resolve()

        const abortOnce = (err: unknown) => {
          if (settled) return
          settled = true
          req.off('data', onData)
          req.off('end', onEnd)
          req.off('error', onError)
          req.off('aborted', onAborted)
          req.off('close', onClose)
          req.resume()
          reject(err)
        }

        const onData = (rawChunk: Buffer | string) => {
          if (settled) return
          const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk)
          receivedBytes += chunk.length
          if (receivedBytes > maxBytes) {
            req.pause()
            abortOnce(new Error('__FILE_TOO_LARGE__'))
            return
          }
          if (headBytes < SNIFF_HEADER_BYTES) {
            const take = chunk.subarray(0, SNIFF_HEADER_BYTES - headBytes)
            headChunks.push(take)
            headBytes += take.length
          }
          if (!sniffChecked && headBytes >= SNIFF_HEADER_BYTES) {
            try {
              verifyMagicBytes(false)
            } catch (err) {
              req.pause()
              abortOnce(err)
              return
            }
          }
          hash.update(chunk)
          req.pause()
          chain = chain
            .then(() => writeSession.write(chunk))
            .then(() => { if (!settled) req.resume() })
            .catch(err => abortOnce(err))
        }

        const onEnd = () => {
          if (settled) return
          chain
            .then(() => {
              if (settled) return
              if (receivedBytes === 0) {
                abortOnce(new Error('__EMPTY_FILE__'))
                return
              }
              if (declaredLength !== undefined && receivedBytes !== declaredLength) {
                abortOnce(new Error('__UPLOAD_INCOMPLETE__'))
                return
              }
              verifyMagicBytes(true)
              settled = true
              req.off('data', onData)
              req.off('end', onEnd)
              req.off('error', onError)
              req.off('aborted', onAborted)
              req.off('close', onClose)
              resolve()
            })
            .catch(err => abortOnce(err))
        }

        const onAborted = () => abortOnce(new Error('__UPLOAD_INCOMPLETE__'))
        const onError = () => abortOnce(new Error('__UPLOAD_INCOMPLETE__'))
        const onClose = () => {
          if (!settled && !req.complete) abortOnce(new Error('__UPLOAD_INCOMPLETE__'))
        }

        req.on('data', onData)
        req.once('end', onEnd)
        req.once('error', onError)
        req.once('aborted', onAborted)
        req.once('close', onClose)
      })

      await writeSession.commit()
      committedToStorage = true
    } catch (err) {
      await writeSession.abort()
      if (err instanceof Error) {
        if (err.message === '__FILE_TOO_LARGE__') {
          failFile(413, 'FILE_TOO_LARGE', 'File exceeds the permitted size limit.')
        }
        if (err.message === '__EMPTY_FILE__') {
          failFile(400, 'INVALID_FILE_SIZE', 'File must not be empty.')
        }
        if (err.message === '__UPLOAD_INCOMPLETE__') {
          failFile(400, 'UPLOAD_INCOMPLETE', 'Upload was interrupted before completion.')
        }
      }
      throw err
    }

    const fingerprint = createHash('sha256')
      .update(`${purpose}:${mediaType}:${receivedBytes}:${hash.digest('hex')}`)
      .digest('hex')

    try {
      const outcome = await this.db.$transaction(async tx => {
        if (idempotencyKey) {
          const lockKey = `${UPLOAD_OPERATION}:${actor.accountId}:${actor.role}:${idempotencyKey}`
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`
          const existingKey = await tx.requestKey.findUnique({
            where: {
              accountId_role_operation_key: {
                accountId: actor.accountId,
                role: actor.role,
                operation: UPLOAD_OPERATION,
                key: idempotencyKey,
              },
            },
          })
          if (existingKey && existingKey.expiresAt > now) {
            if (existingKey.grantId !== actor.grantId || existingKey.fingerprint !== fingerprint) {
              return { state: 'conflict' as const }
            }
            const existingAsset = await tx.asset.findUnique({ where: { id: existingKey.resourceRef } })
            if (!isUsable(existingAsset, now) || existingAsset.ownerId !== actor.accountId) {
              return { state: 'conflict' as const }
            }
            return { state: 'replay' as const, asset: existingAsset }
          }
          if (existingKey) {
            await tx.requestKey.delete({
              where: {
                accountId_role_operation_key: {
                  accountId: actor.accountId,
                  role: actor.role,
                  operation: UPLOAD_OPERATION,
                  key: idempotencyKey,
                },
              },
            })
          }
        }

        const isAttendance = purpose === FilePurpose.ATTENDANCE
        const created = await tx.asset.create({
          data: {
            id: assetId,
            ownerId: actor.accountId,
            purpose,
            storageKey,
            mediaType,
            bytes: BigInt(receivedBytes),
            validatedAt: now,
            purgeAfter: this.config.purgeAfterFor(purpose, now),
            captureId: isAttendance ? randomUUID() : null,
            captureIssuedAt: isAttendance ? now : null,
          },
        })

        if (idempotencyKey) {
          await tx.requestKey.create({
            data: {
              grantId: actor.grantId,
              accountId: actor.accountId,
              role: actor.role,
              operation: UPLOAD_OPERATION,
              key: idempotencyKey,
              fingerprint,
              resourceRef: created.id,
              expiresAt: new Date(now.getTime() + this.config.idempotencyTtlHours * 3_600_000),
            },
          })
        }

        return { state: 'created' as const, asset: created }
      })

      if (outcome.state === 'conflict') {
        if (committedToStorage) await this.storage.delete(storageKey).catch(() => {})
        failFile(409, 'IDEMPOTENCY_CONFLICT', 'This Idempotency-Key was already used for a different upload.')
      }
      if (outcome.state === 'replay') {
        if (committedToStorage) await this.storage.delete(storageKey).catch(() => {})
        return { created: false, asset: toReference(outcome.asset) }
      }
      return { created: true, asset: toReference(outcome.asset) }
    } catch (err) {
      if (committedToStorage) await this.storage.delete(storageKey).catch(() => {})
      throw err
    }
  }

  private async canDownload(actor: Principal, asset: AssetRow, now: Date): Promise<boolean> {
    if (actor.role === Role.ADMIN) return true
    if (actor.role === Role.GUARDIAN) return false

    if (asset.purpose === FilePurpose.ATTENDANCE) {
      if (actor.role === Role.STUDENT) {
        return asset.ownerId === actor.accountId
      }
      if (actor.role === Role.TEACHER) {
        const batchIds = await this.activeBatchIdsForTeacher(actor.accountId, now)
        if (batchIds.length === 0) return false
        const attendance = await this.db.attendance.findFirst({
          where: { evidenceId: asset.id, batchId: { in: batchIds } },
          select: { sessionId: true },
        })
        return Boolean(attendance)
      }
      return false
    }

    if (asset.purpose === FilePurpose.SUBMISSION) {
      if (actor.role === Role.STUDENT) {
        return asset.ownerId === actor.accountId
      }
      if (actor.role === Role.TEACHER) {
        const batchIds = await this.activeBatchIdsForTeacher(actor.accountId, now)
        if (batchIds.length === 0) return false
        const submission = await this.db.submission.findFirst({
          where: { assetId: asset.id, batchId: { in: batchIds } },
          select: { assignmentId: true },
        })
        return Boolean(submission)
      }
      return false
    }

    if (asset.purpose === FilePurpose.MATERIAL) {
      if (actor.role === Role.STUDENT) {
        const batchIds = await this.activeBatchIdsForStudent(actor.accountId, now)
        if (batchIds.length === 0) return false
        const material = await this.db.material.findFirst({
          where: { assetId: asset.id, batchId: { in: batchIds }, publishedAt: { not: null, lte: now } },
          select: { id: true },
        })
        return Boolean(material)
      }
      if (actor.role === Role.TEACHER) {
        const batchIds = await this.activeBatchIdsForTeacher(actor.accountId, now)
        if (batchIds.length === 0) return false
        const attached = await this.db.material.findFirst({
          where: { assetId: asset.id },
          select: { id: true },
        })
        if (!attached) return asset.ownerId === actor.accountId
        const scoped = await this.db.material.findFirst({
          where: { assetId: asset.id, batchId: { in: batchIds } },
          select: { id: true },
        })
        return Boolean(scoped)
      }
      return false
    }

    if (asset.purpose === FilePurpose.ASSIGNMENT) {
      if (actor.role === Role.STUDENT) {
        const batchIds = await this.activeBatchIdsForStudent(actor.accountId, now)
        if (batchIds.length === 0) return false
        const assignment = await this.db.assignment.findFirst({
          where: {
            assetId: asset.id,
            batchId: { in: batchIds },
            publishedAt: { not: null, lte: now },
            cancelledAt: null,
          },
          select: { id: true },
        })
        return Boolean(assignment)
      }
      if (actor.role === Role.TEACHER) {
        const batchIds = await this.activeBatchIdsForTeacher(actor.accountId, now)
        if (batchIds.length === 0) return false
        const attached = await this.db.assignment.findFirst({
          where: { assetId: asset.id },
          select: { id: true },
        })
        if (!attached) return asset.ownerId === actor.accountId
        const scoped = await this.db.assignment.findFirst({
          where: { assetId: asset.id, batchId: { in: batchIds } },
          select: { id: true },
        })
        return Boolean(scoped)
      }
      return false
    }

    return false
  }

  async download(actor: Principal, rawAssetId: unknown): Promise<AssetDownload> {
    if (this.config.mode === 'disabled') {
      failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
    }
    const id = parseAssetId(rawAssetId)
    const now = new Date()
    const asset = await this.db.asset.findUnique({ where: { id } })
    if (!isUsable(asset, now)) {
      failFile(404, 'ASSET_NOT_FOUND', 'File not found.')
    }
    if (!(await this.canDownload(actor, asset, now))) {
      failFile(404, 'ASSET_NOT_FOUND', 'File not found.')
    }
    const stream = await this.storage.openRead(asset.storageKey)
    return {
      stream,
      id: asset.id,
      mediaType: asset.mediaType,
      bytes: Number(asset.bytes),
      extension: extensionForMediaType(asset.mediaType as AllowedMediaType),
    }
  }

  // Reusable purpose-binding guard for #13 (attendance) and #14 (coursework) transactions.
  async assertAssetUsable(
    tx: TransactionClient,
    params: { assetId: string; ownerId: string; expectedPurpose: FilePurpose; now?: Date },
  ): Promise<AssetReference> {
    const now = params.now ?? new Date()
    const id = parseAssetId(params.assetId)
    const asset = await tx.asset.findUnique({ where: { id } })
    if (!isUsable(asset, now) || asset.ownerId !== params.ownerId) {
      failFile(404, 'ASSET_NOT_FOUND', 'File not found.')
    }
    if (asset.purpose !== params.expectedPurpose) {
      failFile(400, 'WRONG_FILE_PURPOSE', 'This file cannot be used for the requested action.')
    }
    return toReference(asset)
  }
}
