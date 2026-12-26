// Shared TypeScript DTOs aligned strictly to backend/contracts/openapi.json
// and actual NestJS controller responses (including directory.service.ts and progress.ts).

export type Role = 'STUDENT' | 'GUARDIAN' | 'TEACHER' | 'ADMIN'
export type StaffRole = 'ADMIN' | 'TEACHER'

export type ClassLevel = '11th' | '12th' | 'Dropper'
export type Medium = 'HINDI' | 'ENGLISH'
export type Weekday = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN'
export type PlanKind = 'ONE_TIME' | 'INSTALLMENT'
export type EnrollmentStatus =
  | 'REGISTERED'
  | 'PENDING'
  | 'WITHDRAWN'
  | 'UPCOMING'
  | 'ACTIVE'
  | 'EXPIRED'
export type GuardianRelation = 'FATHER' | 'MOTHER' | 'OTHER' | 'UNSPECIFIED'
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'UNMARKED'
export type SessionState = 'CANCELLED' | 'CLOSED' | 'OPEN'
export type FilePurpose = 'ATTENDANCE' | 'MATERIAL' | 'ASSIGNMENT' | 'SUBMISSION'
export type AllowedMediaType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'
export type SubmissionStatus = 'PENDING' | 'SUBMITTED' | 'COMPLETED'
export type NoticeKind =
  | 'ATTENDANCE_ABSENT'
  | 'ANNOUNCEMENT_PUBLISHED'
  | 'ASSIGNMENT_PUBLISHED'
  | 'SESSION_RESCHEDULED'
  | 'SESSION_CANCELLED'

// Standard API error envelope from NestJS filters
export interface ApiErrorBody {
  error: {
    code: string
    message: string
  }
}

// Identity / Session (identity.module.ts)
export interface ChallengeInput {
  phone: string
  role: StaffRole
}

export interface ChallengeResponse {
  challengeId: string
  expiresAt: string
  retryAfterSeconds?: number
}

export interface VerifyInput {
  challengeId: string
  code: string
}

export interface StaffVerifyResponse {
  role: StaffRole
  expiresAt: string
}

export interface SessionResponse {
  accountId: string
  role: Role
  expiresAt: string
  registrationStatus?: 'PENDING' | 'REGISTERED'
  // Optional identity fields in case GET /v1/me/session exposes them later.
  // Never assume non-null; UI falls back neutrally to role label.
  name?: string | null
  email?: string | null
}

export interface SessionScope {
  accountId: string
  role: StaffRole
}

export interface StaffUser {
  accountId: string
  role: StaffRole
  expiresAt: string
  name: string | null
  email: string | null
  displayName: string
  initials: string
}

// Fee plans & Batches (batches.controller.ts, openapi.json)
export interface PlanPart {
  sequence: number
  amountPaise: string
  dueOn: string
}

export interface FeePlan {
  id: string
  kind: PlanKind
  version: number
  totalPaise: string
  parts: PlanPart[]
}

export interface FeePlanInput {
  kind: PlanKind
  totalPaise: string
  parts: PlanPart[]
}

export interface BatchSummary {
  id: string
  name: string
  classLevel: ClassLevel
  medium: Medium
  defaultStartTime: string
  defaultEndTime: string
  defaultWeekdays: Weekday[]
  startsOn: string
  endsOn: string | null
  timeZone: string
}

export interface BatchDetail extends BatchSummary {
  plans: FeePlan[]
}

export interface StaffBatchDetail extends BatchSummary {
  archivedAt: string | null
  plans: FeePlan[]
}

export interface CreateBatchInput {
  name: string
  classLevel: ClassLevel
  medium: Medium
  defaultStartTime: string
  defaultEndTime: string
  defaultWeekdays: Weekday[]
  startsOn: string
  endsOn?: string | null
  timeZone: string
  plans?: FeePlanInput[]
  teacherIds?: string[]
  initialSchedule?: InitialBatchScheduleInput
}

export interface InitialBatchScheduleInput {
  from?: string
  until: string
  excludeDates: string[]
}

export interface StaffTeacherOption {
  id: string
  name: string | null
}

export interface StaffTeacherListResponse {
  items: StaffTeacherOption[]
}

export interface UpdateBatchInput {
  name?: string
  classLevel?: ClassLevel
  medium?: Medium
  defaultStartTime?: string
  defaultEndTime?: string
  defaultWeekdays?: Weekday[]
  startsOn?: string
  endsOn?: string | null
  timeZone?: string
  archived?: boolean
  plans?: FeePlanInput[]
}

