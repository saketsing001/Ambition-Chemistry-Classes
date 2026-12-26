import { Injectable } from '@nestjs/common'
import { Result, Role, type Prisma } from '../../generated/prisma/client'
import { activeEnrollmentWhere, activeTeachingWhere, verifiedLinkWhere } from '../access/access.filters'
import { isP1EventKind, type P1EventKind } from './notification-events'

export type ResolvedRecipient = {
  recipientId: string
  role: Role
  grantId: string
}

export type OutboxEventRow = {
  id: string
  eventKey: string
  kind: string
  sourceRef: string
  occurredAt: Date
}

export type NoticePresentation = {
  title: string
  summary: string
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ATTENDANCE_REF = new RegExp(`^attendance:(${UUID}):(${UUID})$`, 'i')
const ANNOUNCEMENT_REF = new RegExp(`^announcement:(${UUID})$`, 'i')
const ASSIGNMENT_REF = new RegExp(`^assignment:(${UUID})$`, 'i')
const SESSION_REF = new RegExp(`^session:(${UUID})$`, 'i')

type DbReader = Prisma.TransactionClient

function parseAttendanceRef(sourceRef: string) {
  const match = ATTENDANCE_REF.exec(sourceRef)
  return match ? { sessionId: match[1].toLowerCase(), enrollmentId: match[2].toLowerCase() } : null
}

function parseAnnouncementRef(sourceRef: string) {
  const match = ANNOUNCEMENT_REF.exec(sourceRef)
  return match ? { announcementId: match[1].toLowerCase() } : null
}

function parseAssignmentRef(sourceRef: string) {
  const match = ASSIGNMENT_REF.exec(sourceRef)
  return match ? { assignmentId: match[1].toLowerCase() } : null
}

function parseSessionRef(sourceRef: string) {
  const match = SESSION_REF.exec(sourceRef)
  return match ? { sessionId: match[1].toLowerCase() } : null
}

@Injectable()
export class AudienceResolverService {
  private async activeGrantsForAccounts(
    db: DbReader,
    accountIds: string[],
    role: Role,
    now: Date,
  ): Promise<ResolvedRecipient[]> {
    const unique = [...new Set(accountIds)]
    if (unique.length === 0) return []
    const grants = await db.roleGrant.findMany({
      where: {
        accountId: { in: unique },
        role,
        revokedAt: null,
        grantedAt: { lte: now },
        account: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { id: true, accountId: true, role: true },
    })
    return grants.map(grant => ({
      recipientId: grant.accountId,
      role: grant.role,
      grantId: grant.id,
    }))
  }

  private async activeAdminGrants(db: DbReader, now: Date): Promise<ResolvedRecipient[]> {
    const grants = await db.roleGrant.findMany({
      where: {
        role: Role.ADMIN,
        revokedAt: null,
        grantedAt: { lte: now },
        account: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { id: true, accountId: true, role: true },
    })
    return grants.map(grant => ({
      recipientId: grant.accountId,
      role: grant.role,
      grantId: grant.id,
    }))
  }

  private deduplicate(recipients: ResolvedRecipient[]): ResolvedRecipient[] {
    const map = new Map<string, ResolvedRecipient>()
    for (const item of recipients) {
      const key = `${item.recipientId}:${item.role}`
      if (!map.has(key)) map.set(key, item)
    }
    return [...map.values()]
  }

  async resolveRecipients(db: DbReader, event: OutboxEventRow, now = new Date()): Promise<ResolvedRecipient[]> {
    if (!isP1EventKind(event.kind)) {
      throw new Error(`Unsupported event kind: ${event.kind}`)
    }
    const kind: P1EventKind = event.kind

    if (kind === 'ATTENDANCE_ABSENT') {
      const parsed = parseAttendanceRef(event.sourceRef)
      if (!parsed) throw new Error('Invalid attendance sourceRef')
      const attendance = await db.attendance.findUnique({
        where: {
          sessionId_enrollmentId: {
            sessionId: parsed.sessionId,
            enrollmentId: parsed.enrollmentId,
          },
        },
        select: {
          result: true,
          enrollment: { select: { studentId: true, student: { select: { accountId: true } } } },
        },
      })
      if (!attendance || attendance.result !== Result.ABSENT) return []

      const guardianLinks = await db.guardianLink.findMany({
        where: { studentId: attendance.enrollment.studentId, ...verifiedLinkWhere(now) },
        select: { guardianId: true },
      })

      const [students, guardians, admins] = await Promise.all([
        this.activeGrantsForAccounts(db, [attendance.enrollment.student.accountId], Role.STUDENT, now),
        this.activeGrantsForAccounts(db, guardianLinks.map(link => link.guardianId), Role.GUARDIAN, now),
        this.activeAdminGrants(db, now),
      ])
      return this.deduplicate([...students, ...guardians, ...admins])
    }

    if (kind === 'ANNOUNCEMENT_PUBLISHED') {
      const parsed = parseAnnouncementRef(event.sourceRef)
      if (!parsed) throw new Error('Invalid announcement sourceRef')
      const announcement = await db.announcement.findUnique({
        where: { id: parsed.announcementId },
        select: {
          studentTargets: { select: { studentId: true } },
          batchTargets: { select: { batchId: true } },
        },
      })
      if (!announcement) return []

      const studentIds = new Set<string>(announcement.studentTargets.map(target => target.studentId))
      const batchIds = announcement.batchTargets.map(target => target.batchId)
      if (batchIds.length > 0) {
        const members = await db.enrollment.findMany({
          where: { batchId: { in: batchIds }, ...activeEnrollmentWhere(event.occurredAt) },
          select: { studentId: true },
        })
        for (const member of members) studentIds.add(member.studentId)
      }
      if (studentIds.size === 0) return []

      const students = await db.student.findMany({
        where: { id: { in: [...studentIds] } },
        select: { accountId: true },
      })
      return this.deduplicate(
        await this.activeGrantsForAccounts(db, students.map(s => s.accountId), Role.STUDENT, now),
      )
    }

    if (kind === 'ASSIGNMENT_PUBLISHED') {
      const parsed = parseAssignmentRef(event.sourceRef)
      if (!parsed) throw new Error('Invalid assignment sourceRef')
      const assignment = await db.assignment.findUnique({
        where: { id: parsed.assignmentId },
        select: { batchId: true, publishedAt: true, cancelledAt: true },
      })
      if (!assignment || !assignment.publishedAt || assignment.publishedAt > now || assignment.cancelledAt) return []

      const enrollments = await db.enrollment.findMany({
        where: { batchId: assignment.batchId, ...activeEnrollmentWhere(event.occurredAt) },
        select: { student: { select: { accountId: true } } },
      })
      return this.deduplicate(
        await this.activeGrantsForAccounts(db, enrollments.map(e => e.student.accountId), Role.STUDENT, now),
      )
    }

    if (kind === 'SESSION_RESCHEDULED' || kind === 'SESSION_CANCELLED') {
      const parsed = parseSessionRef(event.sourceRef)
      if (!parsed) throw new Error('Invalid session sourceRef')
      const session = await db.classSession.findUnique({
        where: { id: parsed.sessionId },
        select: { batchId: true, teacherId: true },
      })
      if (!session) return []

      const enrollments = await db.enrollment.findMany({
        where: { batchId: session.batchId, ...activeEnrollmentWhere(event.occurredAt) },
        select: { student: { select: { accountId: true } } },
      })
      const studentGrants = await this.activeGrantsForAccounts(
        db,
        enrollments.map(e => e.student.accountId),
        Role.STUDENT,
        now,
      )
      const teacherActive = session.teacherId
        ? await db.teachingAssignment.findFirst({
          where: { ...activeTeachingWhere(session.teacherId, now), batchId: session.batchId },
          select: { id: true },
        })
        : null
      const teacherGrants = teacherActive && session.teacherId
        ? await this.activeGrantsForAccounts(db, [session.teacherId], Role.TEACHER, now)
        : []
      return this.deduplicate([...studentGrants, ...teacherGrants])
    }

    return []
  }

  /**
   * Rechecks live source access when a user lists or marks a notice read.
   * Ensures revoked guardian links and cancelled/inaccessible items stop appearing immediately.
   */
  async resolveVisiblePresentation(
    db: DbReader,
    actor: { accountId: string; role: Role },
    event: OutboxEventRow,
    now = new Date(),
  ): Promise<NoticePresentation | null> {
    if (!isP1EventKind(event.kind)) return null

    if (event.kind === 'ATTENDANCE_ABSENT') {
      const parsed = parseAttendanceRef(event.sourceRef)
      if (!parsed) return null
      const attendance = await db.attendance.findUnique({
        where: {
          sessionId_enrollmentId: {
            sessionId: parsed.sessionId,
            enrollmentId: parsed.enrollmentId,
          },
        },
        select: {
          result: true,
          enrollment: { select: { studentId: true, student: { select: { accountId: true } } } },
        },
      })
      if (!attendance || attendance.result !== Result.ABSENT) return null

      if (actor.role === Role.ADMIN) {
        return { title: 'Student absence alert', summary: 'An eligible class session was marked absent.' }
      }
      if (actor.role === Role.STUDENT) {
        if (attendance.enrollment.student.accountId !== actor.accountId) return null
        return { title: 'Class absence recorded', summary: 'You were marked absent for a closed class session.' }
      }
      if (actor.role === Role.GUARDIAN) {
        const link = await db.guardianLink.findFirst({
          where: {
            studentId: attendance.enrollment.studentId,
            guardianId: actor.accountId,
            ...verifiedLinkWhere(now),
          },
          select: { id: true },
        })
        if (!link) return null
        return { title: 'Student absence alert', summary: 'Your linked student was marked absent for a class session.' }
      }
      return null
    }

    if (event.kind === 'ANNOUNCEMENT_PUBLISHED') {
      if (actor.role !== Role.STUDENT) return null
      const parsed = parseAnnouncementRef(event.sourceRef)
      if (!parsed) return null
      const announcement = await db.announcement.findUnique({
        where: { id: parsed.announcementId },
        select: {
          title: true,
          body: true,
          studentTargets: { select: { studentId: true } },
          batchTargets: { select: { batchId: true } },
        },
      })
      if (!announcement) return null
      const student = await db.student.findUnique({
        where: { accountId: actor.accountId },
        select: { id: true },
      })
      if (!student) return null
      const isDirect = announcement.studentTargets.some(target => target.studentId === student.id)
      if (!isDirect) {
        const batchIds = announcement.batchTargets.map(target => target.batchId)
        if (batchIds.length === 0) return null
        const member = await db.enrollment.findFirst({
          where: { studentId: student.id, batchId: { in: batchIds }, ...activeEnrollmentWhere(now) },
          select: { id: true },
        })
        if (!member) return null
      }
      return { title: announcement.title, summary: announcement.body }
    }

    if (event.kind === 'ASSIGNMENT_PUBLISHED') {
      if (actor.role !== Role.STUDENT) return null
      const parsed = parseAssignmentRef(event.sourceRef)
      if (!parsed) return null
      const assignment = await db.assignment.findUnique({
        where: { id: parsed.assignmentId },
        select: { title: true, batchId: true, publishedAt: true, cancelledAt: true },
      })
      if (!assignment || !assignment.publishedAt || assignment.publishedAt > now || assignment.cancelledAt) return null
      const student = await db.student.findUnique({
        where: { accountId: actor.accountId },
        select: { id: true },
      })
      if (!student) return null
      const enrollment = await db.enrollment.findFirst({
        where: { studentId: student.id, batchId: assignment.batchId, ...activeEnrollmentWhere(now) },
        select: { id: true },
      })
      if (!enrollment) return null
      return { title: assignment.title, summary: 'A new assignment has been published for your batch.' }
    }

    if (event.kind === 'SESSION_RESCHEDULED' || event.kind === 'SESSION_CANCELLED') {
      const parsed = parseSessionRef(event.sourceRef)
      if (!parsed) return null
      const session = await db.classSession.findUnique({
        where: { id: parsed.sessionId },
        select: { batchId: true },
      })
      if (!session) return null

      if (actor.role === Role.STUDENT) {
        const student = await db.student.findUnique({
          where: { accountId: actor.accountId },
          select: { id: true },
        })
        if (!student) return null
        const enrollment = await db.enrollment.findFirst({
          where: { studentId: student.id, batchId: session.batchId, ...activeEnrollmentWhere(now) },
          select: { id: true },
        })
        if (!enrollment) return null
      } else if (actor.role === Role.TEACHER) {
        const assigned = await db.teachingAssignment.findFirst({
          where: { ...activeTeachingWhere(actor.accountId, now), batchId: session.batchId },
          select: { id: true },
        })
        if (!assigned) return null
      } else {
        return null
      }

      return event.kind === 'SESSION_CANCELLED'
        ? { title: 'Class session cancelled', summary: 'A scheduled class session has been cancelled.' }
        : { title: 'Class session rescheduled', summary: 'A scheduled class session has been updated.' }
    }

    return null
  }
}
