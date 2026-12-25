import './local.cjs'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client'

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
})
const sequence = (count: number) => Array.from({ length: count }, (_, i) => i + 1)
const id = (kind: string, n: number) => kind + '-' + String(n).padStart(2, '0')
const batches = ['11th', '12th', 'Dropper'].map((classLevel, i) => ({
  id: id('batch', i + 1), classLevel,
}))
const students = sequence(30).map(n => ({
  id: id('student', n), kind: 'student', label: 'Demo Student ' + n,
  batchId: batches[Math.floor((n - 1) / 10)].id, guardianId: id('guardian', n),
}))
const users = [
  { id: 'admin-01', label: 'Demo Admin', kind: 'admin' },
  ...batches.map((batch, i) => ({
    id: id('teacher', i + 1), kind: 'teacher', label: 'Demo Teacher ' + (i + 1), batchId: batch.id,
  })),
  ...students.map((s, i) => ({
    id: s.guardianId, kind: 'guardian', label: 'Demo Guardian ' + (i + 1),
  })),
  ...students,
]
const assignments = sequence(10).map(n => ({
  id: id('assignment', n), title: 'Chemistry practice ' + n, batchId: batches[(n - 1) % 3].id,
}))
const submissions = assignments.flatMap((a, i) =>
  students.filter(s => s.batchId === a.batchId).map((s, j) => ({
    assignmentId: a.id, studentId: s.id,
    status: ['completed', 'submitted', 'pending'][(Math.floor(i / 3) + j) % 3],
  })),
)
const attendance = students.flatMap((s, i) => sequence(14).map(day => ({
  studentId: s.id, day: new Date(Date.UTC(2026, 11, day)), present: (day + i) % 5 !== 0,
})))
const notices = students.slice(0, 20).map((s, i) => ({
  id: id('notice', i + 1), recipientId: s.id, message: 'New chemistry practice available',
}))

async function seed() {
  const counts = await db.$transaction([
    db.demoBatch.createMany({ data: batches, skipDuplicates: true }),
    db.demoUser.createMany({ data: users, skipDuplicates: true }),
    db.demoAssignment.createMany({ data: assignments, skipDuplicates: true }),
    db.demoSubmission.createMany({ data: submissions, skipDuplicates: true }),
    db.demoAttendance.createMany({ data: attendance, skipDuplicates: true }),
    db.demoNotice.createMany({ data: notices, skipDuplicates: true }),
  ])
  console.log('Inserted rows (existing records preserved):', counts.map(c => c.count).join(', '))
  console.log('Order: batches, users, assignments, submissions, attendance, notices')
}

seed().catch(() => {
  console.error('Seed failed. Check the local database, credentials and migrations in docs/DATABASE.md.')
  process.exitCode = 1
}).finally(() => db.$disconnect())
