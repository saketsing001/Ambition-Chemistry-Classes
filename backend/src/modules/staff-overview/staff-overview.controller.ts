import {
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  HttpException,
  Param,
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
import { StaffOverviewService } from './staff-overview.service'

@Catch()
class StaffOverviewErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const payload = known
      ? error.getResponse()
      : { error: { code: 'SERVICE_UNAVAILABLE', message: 'Staff overview service is temporarily unavailable.' } }
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  }
}

@Controller('staff')
@UseFilters(StaffOverviewErrors)
@UseGuards(AuthGuard)
export class StaffOverviewController {
  constructor(private readonly overview: StaffOverviewService) {}

  @Get('batches')
  @Roles(Role.ADMIN, Role.TEACHER)
  listStaffBatches(
    @CurrentUser() user: Principal,
    @Query('includeArchived') includeArchived: unknown,
    @Query('classLevel') classLevel: unknown,
    @Query('medium') medium: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.overview.listStaffBatches(user, { includeArchived, classLevel, medium })
  }

  @Get('batches/:id')
  @Roles(Role.ADMIN, Role.TEACHER)
  getStaffBatch(
    @CurrentUser() user: Principal,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.overview.getStaffBatch(user, id)
  }

  @Get('overview')
  @Roles(Role.ADMIN, Role.TEACHER)
  getOverview(
    @CurrentUser() user: Principal,
    @Query('date') date: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.overview.getOverview(user, { date })
  }
}
