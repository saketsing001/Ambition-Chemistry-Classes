import { Module } from '@nestjs/common'
import { AccessModule } from '../access/access.module'
import { IdentityModule } from '../identity/identity.module'
import { AnnouncementsController } from './announcements.controller'
import { AnnouncementsService } from './announcements.service'
import { AttendanceReadsService } from './attendance-reads.service'

@Module({
  imports: [IdentityModule, AccessModule],
  controllers: [AnnouncementsController],
  providers: [AttendanceReadsService, AnnouncementsService],
})
export class AnnouncementsModule {}
