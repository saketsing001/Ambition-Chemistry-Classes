import { Module } from '@nestjs/common'
import { IdentityModule } from '../identity/identity.module'
import { StaffTeachersController } from './staff-teachers.controller'
import { StaffTeachersService } from './staff-teachers.service'

@Module({
  imports: [IdentityModule],
  controllers: [StaffTeachersController],
  providers: [StaffTeachersService],
})
export class StaffTeachersModule {}
