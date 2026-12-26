import {
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  Headers,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { BatchesService } from './batches.service'
import { parseIdempotencyKey } from './schedule.utils'

@Catch()
export class BatchErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const payload = known
      ? error.getResponse()
      : { error: { code: 'SERVICE_UNAVAILABLE', message: 'Batches service is temporarily unavailable.' } }
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  }
}

@Controller()
@UseFilters(BatchErrors)
export class BatchesController {
  constructor(private batches: BatchesService) {}

  @Get('batches')
  listAvailable(
    @Query('classLevel') classLevel?: string,
    @Query('medium') medium?: string,
  ) {
    return this.batches.listAvailable(classLevel, medium)
  }

  @Get('batches/:id')
  getAvailable(@Param('id') id: string) {
    return this.batches.getAvailable(id)
  }

  @Post('staff/batches')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN)
  async createBatch(
    @CurrentUser() user: Principal,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const result = await this.batches.createBatch(user, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = result.replayed ? 200 : 201
    return result.batch
  }

  @Patch('staff/batches/:id')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN)
  async updateBatch(
    @CurrentUser() user: Principal,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    res.setHeader('Cache-Control', 'no-store')
    return this.batches.updateBatch(user, id, body, key)
  }
}
