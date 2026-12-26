import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { eligibleTeacherWhere } from './teaching-assignments'

@Injectable()
export class StaffTeachersService {
  constructor(private readonly db: PrismaService) {}

  async listActiveTeachers() {
    const items = await this.db.account.findMany({
      where: eligibleTeacherWhere(new Date()),
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    })
    return { items }
  }
}
