import {
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  Headers,
  HttpException,
  Param,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { parseIdempotencyKey } from '../batches/schedule.utils'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { AnnouncementsService } from './announcements.service'
import { AttendanceReadsService } from './attendance-reads.service'

@Catch()
class StaffOpsErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const payload = known
      ? error.getResponse()
      : { error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is temporarily unavailable.' } }
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  }
}

@Controller()
@UseFilters(StaffOpsErrors)
export class AnnouncementsController {
  constructor(
    private attendanceReads: AttendanceReadsService,
    private announcements: AnnouncementsService,
  ) {}

  @Get('staff/batches/:id/attendance')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER)
  getStaffBatchAttendance(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Query('date') date: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.attendanceReads.getStaffBatchAttendance(user, batchId, date)
  }

  @Get('students/:id/attendance')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.TEACHER, Role.STUDENT, Role.GUARDIAN)
  getStudentAttendance(
    @CurrentUser() user: Principal,
    @Param('id') studentId: string,
    @Query('batchId') batchId: unknown,
    @Query('from') from: unknown,
    @Query('until') until: unknown,
    @Query('limit') limit: unknown,
    @Query('cursor') cursor: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.attendanceReads.getStudentAttendance(user, studentId, { batchId, from, until, limit, cursor })
  }

  @Get('staff/announcements')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN)
  listAnnouncements(
    @Query('limit') limit: unknown,
    @Query('cursor') cursor: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    res.setHeader('Cache-Control', 'no-store')
    return this.announcements.listAnnouncements({ limit, cursor })
  }

  @Post('staff/announcements')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN)
  async createAnnouncement(
    @CurrentUser() user: Principal,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { announcement, replayed } = await this.announcements.createAnnouncement(user, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return announcement
  }
}
