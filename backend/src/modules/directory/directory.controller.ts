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
import { DirectoryService } from './directory.service'

@Catch()
class DirectoryErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const payload = known
      ? error.getResponse()
      : { error: { code: 'SERVICE_UNAVAILABLE', message: 'Directory service is temporarily unavailable.' } }
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  }
}

@Controller()
@UseFilters(DirectoryErrors)
export class DirectoryController {
  constructor(private directory: DirectoryService) {}

  @Get('staff/students')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  listStudents(
    @CurrentUser() user: Principal,
    @Query('search') search: unknown,
    @Query('batchId') batchId: unknown,
    @Query('classLevel') classLevel: unknown,
    @Query('status') status: unknown,
    @Query('limit') limit: unknown,
    @Query('cursor') cursor: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.directory.listStudents(user, { search, batchId, classLevel, status, limit, cursor })
  }

  @Get('staff/students/:id')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  getStudentProfile(
    @CurrentUser() user: Principal,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.directory.getStudentProfile(user, id)
  }

  @Get('staff/batches/:id/roster')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  getBatchRoster(
    @CurrentUser() user: Principal,
    @Param('id') id: string,
    @Query('search') search: unknown,
    @Query('limit') limit: unknown,
    @Query('cursor') cursor: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.directory.getBatchRoster(user, id, { search, limit, cursor })
  }
}
