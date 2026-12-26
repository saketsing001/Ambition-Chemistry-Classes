import { Injectable } from '@nestjs/common'
import { createCipheriv, createHmac, randomBytes } from 'node:crypto'
import { PrismaService } from '../../database/prisma.service'
import { Level, Role } from '../../generated/prisma/client'
import { fail, type Principal } from '../identity/identity.service'
import type { RegisterStudentDto } from './dto/register-student.dto'

const levels = { '11th': Level.CLASS_11, '12th': Level.CLASS_12, Dropper: Level.DROPPER }
const classLabels: Record<Level, RegisterStudentDto['classLevel']> = {
  CLASS_11: '11th', CLASS_12: '12th', DROPPER: 'Dropper',
}
const operation = 'POST /v1/students'
const retryWindowMs = 24 * 60 * 60 * 1000

function conflict(): never {
  fail(409, 'REGISTRATION_CONFLICT', 'Registration conflicts with an existing request or profile.')
}

// Stored bytes: version, 12-byte nonce, 16-byte tag, ciphertext. Bind to the owning account.
function protectContact(key: Buffer, accountId: string, mobile: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from('guardian:v1:' + accountId))
  const ciphertext = Buffer.concat([cipher.update(mobile, 'utf8'), cipher.final()])
  return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), ciphertext])
}

@Injectable()
export class StudentsService {
  constructor(private readonly db: PrismaService) {}

  async getOwnProfile(user: Principal) {
    if (user.role !== Role.STUDENT) fail(403, 'FORBIDDEN', 'Access denied.')
    const student = await this.db.student.findUnique({
      where: { accountId: user.accountId },
      select: { id: true, fatherName: true, level: true, account: { select: { name: true } } },
    })
    if (!student) fail(404, 'PROFILE_NOT_FOUND', 'Registration is pending.')
    if (!student.account.name) fail(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable.')
    return {
      id: student.id,
      name: student.account.name,
      fatherName: student.fatherName,
      classLevel: classLabels[student.level],
      registrationStatus: 'REGISTERED',
    }
  }

  async register(user: Principal, input: RegisterStudentDto, key: string) {
    const { accountId, role, grantId, sessionId } = user
    if (role !== Role.STUDENT) fail(403, 'FORBIDDEN', 'Access denied.')
    const secret = process.env.STUDENT_CONTACT_KEY
    const authSecret = process.env.AUTH_SECRET
    if (!authSecret || !secret || !/^[a-f0-9]{64}$/i.test(secret) || secret.toLowerCase() === authSecret.toLowerCase())
      fail(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable.')
    const { name, fatherName, classLevel, guardianMobile } = input
    const fingerprint = createHmac('sha256', authSecret)
      .update(JSON.stringify([operation, accountId, name, fatherName, classLevel, guardianMobile]))
      .digest('hex')

    return this.db.$transaction(async tx => {
      // Serialize competing registrations for this account, including requests with different keys.
      const authorized = await tx.$queryRaw<{ id: string }[]>`
        SELECT a.id FROM "Account" a
        JOIN "RoleGrant" g ON g."accountId" = a.id
        JOIN "AuthSession" s ON s."grantId" = g.id
        WHERE a.id = ${accountId}::uuid AND a."verifiedAt" IS NOT NULL AND a."disabledAt" IS NULL
          AND g.id = ${grantId}::uuid AND g.role = 'STUDENT' AND g."revokedAt" IS NULL
          AND s.id = ${sessionId}::uuid AND s."revokedAt" IS NULL AND s."expiresAt" > now()
        FOR UPDATE OF a FOR SHARE OF g, s`
      if (!authorized.length) fail(401, 'INVALID_SESSION', 'Please sign in again.')

      const scope = { accountId, role, operation, key }
      const previous = await tx.requestKey.findUnique({
        where: { accountId_role_operation_key: scope },
      })
      const student = await tx.student.findUnique({ where: { accountId }, select: { id: true } })
      const profile = (id: string) => ({ id, name, fatherName, classLevel, registrationStatus: 'REGISTERED' })
      if (previous) {
        if (previous.grantId !== grantId || previous.expiresAt <= new Date() ||
            previous.fingerprint !== fingerprint || !student || previous.resourceRef !== student.id) conflict()
        return { created: false, profile: profile(student.id) }
      }
      if (student) conflict()

      await tx.account.update({ where: { id: accountId }, data: { name }, select: { id: true } })
      const created = await tx.student.create({
        data: {
          accountId, fatherName, level: levels[classLevel],
          proposedGuardianContact: protectContact(Buffer.from(secret, 'hex'), accountId, guardianMobile),
        },
        select: { id: true },
      })
      await tx.requestKey.create({
        data: { ...scope, grantId, fingerprint, resourceRef: created.id, expiresAt: new Date(Date.now() + retryWindowMs) },
      })
      return { created: true, profile: profile(created.id) }
    })
  }
}
