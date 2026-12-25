import { Module } from '@nestjs/common'
import { IdentityModule } from '../identity/identity.module'
import { BatchesController } from './batches.controller'
import { BatchesService } from './batches.service'
import { SessionsController } from './sessions.controller'
import { SessionsService } from './sessions.service'

@Module({
  imports: [IdentityModule],
  controllers: [BatchesController, SessionsController],
  providers: [BatchesService, SessionsService],
})
export class BatchesModule {}
