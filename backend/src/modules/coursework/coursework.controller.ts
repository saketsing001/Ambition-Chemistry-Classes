import {
  Body,
  Catch,
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { parseIdempotencyKey } from '../batches/schedule.utils'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'
import { CourseworkService } from './coursework.service'

@Catch()
class CourseworkErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    const status = known ? error.getStatus() : 503
    const body = known
      ? error.getResponse()
      : { error: { code: 'COURSEWORK_UNAVAILABLE', message: 'Coursework service is temporarily unavailable.' } }
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(body))
  }
}

@Controller()
@UseFilters(CourseworkErrors)
@UseGuards(AuthGuard)
export class CourseworkController {
  constructor(private readonly coursework: CourseworkService) {}

  @Post('staff/batches/:id/materials')
  @Roles(Role.ADMIN, Role.TEACHER)
  async publishMaterial(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { item, replayed } = await this.coursework.publishMaterial(user, batchId, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return item
  }

  @Post('staff/batches/:id/assignments')
  @Roles(Role.ADMIN, Role.TEACHER)
  async publishAssignment(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { item, replayed } = await this.coursework.publishAssignment(user, batchId, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return item
  }

  @Get('batches/:id/materials')
  @Roles(Role.ADMIN, Role.TEACHER, Role.STUDENT)
  @Header('Cache-Control', 'private, no-store')
  listMaterials(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    return this.coursework.listMaterials(user, batchId, { cursor, limit })
  }

  @Get('batches/:id/assignments')
  @Roles(Role.ADMIN, Role.TEACHER, Role.STUDENT)
  @Header('Cache-Control', 'private, no-store')
  listAssignments(
    @CurrentUser() user: Principal,
    @Param('id') batchId: string,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    return this.coursework.listAssignments(user, batchId, { cursor, limit })
  }

  @Get('assignments/:id')
  @Roles(Role.ADMIN, Role.TEACHER, Role.STUDENT)
  @Header('Cache-Control', 'private, no-store')
  getAssignment(@CurrentUser() user: Principal, @Param('id') assignmentId: string) {
    return this.coursework.getAssignment(user, assignmentId)
  }

  @Post('assignments/:id/submissions')
  @Roles(Role.STUDENT)
  async submitHomework(
    @CurrentUser() user: Principal,
    @Param('id') assignmentId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') rawKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const key = parseIdempotencyKey(rawKey)
    const { item, replayed } = await this.coursework.submitHomework(user, assignmentId, body, key)
    res.setHeader('Cache-Control', 'no-store')
    res.statusCode = replayed ? 200 : 201
    return item
  }

  @Get('staff/assignments/:id/submissions')
  @Roles(Role.ADMIN, Role.TEACHER)
  @Header('Cache-Control', 'private, no-store')
  listStaffSubmissions(
    @CurrentUser() user: Principal,
    @Param('id') assignmentId: string,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    return this.coursework.listStaffSubmissions(user, assignmentId, { cursor, limit })
  }

  @Put('staff/assignments/:id/submissions/:studentId/completion')
  @Roles(Role.ADMIN, Role.TEACHER)
  @Header('Cache-Control', 'private, no-store')
  completeSubmission(
    @CurrentUser() user: Principal,
    @Param('id') assignmentId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.coursework.completeSubmission(user, assignmentId, studentId)
  }
}
