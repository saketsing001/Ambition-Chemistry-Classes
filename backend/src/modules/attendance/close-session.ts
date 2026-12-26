import 'reflect-metadata'
import { HttpException } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { AbsenceEvents } from '../notifications/absence-events'
import { AttendanceClosureService } from './attendance-closure.service'
import { AttendancePolicy } from './attendance.policy'

// Only trusted internal jobs can invoke closure. No staff or public HTTP shortcut.
async function run() {
  const db = new PrismaService()
  try {
    const service = new AttendanceClosureService(db, new AttendancePolicy(), new AbsenceEvents())
    const counts = await service.close(process.argv[2])
    console.log(JSON.stringify(counts))
  } finally {
    await db.$disconnect()
  }
}

run().catch(error => {
  console.error(error instanceof HttpException ? error.getResponse() : 'Attendance closure failed.')
  process.exitCode = 1
})
