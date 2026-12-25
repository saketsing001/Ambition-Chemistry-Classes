import { Body, CanActivate, Catch, Controller, createParamDecorator, ExceptionFilter,
  ExecutionContext, Get, Headers, HttpCode, HttpException, Injectable, Ip, Module, Post,
  Res, SetMetadata, UseFilters, UseGuards, type ArgumentsHost } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { PrismaService } from '../../database/prisma.service'
import { Role } from '../../generated/prisma/client'
import { AuthConfig, OtpProvider } from './delivery'
import { fail, IdentityService, type Principal } from './identity.service'

type Request = IncomingMessage & { principal: Principal }
const cookie = '__Host-ambition'
const attributes = '; HttpOnly; Secure; SameSite=Strict; Path=/'
const rolesKey = 'identity.roles'
export const Roles = (...roles: Role[]) => SetMetadata(rolesKey, roles)
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  ctx.switchToHttp().getRequest<Request>().principal)

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private identity: IdentityService, private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>()
    const bearer = req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1]
    const web = req.headers.cookie?.split(/;\s*/).find(v => v.startsWith(cookie + '='))?.slice(cookie.length + 1)
    const user = await this.identity.authenticate(bearer || web || '')
    const staff = user.role === Role.ADMIN || user.role === Role.TEACHER
    if (staff !== !bearer || (web && bearer)) fail(401, 'INVALID_SESSION', 'Please sign in again.')
    if (staff && req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'FORBIDDEN', 'Access denied.')
    const allowed = this.reflector.getAllAndOverride<Role[]>(rolesKey, [ctx.getHandler(), ctx.getClass()])
    if (allowed && !allowed.includes(user.role)) fail(403, 'FORBIDDEN', 'Access denied.')
    req.principal = user
    return true
  }
}

@Catch()
class AuthErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    res.writeHead(known ? error.getStatus() : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(known ? error.getResponse() :
      { error: { code: 'AUTH_UNAVAILABLE', message: 'Sign-in is temporarily unavailable.' } }))
  }
}

function input(body: unknown, fields: string[]): asserts body is Record<string, string> {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== fields.length ||
    fields.some(key => typeof (body as Record<string, unknown>)[key] !== 'string'))
    fail(400, 'INVALID_INPUT', 'Check the request fields.')
}

@Controller()
@UseFilters(AuthErrors)
class IdentityController {
  constructor(private identity: IdentityService) {}

  @Post('auth/challenges')
  @HttpCode(200)
  challenge(@Body() body: unknown, @Ip() ip: string) {
    input(body, ['phone', 'role'])
    if (!/^\+[1-9]\d{7,14}$/.test(body.phone) || !Object.values(Role).includes(body.role as Role))
      fail(400, 'INVALID_INPUT', 'Check phone and role.')
    return this.identity.challenge(body.phone, body.role as Role, ip)
  }

  @Post('auth/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Ip() ip: string, @Res({ passthrough: true }) res: ServerResponse,
    @Headers('sec-fetch-site') site?: string) {
    input(body, ['challengeId', 'code'])
    if (site === 'cross-site') fail(403, 'FORBIDDEN', 'Access denied.')
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.challengeId) ||
      !/^\d{6}$/.test(body.code)) fail(400, 'INVALID_INPUT', 'Check challenge ID and code.')
    const { token, role, expiresAt } = await this.identity.verify(body.challengeId, body.code, ip)
    res.setHeader('Cache-Control', 'no-store')
    if (role === Role.ADMIN || role === Role.TEACHER) {
      res.setHeader('Set-Cookie', cookie + '=' + token + attributes)
      return { role, expiresAt }
    }
    return { token, role, expiresAt }
  }

  @Get('me/session')
  @UseGuards(AuthGuard)
  session(@CurrentUser() user: Principal, @Res({ passthrough: true }) res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store')
    const { accountId, role, expiresAt, registrationStatus } = user
    return { accountId, role, expiresAt, registrationStatus }
  }

  @Post('auth/logout')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async logout(@CurrentUser() user: Principal, @Res({ passthrough: true }) res: ServerResponse) {
    await this.identity.logout(user.sessionId)
    if (user.role === Role.ADMIN || user.role === Role.TEACHER)
      res.setHeader('Set-Cookie', cookie + '=; Max-Age=0' + attributes)
  }
}

@Module({
  controllers: [IdentityController],
  providers: [PrismaService, AuthConfig, IdentityService, AuthGuard,
    { provide: OtpProvider, inject: [AuthConfig], useFactory: (config: AuthConfig) => config.provider() }],
  exports: [AuthGuard, IdentityService, PrismaService],
})
export class IdentityModule {}
