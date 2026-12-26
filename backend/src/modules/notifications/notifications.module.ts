import {
  Catch,
  Controller,
  Get,
  Header,
  HttpException,
  Module,
  Param,
  Put,
  Query,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { AbsenceEvents } from './absence-events'
import { AudienceResolverService } from './audience-resolver.service'
import { NotificationsService } from './notifications.service'

@Catch()
class NotificationsErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const body = known
      ? error.getResponse()
      : { error: { code: 'NOTIFICATIONS_UNAVAILABLE', message: 'Notifications are temporarily unavailable.' } }
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(body))
  }
}

@Controller('me/notices')
@UseFilters(NotificationsErrors)
@UseGuards(AuthGuard)
@Roles(Role.STUDENT, Role.GUARDIAN, Role.TEACHER, Role.ADMIN)
class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: Principal,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
    @Query('unreadOnly') unreadOnly: unknown,
  ) {
    return this.notifications.listMyNotices(user, { cursor, limit, unreadOnly })
  }

  @Put(':id/read')
  @Header('Cache-Control', 'private, no-store')
  markRead(@CurrentUser() user: Principal, @Param('id') id: string) {
    return this.notifications.markRead(user, id)
  }
}

@Module({
  imports: [IdentityModule],
  controllers: [NotificationsController],
  providers: [AbsenceEvents, AudienceResolverService, NotificationsService],
  exports: [AbsenceEvents, AudienceResolverService, NotificationsService],
})
export class NotificationsModule {}
