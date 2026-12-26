import { HttpException, Injectable } from '@nestjs/common'
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { AuthConfig, OtpProvider } from './delivery'

export function fail(status: number, code: string, message: string): never {
  throw new HttpException({ error: { code, message } }, status)
}
export function unavailable(): never {
  fail(503, 'AUTH_UNAVAILABLE', 'Sign-in is temporarily unavailable.')
}
function limited(): never {
  fail(429, 'RATE_LIMITED', 'Please try again later.')
}
function denied(): never {
  fail(401, 'INVALID_SESSION', 'Please sign in again.')
}


@Injectable()
export class IdentityService {
  constructor(private db: PrismaService, private config: AuthConfig, private provider: OtpProvider) {}

  private mac(value: string) {
    return createHmac('sha256', this.config.key).update(this.config.mode + ':' + value).digest()
  }

  private limits = new Map<string, { until: number; count: number }>()
  private throttle(ip: string, operation: 'send' | 'verify') {
    if (this.config.mode === 'disabled') unavailable()
    const now = Date.now()
    const key = operation + ':' + ip
    let bucket = this.limits.get(key)
    if (!bucket || bucket.until <= now) {
      if (this.limits.size >= 10000) {
        for (const [id, item] of this.limits) if (item.until <= now) this.limits.delete(id)
        if (this.limits.size >= 10000) limited()
      }
      bucket = { until: now + 60000, count: 0 }
      this.limits.set(key, bucket)
    }
    if (++bucket.count > (operation === 'send' ? 20 : 60)) limited()
  }

  async challenge(phone: string, role: Role, ip: string) {
    this.throttle(ip, 'send')
    if (this.config.mode === 'local' && !/^\+120255501\d{2}$/.test(phone))
      fail(400, 'TEST_NUMBER_REQUIRED', 'Use a fictional number from +12025550100 to +12025550199.')
    const destinationLookup = this.mac('phone:' + phone).toString('hex')
    const code = randomInt(1000000).toString().padStart(6, '0')
    const id = randomUUID()
    const { expiresAt, recent } = await this.db.$transaction(async tx => {
      // Serialize sends for a destination across roles and API instances.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${destinationLookup}, 0))`
      const createdAt = new Date()
      const recent = await tx.challenge.findMany({
        where: { destinationLookup, createdAt: { gt: new Date(Date.now() - 3600000) } },
        orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, createdAt: true },
      })
      if (recent.length >= 6 || (recent[0] && Date.now() - recent[0].createdAt.getTime() < this.config.cooldown * 1000)) limited()
      await tx.challenge.updateMany({
        where: { destinationLookup, invalidatedAt: null, consumedAt: null, expiresAt: { gt: createdAt } },
        data: { invalidatedAt: createdAt },
      })
      const expiresAt = new Date(createdAt.getTime() + this.config.ttl * 1000)
      await tx.challenge.create({ data: {
        id, destinationLookup, createdAt, purpose: role, verifier: this.mac('code:' + id + ':' + code), expiresAt,
      } })
      return { expiresAt, recent }
    })
    for (const previous of recent) this.provider.discard(previous.id)
    try {
      await this.provider.send({ phone, code, id, expiresAt })
    } catch {
      await this.db.challenge.updateMany({ where: { id, consumedAt: null }, data: { invalidatedAt: new Date() } })
      unavailable()
    }
    return { challengeId: id, expiresAt }
  }

  async verify(id: string, code: string, ip: string) {
    this.throttle(ip, 'verify')
    const outcome = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Challenge" WHERE id = ${id}::uuid FOR UPDATE`
      const c = await tx.challenge.findUnique({ where: { id } })
      const now = new Date()
      if (!c || c.consumedAt || c.invalidatedAt || c.expiresAt <= now || c.attempts >= this.config.attempts)
        return { state: 'closed' } as const
      if (!timingSafeEqual(c.verifier, this.mac('code:' + id + ':' + code))) {
        const locked = c.attempts + 1 >= this.config.attempts
        await tx.challenge.update({ where: { id }, data: {
          attempts: { increment: 1 }, invalidatedAt: locked ? now : null,
        } })
        // Return instead of throwing so a failed attempt commits.
        return { state: locked ? 'closed' : 'retry' } as const
      }
      await tx.challenge.update({ where: { id }, data: { consumedAt: now } })
      const role = c.purpose as Role
      const phoneLookup = c.destinationLookup
      let account = await tx.account.findUnique({ where: { phoneLookup } })
      if (!account && role === Role.STUDENT) {
        account = await tx.account.create({ data: {
          phoneLookup, verifiedAt: now, grants: { create: { role: Role.STUDENT } },
        } })
      }
      if (!account || account.disabledAt || !account.verifiedAt) return { state: 'closed' } as const
      const grant = await tx.roleGrant.findFirst({
        where: { accountId: account.id, role, revokedAt: null, grantedAt: { lte: new Date() } },
      })
      if (!grant) return { state: 'closed' } as const
      const token = randomBytes(32).toString('base64url')
      const session = await tx.authSession.create({ data: {
        tokenDigest: this.mac('session:' + token).toString('hex'), accountId: account.id, grantId: grant.id, role,
        expiresAt: new Date(Date.now() + this.config.sessionMinutes * 60000),
      } })
      return { state: 'accepted', token, role, expiresAt: session.expiresAt } as const
    })
    if (outcome.state !== 'retry') this.provider.discard(id)
    if (outcome.state !== 'accepted') fail(401, 'VERIFICATION_FAILED', 'Unable to verify this sign-in.')
    return outcome
  }

  async authenticate(token: string) {
    if (this.config.mode === 'disabled' || !/^[\w-]{43}$/.test(token)) denied()
    const session = await this.db.authSession.findUnique({
      where: { tokenDigest: this.mac('session:' + token).toString('hex') },
      include: { grant: { include: { account: { select: {
        disabledAt: true, verifiedAt: true, student: { select: { id: true } },
      } } } } },
    })
    const now = new Date()
    if (!session || session.revokedAt || session.expiresAt <= now || session.grant.revokedAt ||
      session.grant.grantedAt > now || session.grant.account.disabledAt || !session.grant.account.verifiedAt) denied()
    const { accountId, role, expiresAt, id: sessionId, grantId } = session
    return { accountId, role, expiresAt, sessionId, grantId,
      ...(role === Role.STUDENT && { registrationStatus: session.grant.account.student ? 'REGISTERED' : 'PENDING' }) }
  }

  async logout(sessionId: string) {
    await this.db.authSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } })
  }
}
export type Principal = Awaited<ReturnType<IdentityService['authenticate']>>
