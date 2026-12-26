import { Module } from '@nestjs/common'
import { AccessModule } from '../access/access.module'
import { IdentityModule } from '../identity/identity.module'
import { DirectoryController } from './directory.controller'
import { DirectoryService } from './directory.service'

@Module({
  imports: [IdentityModule, AccessModule],
  controllers: [DirectoryController],
  providers: [DirectoryService],
  exports: [DirectoryService],
})
export class DirectoryModule {}
