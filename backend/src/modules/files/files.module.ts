import {
  Catch,
  Controller,
  Get,
  HttpException,
  Module,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AccessModule } from '../access/access.module'
import { AuthGuard, CurrentUser, IdentityModule, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { FilesService } from './files.service'
import { FilesConfig, FileStorage } from './storage'

@Catch()
class FilesErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    if (res.headersSent) {
      res.destroy()
      return
    }
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const body = known
      ? error.getResponse()
      : { error: { code: 'FILE_STORAGE_UNAVAILABLE', message: 'File service is temporarily unavailable.' } }
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(body))
  }
}

@Controller('assets')
@UseFilters(FilesErrors)
@UseGuards(AuthGuard)
class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @Roles(Role.STUDENT, Role.TEACHER, Role.ADMIN)
  async upload(
    @CurrentUser() user: Principal,
    @Query('purpose') purpose: unknown,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const { created, asset } = await this.files.upload(user, req, purpose)
    res.statusCode = created ? 201 : 200
    res.setHeader('Cache-Control', 'no-store')
    return asset
  }

  @Get(':id/content')
  @Roles(Role.STUDENT, Role.TEACHER, Role.ADMIN, Role.GUARDIAN)
  async download(
    @CurrentUser() user: Principal,
    @Param('id') id: string,
    @Res() res: ServerResponse,
  ) {
    const file = await this.files.download(user, id)
    res.writeHead(200, {
      'Content-Type': file.mediaType,
      'Content-Length': String(file.bytes),
      'Content-Disposition': `attachment; filename="asset-${file.id}.${file.extension}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
    const onClose = () => {
      if (!file.stream.destroyed) file.stream.destroy()
    }
    res.once('close', onClose)
    file.stream.once('error', () => {
      res.off('close', onClose)
      res.destroy()
    })
    file.stream.once('end', () => {
      res.off('close', onClose)
    })
    file.stream.pipe(res)
  }
}

@Module({
  imports: [IdentityModule, AccessModule],
  controllers: [FilesController],
  providers: [
    FilesConfig,
    FilesService,
    { provide: FileStorage, inject: [FilesConfig], useFactory: (config: FilesConfig) => config.storage() },
  ],
  exports: [FilesService, FileStorage, FilesConfig],
})
export class FilesModule {}
