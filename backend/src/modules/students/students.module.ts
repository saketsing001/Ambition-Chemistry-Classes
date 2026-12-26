import { Module } from '@nestjs/common'
import { IdentityModule } from '../identity/identity.module'
import { StudentsController } from './students.controller'
import { StudentsService } from './students.service'

@Module({
  imports: [IdentityModule],
  controllers: [StudentsController],
  providers: [StudentsService],
})
export class StudentsModule {}