// Sessions & Scheduling (sessions.controller.ts)
export interface StaffSession {
  id: string
  hasAttendance?: boolean
  batchId: string
  teacherId: string | null
  startsAt: string
  endsAt: string
  closesAt: string
  rescheduledAt: string | null
  closedAt: string | null
  cancelledAt: string | null
}

export interface StaffSessionList {
  batchId: string
  timeZone: string
  items: StaffSession[]
}

export interface BulkGenerateSessionsInput {
  from: string
  to: string
  weekdays?: Weekday[]
  excludeDates?: string[]
  startTime?: string
  endTime?: string
  attendanceCloseOffsetMinutes?: number
  teacherId?: string | null
}

export interface BulkGenerateSessionsResult {
  batchId: string
  createdCount: number
  skippedOutOfRangeDates: number
  skippedHolidayDates: number
  sessions: StaffSession[]
}

export interface CreateSessionInput {
  startsAt: string
  endsAt: string
  closesAt?: string
  teacherId?: string | null
}

export interface UpdateSessionInput {
  startsAt?: string
  endsAt?: string
  closesAt?: string
  teacherId?: string | null
}

// Directory & Roster (directory.controller.ts / directory.service.ts)
export interface EnrollmentBriefBatch {
  id: string
  name: string
  classLevel: ClassLevel
  medium: Medium
}

export interface DirectoryStudentItem {
  id: string
  name: string | null
  classLevel: ClassLevel
  email: string | null
  registeredAt: string
  enrollmentStatus: EnrollmentStatus
  batch: EnrollmentBriefBatch | null
}

export interface DirectoryStudentPage {
  items: DirectoryStudentItem[]
  nextCursor: string | null
  total: number
}

export interface GuardianSummary {
  id: string
  guardianAccountId: string
  name: string | null
  relation: GuardianRelation
  email?: string | null
}

export interface StudentEnrollmentRecord {
  id: string
  status: Exclude<EnrollmentStatus, 'REGISTERED'>
  batch: BatchSummary
  selectedAt: string
  closedAt: string | null
  startsAt: string | null
  endsAt: string | null
}

// Matches actual Staff StudentProfileDto returned by GET /v1/staff/students/:id
export interface StaffStudentProfile {
  id: string
  name: string | null
  classLevel: ClassLevel
  fatherName: string | null
  email: string | null
  dateOfBirth?: string | null
  schoolName?: string | null
  proposedGuardianName?: string | null
  registeredAt: string
  enrollmentStatus: EnrollmentStatus
  currentBatch: EnrollmentBriefBatch | null
  guardians: GuardianSummary[]
  enrollments: StudentEnrollmentRecord[]
}

export interface RosterStudentItem {
  enrollmentId: string
  studentId: string
  name: string | null
  classLevel: ClassLevel
  email: string | null
  enrolledAt: string
  endsAt: string | null
}

export interface BatchRosterPage {
  batch: BatchSummary
  items: RosterStudentItem[]
  nextCursor: string | null
  total: number
}

// Attendance (announcements.controller.ts / attendance-reads.service.ts)
export interface AttendanceTotals {
  eligible: number
  present: number
  absent: number
  unmarked: number
}

export interface StaffBatchAttendanceStudent {
  enrollmentId: string
  studentId: string
  name: string | null
  status: AttendanceStatus
  recordedAt: string | null
}

export interface StaffBatchSessionAttendance {
  sessionId: string
  startsAt: string
  endsAt: string
  closesAt: string
  closedAt: string | null
  cancelledAt: string | null
  state: SessionState
  totals: AttendanceTotals
  students: StaffBatchAttendanceStudent[]
}

export interface StaffBatchAttendance {
  batch: BatchSummary
  date: string
  timeZone: string
  sessions: StaffBatchSessionAttendance[]
}

export interface StudentAttendanceItem {
  sessionId: string
  batchId: string
  batchName: string
  startsAt: string
  endsAt: string
  closedAt: string | null
  status: AttendanceStatus
  recordedAt: string | null
}

export interface StudentAttendanceHistory {
  studentId: string
  batchId: string | null
  items: StudentAttendanceItem[]
  nextCursor: string | null
  totals: AttendanceTotals
}

// Progress (progress.ts)
export interface StudentProgress {
  studentId: string
  batchId: string | null
  period: {
    from: string
    until: string
    asOf: string
  }
  attendance: {
    eligible: number
    present: number
    absent: number
    percentage: number | null
  }
  homework: {
    eligible: number
    completed: number
    percentage: number | null
  }
}

