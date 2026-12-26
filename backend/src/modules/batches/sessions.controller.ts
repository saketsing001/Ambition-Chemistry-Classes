import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { BatchErrors } from './batches.controller'
import { parseIdempotencyKey } from './schedule.utils'
import { SessionsService } from './sessions.service'

@Controller()
@UseFilters(BatchErrors)
export class SessionsController {
  constructor(private sessions: SessionsService) {}

  @Post('staff/batches/:id/sessions/bulk')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async bulkGenerate(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { result, replayed } = await this.sessions.bulkGenerateSessions(user, batchId, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return result
  }

  @Post('staff/batches/:id/sessions/cancel')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async cancelSelected(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = 200
    return this.sessions.cancelSelected(user, batchId, body, parseIdempotencyKey(rawKey))
  }

  @Get('staff/batches/:id/sessions')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async listStaff(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Query('from') from: unknown,
    @Query('until') until: unknown,
    @Query('includeCancelled') includeCancelled: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.sessions.listStaffSessions(user, batchId, { from, until, includeCancelled })
  }

  @Post('staff/batches/:id/sessions')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async createSession(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { session, replayed } = await this.sessions.createSession(user, batchId, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return session
  }

  @Patch('staff/sessions/:id')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async updateSession(
    @CurrentUser() user: Principal,
    @Param('id') sessionId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    res.setHeader('Cache-Control', 'no-store')
    return this.sessions.updateSession(user, sessionId, body, key)
  }

  @Post('staff/sessions/:id/cancel')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  async cancelSession(
    @CurrentUser() user: Principal,
    @Param('id') sessionId: string,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = 200
    return this.sessions.cancelSession(user, sessionId, key)
  }

  @Get('me/sessions')
  @UseGuards(AuthGuard)
  @Roles(Role.STUDENT)
  async listMySessions(
    @CurrentUser() user: Principal,
    @Query('from') from: unknown,
    @Query('until') until: unknown,
    @Query('batchId') batchId: unknown,
    @Query('includeCancelled') includeCancelled: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.sessions.listMySessions(user, { from, until, batchId, includeCancelled })
  }
}
