import {
  type ArgumentsHost, Body, Catch, Controller, type ExceptionFilter, Get, Header, Headers,
  HttpException, Post, Query, Res, UseFilters, UseGuards,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import { fail, type Principal } from '../identity/identity.service'
import { parseRegistration, parseRegistrationKey } from './dto/register-student.dto'
import { StudentsService } from './students.service'

// Never forward database errors or request data to the client or default exception logger.
@Catch()
class StudentErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    res.writeHead(known ? error.getStatus() : 503, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(known ? error.getResponse() :
      { error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' } }))
  }
}

@Controller()
@UseFilters(StudentErrors)
@UseGuards(AuthGuard)
@Roles(Role.STUDENT)
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get('me/student')
  @Header('Cache-Control', 'no-store')
  profile(@CurrentUser() user: Principal, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length) fail(400, 'INVALID_INPUT', 'This endpoint takes no query parameters.')
    return this.students.getOwnProfile(user)
  }

  @Post('students')
  async register(
    @CurrentUser() user: Principal,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const result = await this.students.register(user, parseRegistration(body), parseRegistrationKey(key))
    response.setHeader('Cache-Control', 'no-store')
    response.statusCode = result.created ? 201 : 200
    return result.profile
  }
}
