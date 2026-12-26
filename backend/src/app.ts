import 'reflect-metadata'
import { Controller, Get, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AnnouncementsModule } from './modules/announcements/announcements.module'
import { AttendanceModule } from './modules/attendance/attendance.module'
import { BatchesModule } from './modules/batches/batches.module'
import { CourseworkModule } from './modules/coursework/coursework.module'
import { DirectoryModule } from './modules/directory/directory.module'
import { FilesModule } from './modules/files/files.module'
import { IdentityModule } from './modules/identity/identity.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { ProgressModule } from './modules/progress/progress.module'
import { SelectionsModule } from './modules/selections/selections.module'
import { StaffOverviewModule } from './modules/staff-overview/staff-overview.module'
import { StaffTeachersModule } from './modules/staff-teachers/staff-teachers.module'
import { StudentsModule } from './modules/students/students.module'

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' }
  }
}

@Module({
  imports: [IdentityModule, BatchesModule, DirectoryModule, AnnouncementsModule, StaffOverviewModule, StaffTeachersModule, FilesModule, AttendanceModule, NotificationsModule, CourseworkModule, ProgressModule, StudentsModule, SelectionsModule],
  controllers: [HealthController],
})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule)
  app.setGlobalPrefix('v1')
  return app
}
