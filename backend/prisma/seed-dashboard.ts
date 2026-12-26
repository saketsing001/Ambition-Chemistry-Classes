import './local.cjs'
import { randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import { Prisma, PrismaClient, Weekday } from '../src/generated/prisma/client'

// Opt-in only. Use a fixed batch ID per demo group to preserve edits on subsequent runs.
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })
const groups = [
  { source: 'batch-01', id: 'ecda8a12-b513-49e7-b955-821b01d58a01', level: 'CLASS_11', hour: 7, medium: 'HINDI' },
  { source: 'batch-02', id: 'ecda8a12-b513-49e7-b955-821b01d58a02', level: 'CLASS_12', hour: 16, medium: 'ENGLISH' },
  { source: 'batch-03', id: 'ecda8a12-b513-49e7-b955-821b01d58a03', level: 'DROPPER', hour: 18, medium: 'HINDI' },
] as const

// Keep the original 14 attendance days in order, ending yesterday in India.
const dayMs = 86_400_000
const istOffset = 330 * 60_000
const today = Math.floor((Date.now() + istOffset) / dayMs) * dayMs
const day = (offset: number) => new Date(today + offset * dayMs)
const at = (offset: number, hour: number) => new Date(day(offset).getTime() + hour * 3_600_000 - istOffset)
const enrolledAt = at(-15, 0)

async function importGroup(tx: Prisma.TransactionClient, group: typeof groups[number]) {
  const { id: batchId, level, hour, medium } = group
  if (await tx.batch.findUnique({ where: { id: batchId } })) return false
  const source = await tx.demoBatch.findUniqueOrThrow({
    where: { id: group.source },
    include: {
      users: { where: { kind: 'student' }, include: { attendance: { orderBy: { day: 'asc' } } } },
      assignments: { orderBy: { id: 'asc' }, include: { submissions: true } },
    },
  })
  if (!source.users.length || source.users.some(u => u.attendance.length !== 14)) {
    throw Error('Missing demo attendance data')
  }
  await tx.batch.create({
    data: {
      id: batchId, level, medium, name: 'Demo · ' + source.classLevel + ' Chemistry',
      startsOn: day(-15), endsOn: day(90), timeZone: 'Asia/Kolkata',
      defaultStartTime: new Date(Date.UTC(1970, 0, 1, hour)),
      defaultEndTime: new Date(Date.UTC(1970, 0, 1, hour + 1)),
      defaultWeekdays: Object.values(Weekday),
    },
  })

  // No phone, email, verification, login, staff grants or changes to existing accounts.
  const author = await tx.account.create({ data: { name: 'Demo instructor · ' + source.classLevel } })
  const roster = source.users.map(user => ({
    user, accountId: randomUUID(), studentId: randomUUID(), enrollmentId: randomUUID(),
  }))
  await tx.account.createMany({ data: roster.map(r => ({ id: r.accountId, name: r.user.label })) })
  await tx.student.createMany({ data: roster.map(r => ({
    id: r.studentId, accountId: r.accountId, level, registeredAt: enrolledAt, fatherName: 'Demo parent',
  })) })
  await tx.enrollment.createMany({ data: roster.map(r => ({
    id: r.enrollmentId, studentId: r.studentId, batchId, selectedAt: enrolledAt, startsAt: enrolledAt,
  })) })

  const sessions = Array.from({ length: 22 }, (_, i) => {
    const startsAt = at(i - 14, hour)
    const endsAt = at(i - 14, hour + 1)
    return {
      id: randomUUID(), batchId, startsAt, endsAt, closesAt: endsAt,
      closedAt: i < 14 ? endsAt : null, locationPolicyVersion: 'local-dashboard-demo',
    }
  })
  await tx.classSession.createMany({ data: sessions })

  // Historical metadata only. No fake downloads, uploads, photos or coordinates.
  const assets: Prisma.AssetCreateManyInput[] = []
  function archivedFile(ownerId: string, purpose: 'ATTENDANCE' | 'SUBMISSION', timestamp: Date) {
    const id = randomUUID()
    assets.push({
      id, ownerId, purpose, storageKey: 'archived-demo/' + id, bytes: 1n,
      mediaType: purpose === 'ATTENDANCE' ? 'image/jpeg' : 'application/pdf',
      createdAt: timestamp, purgedAt: timestamp,
      ...(purpose === 'ATTENDANCE' && { captureId: randomUUID(), captureIssuedAt: timestamp }),
    })
    return id
  }
  const marks: Prisma.AttendanceCreateManyInput[] = roster.flatMap(r => r.user.attendance.map((mark, i) => ({
    sessionId: sessions[i].id, batchId, enrollmentId: r.enrollmentId,
    recordedAt: sessions[i].startsAt, result: mark.present ? 'PRESENT' as const : 'ABSENT' as const,
    evidenceId: mark.present ? archivedFile(r.accountId, 'ATTENDANCE', sessions[i].startsAt) : null,
  })))
  const submissions: Prisma.SubmissionCreateManyInput[] = []
  for (const [index, work] of source.assignments.entries()) {
    const dueAt = at(-11 + index * 3, 18)
    const assignment = await tx.assignment.create({ data: {
      title: work.title, instructions: 'Local demo exercise. Historical files are archived.',
      publishedAt: new Date(dueAt.getTime() - dayMs), dueAt, authorId: author.id, batchId,
    } })
    for (const submission of work.submissions) {
      if (submission.status === 'pending') continue
      const member = roster.find(r => r.user.id === submission.studentId)
      if (!member) throw Error('Demo submission is outside its batch')
      const submittedAt = new Date(dueAt.getTime() - 3600_000)
      submissions.push({
        assignmentId: assignment.id, enrollmentId: member.enrollmentId, batchId, submittedAt,
        assetId: archivedFile(member.accountId, 'SUBMISSION', submittedAt),
        ...(submission.status === 'completed' && { completedAt: dueAt, reviewerId: author.id }),
      })
    }
  }
  await tx.asset.createMany({ data: assets })
  await tx.attendance.createMany({ data: marks })
  await tx.submission.createMany({ data: submissions })
  return true
}

async function seedDashboard() {
  const count = await db.$transaction(async tx => {
    let inserted = 0
    for (const group of groups) if (await importGroup(tx, group)) inserted++
    return inserted
  }, { timeout: 20_000 })
  console.log('New dashboard demo batches:', count)
}

seedDashboard().catch(() => {
  console.error('Dashboard seed rolled back. Check your local migrations and run pnpm db:seed first.')
  process.exitCode = 1
}).finally(() => db.$disconnect())
