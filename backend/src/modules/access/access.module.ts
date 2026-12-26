import { Controller, Get, Header, Module, UseGuards } from '@nestjs/common'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { AccessService } from './access.service'
import { EnrollmentAccessService } from './enrollment-access.service'
import { GuardianAccessService } from './guardian-access.service'
import { StaffAccessService } from './staff-access.service'

@Controller('me')
@UseGuards(AuthGuard)
@Roles(Role.GUARDIAN)
class AccessController {
  constructor(private readonly guardians: GuardianAccessService) {}

  @Get('linked-students')
  @Header('Cache-Control', 'private, no-store')
  linkedStudents(@CurrentUser() actor: Principal) {
    return this.guardians.getLinkedStudents(actor)
  }
}

const services = [AccessService, EnrollmentAccessService, GuardianAccessService, StaffAccessService]

@Module({
  imports: [IdentityModule],
  controllers: [AccessController],
  providers: services,
  exports: services,
})
export class AccessModule {}
