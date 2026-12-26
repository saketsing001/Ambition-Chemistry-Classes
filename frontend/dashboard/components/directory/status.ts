import type { BadgeTone } from '../ui/Badge'
import type {
  ClassLevel,
  EnrollmentStatus,
  GuardianRelation,
  Medium,
  StaffRole,
} from '../../lib/types'

export const CLASS_LEVEL_OPTIONS: ReadonlyArray<{ value: ClassLevel; label: string }> = [
  { value: '11th', label: 'Class 11' },
  { value: '12th', label: 'Class 12' },
  { value: 'Dropper', label: 'Dropper' },
]

export const ALL_ENROLLMENT_STATUS_OPTIONS: ReadonlyArray<{
  value: EnrollmentStatus
  label: string
}> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'REGISTERED', label: 'Registered' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
]

export const TEACHER_ENROLLMENT_STATUS_OPTIONS: ReadonlyArray<{
  value: EnrollmentStatus
  label: string
}> = [{ value: 'ACTIVE', label: 'Active' }]

export const PAGE_SIZE_OPTIONS = [
  { value: '10', label: '10 / page' },
  { value: '25', label: '25 / page' },
  { value: '50', label: '50 / page' },
]

export function getStatusOptionsForRole(role: StaffRole) {
  return role === 'ADMIN' ? ALL_ENROLLMENT_STATUS_OPTIONS : TEACHER_ENROLLMENT_STATUS_OPTIONS
}

export function getEnrollmentStatusMeta(status: EnrollmentStatus): {
  label: string
  tone: BadgeTone
  description: string
} {
  switch (status) {
    case 'ACTIVE':
      return {
        label: 'Active',
        tone: 'sage',
        description: 'Currently enrolled based on startsAt and endsAt membership dates.',
      }
    case 'UPCOMING':
      return {
        label: 'Upcoming',
        tone: 'blue',
        description: 'Scheduled to start in the future; not yet counted in active roster.',
      }
    case 'PENDING':
      return {
        label: 'Pending',
        tone: 'amber',
        description: 'Pending choice awaiting confirmation. Never counted as enrolled.',
      }
    case 'REGISTERED':
      return {
        label: 'Registered',
        tone: 'neutral',
        description: 'Student account registered with no batch enrollment records in scope.',
      }
    case 'EXPIRED':
      return {
        label: 'Expired',
        tone: 'outline',
        description: 'Past membership end date (endsAt).',
      }
    case 'WITHDRAWN':
      return {
        label: 'Withdrawn',
        tone: 'error',
        description: 'Choice closed before membership started.',
      }
  }
}

export function formatMedium(medium: Medium): string {
  return medium === 'HINDI' ? 'Hindi medium' : 'English medium'
}

export function formatGuardianRelation(relation: GuardianRelation): string {
  switch (relation) {
    case 'FATHER':
      return 'Father'
    case 'MOTHER':
      return 'Mother'
    case 'OTHER':
      return 'Guardian'
    default:
      return 'Unspecified'
  }
}

export function isEnrollmentStatus(value: string): value is EnrollmentStatus {
  return (
    value === 'REGISTERED' ||
    value === 'PENDING' ||
    value === 'WITHDRAWN' ||
    value === 'UPCOMING' ||
    value === 'ACTIVE' ||
    value === 'EXPIRED'
  )
}

export function isClassLevel(value: string): value is ClassLevel {
  return value === '11th' || value === '12th' || value === 'Dropper'
}

export function getSearchPlaceholder(role: StaffRole): string {
  return role === 'ADMIN'
    ? 'Search name, email or mobile...'
    : 'Search student name...'
}

export function getSearchHelperText(role: StaffRole): string {
  return role === 'ADMIN'
    ? 'Name, email, or full E.164 mobile (+91...)'
    : 'Searches active students in your assigned batches'
}
