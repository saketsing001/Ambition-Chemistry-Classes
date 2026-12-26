import { Module } from '@nestjs/common'
import { IdentityModule } from '../identity/identity.module'
import { DirectoryAccess } from './directory-access'
import { DirectoryController } from './directory.controller'
import { DirectoryService } from './directory.service'

@Module({
  imports: [IdentityModule],
  controllers: [DirectoryController],
  providers: [DirectoryAccess, DirectoryService],
  exports: [DirectoryAccess, DirectoryService],
})
export class DirectoryModule {}
