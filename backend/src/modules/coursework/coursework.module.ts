import { Module } from '@nestjs/common'
import { AccessModule } from '../access/access.module'
import { FilesModule } from '../files/files.module'
import { IdentityModule } from '../identity/identity.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { CourseworkCountsService } from './coursework-counts.service'
import { CourseworkController } from './coursework.controller'
import { CourseworkService } from './coursework.service'

@Module({
  imports: [IdentityModule, AccessModule, FilesModule, NotificationsModule],
  controllers: [CourseworkController],
  providers: [CourseworkService, CourseworkCountsService],
  exports: [CourseworkService, CourseworkCountsService],
})
export class CourseworkModule {}
