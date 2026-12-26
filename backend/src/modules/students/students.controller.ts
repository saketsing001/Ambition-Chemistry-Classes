import {
  Body, Controller, Get, Header, Headers,
  Post, Query, Res, UseFilters, UseGuards,
} from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { StudentErrors } from '../../common/student-errors'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import { fail, type Principal } from '../identity/identity.service'
import { parseRegistration, parseRegistrationKey } from './dto/register-student.dto'
import { StudentsService } from './students.service'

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
