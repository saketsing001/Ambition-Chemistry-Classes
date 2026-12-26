import { Module } from '@nestjs/common'
import { AccessModule } from '../access/access.module'
import { IdentityModule } from '../identity/identity.module'
import { StaffOverviewController } from './staff-overview.controller'
import { StaffOverviewService } from './staff-overview.service'

@Module({
  imports: [IdentityModule, AccessModule],
  controllers: [StaffOverviewController],
  providers: [StaffOverviewService],
})
export class StaffOverviewModule {}