// Announcements & Notices (announcements.controller.ts, notifications)
export interface CreateAnnouncementInput {
  title: string
  body: string
  studentIds?: string[]
  batchIds?: string[]
}

export interface AnnouncementResult {
  id: string
  title: string
  body: string
  studentTargetCount: number
  batchTargetCount: number
  distinctActiveAudienceCount: number
  createdAt: string
}

export interface NoticeItem {
  id: string
  kind: NoticeKind
  title: string
  summary: string
  sourceRef: string
  createdAt: string
  readAt: string | null
}

export interface NoticeList {
  items: NoticeItem[]
  nextCursor: string | null
}

export interface NoticeReadResult {
  id: string
  readAt: string
}

// Files & Coursework (files.module.ts, coursework.controller.ts)
export interface AssetReference {
  id: string
  purpose: FilePurpose
  mediaType: AllowedMediaType
  bytes: number
  validatedAt: string
  captureId?: string
  captureIssuedAt?: string
}

export interface PublishMaterialInput {
  title: string
  assetId: string
}

export interface PublishAssignmentInput {
  title: string
  instructions: string
  dueAt: string
  assetId?: string | null
}

export interface MaterialItem {
  id: string
  batchId: string
  title: string
  assetId: string
  publishedAt: string
}

export interface MaterialList {
  items: MaterialItem[]
  nextCursor: string | null
}

export interface AssignmentItem {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string
  dueAt: string
  submissionStatus?: SubmissionStatus
}

export interface AssignmentList {
  items: AssignmentItem[]
  nextCursor: string | null
}

export interface AssignmentDetail {
  id: string
  batchId: string
  title: string
  instructions: string
  assetId: string | null
  publishedAt: string | null
  dueAt: string
  submission?: {
    status: SubmissionStatus
    assetId: string | null
    submittedAt: string | null
    completedAt: string | null
  }
}

export interface SubmissionRecord {
  assignmentId: string
  enrollmentId: string
  studentId: string
  assetId: string
  status: 'SUBMITTED' | 'COMPLETED'
  submittedAt: string
  completedAt: string | null
  reviewerId: string | null
}

export interface StaffSubmissionItem extends SubmissionRecord {
  studentName: string | null
}

export interface StaffSubmissionList {
  items: StaffSubmissionItem[]
  nextCursor: string | null
  total: number
}

// Staff overview & missing reads (added by StaffOverviewModule, #5/#6)
export interface StaffBatchTeacherSummary {
  id: string
  name: string | null
}

export interface StaffBatchListItem extends BatchSummary {
  archivedAt: string | null
  activeStudentCount: number
  planCount: number
  plans: FeePlan[] | null
  teachers: StaffBatchTeacherSummary[]
}

export interface StaffBatchListResponse {
  items: StaffBatchListItem[]
  total: number
}

export type OverviewSessionState = 'SCHEDULED' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED'

export interface OverviewClassSession {
  sessionId: string
  batchId: string
  batchName: string
  classLevel: ClassLevel
  medium: Medium
  startsAt: string
  endsAt: string
  closesAt: string
  timeZone: string
  state: OverviewSessionState
  teacherName: string | null
  rescheduledAt: string | null
  closedAt: string | null
  cancelledAt: string | null
}

export interface OverviewAttendanceRatio {
  present: number
  eligible: number
  percent: number | null
}

export interface OverviewHomeworkRatio {
  completed: number
  eligible: number
  percent: number | null
}

export interface OverviewWeeklyTrend {
  weekStart: string
  label: string
  attendance: OverviewAttendanceRatio
  homework: OverviewHomeworkRatio
}

export interface SentAnnouncementItem {
  id: string
  title: string
  body: string
  createdAt: string
  authorName: string | null
  studentTargetCount: number
  batchTargetCount: number
}

export interface SentAnnouncementPage {
  items: SentAnnouncementItem[]
  nextCursor: string | null
  total: number
}

export interface StaffOverviewResponse {
  role: StaffRole
  staffName: string | null
  date: string
  timeZone: string
  period: {
    from: string
    until: string
  }
  counts: {
    activeStudentCount: number
    activeBatchCount: number
  }
  attendance: OverviewAttendanceRatio
  homework: OverviewHomeworkRatio
  upNext: OverviewClassSession | null
  todaysClasses: OverviewClassSession[]
  weeklyTrends: OverviewWeeklyTrend[]
  announcementsAvailable: boolean
  recentAnnouncements: SentAnnouncementItem[]
}

