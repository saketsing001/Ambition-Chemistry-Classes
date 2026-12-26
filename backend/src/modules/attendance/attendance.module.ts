import { Body, Catch, Controller, Headers, HttpException, Module, Param, Post, Res, UseFilters, UseGuards,
  type ArgumentsHost, type ExceptionFilter } from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AccessModule } from '../access/access.module'
import { FilesModule } from '../files/files.module'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { NotificationsModule } from '../notifications/notifications.module'
import { AttendanceClosureService } from './attendance-closure.service'
import { AttendanceCountsService } from './attendance-counts.service'
import { AttendancePolicy } from './attendance.policy'
import { AttendanceService } from './attendance.service'

@Catch()
class AttendanceErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    response.writeHead(known ? error.getStatus() : 503, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    })
    response.end(JSON.stringify(known ? error.getResponse() :
      { error: { code: 'ATTENDANCE_UNAVAILABLE', message: 'Check-in is temporarily unavailable.' } }))
  }
}

@Controller('sessions')
@UseFilters(AttendanceErrors)
@UseGuards(AuthGuard)
@Roles(Role.STUDENT)
class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post(':id/attendance')
  async checkIn(
    @CurrentUser() actor: Principal,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | string[] | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { created, recordedAt } = await this.attendance.checkIn(actor, id, body, key)
    response.statusCode = created ? 201 : 200
    response.setHeader('Cache-Control', 'no-store')
    return { result: 'PRESENT', recordedAt }
  }
}

@Module({
  imports: [IdentityModule, FilesModule, AccessModule, NotificationsModule],
  controllers: [AttendanceController],
  providers: [AttendanceCountsService, AttendanceService, AttendancePolicy, AttendanceClosureService],
  exports: [AttendanceClosureService, AttendanceCountsService],
})
export class AttendanceModule {}
