import {
  Body, Controller, Get, Header, Headers, Module, Post, Query, Res, UseFilters, UseGuards,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { StudentErrors } from '../../common/student-errors'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import { fail, type Principal } from '../identity/identity.service'
import { SelectionsService } from './selections.service'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function invalid(): never {
  fail(400, 'INVALID_INPUT', 'Check the selection fields and request key.')
}

function parseChoice(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(body, 'batchId') ||
      Object.keys(body).some(field => field !== 'batchId' && field !== 'planId')) invalid()
  const { batchId, planId } = body as Record<string, unknown>
  if (typeof batchId !== 'string' || !uuid.test(batchId)) invalid()
  if (planId != null && (typeof planId !== 'string' || !uuid.test(planId))) invalid()
  return { batchId: batchId.toLowerCase(), planId: planId?.toLowerCase() ?? null }
}

@Controller('me/selections')
@UseFilters(StudentErrors)
@UseGuards(AuthGuard)
@Roles(Role.STUDENT)
class SelectionsController {
  constructor(private readonly selections: SelectionsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: Principal, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length) invalid()
    return this.selections.list(user)
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  async save(
    @CurrentUser() user: Principal,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    if (Object.keys(query).length || typeof key !== 'string' || !key.trim() || key.length > 128) invalid()
    const result = await this.selections.save(user, parseChoice(body), key)
    response.statusCode = result.created ? 201 : 200
    return result.selection
  }
}

@Module({
  imports: [IdentityModule],
  controllers: [SelectionsController],
  providers: [SelectionsService],
})
export class SelectionsModule {}
