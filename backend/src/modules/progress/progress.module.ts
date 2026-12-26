import { Controller, Get, Header, Module, Param, Query, UseGuards } from '@nestjs/common'
import { Role } from '../../generated/prisma/client'
import { AttendanceCountsService } from '../attendance/attendance-counts.service'
import { AttendanceModule } from '../attendance/attendance.module'
import { assertAllowedKeys, parseIsoInstant, parseUuid } from '../batches/schedule.utils'
import { CourseworkCountsService } from '../coursework/coursework-counts.service'
import { CourseworkModule } from '../coursework/coursework.module'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import { fail, type Principal } from '../identity/identity.service'
import { studentProgress } from './progress'

@Controller('students')
@UseGuards(AuthGuard)
@Roles(Role.STUDENT, Role.GUARDIAN, Role.TEACHER, Role.ADMIN)
class ProgressController {
  constructor(
    private readonly attendance: AttendanceCountsService,
    private readonly coursework: CourseworkCountsService,
  ) {}

  @Get(':id/progress')
  @Header('Cache-Control', 'no-store')
  getProgress(
    @CurrentUser() actor: Principal,
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    assertAllowedKeys(query, ['batchId', 'from', 'until'])
    const studentId = parseUuid(id, 'student ID')
    const batchId = query.batchId === undefined ? undefined : parseUuid(query.batchId, 'batchId')
    const from = parseIsoInstant(query.from, 'from')
    const until = parseIsoInstant(query.until, 'until')
    if (from >= until) fail(400, 'INVALID_INPUT', 'until must be after from.')
    return studentProgress(actor, studentId, { batchId, from, until, asOf: new Date() }, this.attendance, this.coursework)
  }
}

@Module({
  imports: [IdentityModule, AttendanceModule, CourseworkModule],
  controllers: [ProgressController],
})
export class ProgressModule {}
