import { Module } from '@nestjs/common'
import { DirectoryModule } from '../directory/directory.module'
import { IdentityModule } from '../identity/identity.module'
import { AnnouncementsAccess } from './announcements-access'
import { AnnouncementsController } from './announcements.controller'
import { AnnouncementsService } from './announcements.service'
import { AttendanceReadsService } from './attendance-reads.service'

@Module({
  imports: [IdentityModule, DirectoryModule],
  controllers: [AnnouncementsController],
  providers: [AnnouncementsAccess, AttendanceReadsService, AnnouncementsService],
})
export class AnnouncementsModule {}
