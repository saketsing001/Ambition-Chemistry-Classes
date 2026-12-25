import 'reflect-metadata'
import { Controller, Get, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { BatchesModule } from './modules/batches/batches.module'
import { IdentityModule } from './modules/identity/identity.module'
import { SelectionsModule } from './modules/selections/selections.module'
import { StudentsModule } from './modules/students/students.module'

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' }
  }
}

@Module({ imports: [IdentityModule, BatchesModule, StudentsModule, SelectionsModule], controllers: [HealthController] })
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule)
  app.setGlobalPrefix('v1')
  return app
}
