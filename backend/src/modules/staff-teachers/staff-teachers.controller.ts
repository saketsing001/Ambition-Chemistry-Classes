import { Controller, Get, Res, UseGuards } from '@nestjs/common'
import type { ServerResponse } from 'node:http'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, Roles } from '../identity/identity.module'
import { StaffTeachersService } from './staff-teachers.service'

@Controller('staff/teachers')
@UseGuards(AuthGuard)
@Roles(Role.ADMIN)
export class StaffTeachersController {
  constructor(private readonly teachers: StaffTeachersService) {}

  @Get()
  list(@Res({ passthrough: true }) res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store')
    return this.teachers.listActiveTeachers()
  }
}
