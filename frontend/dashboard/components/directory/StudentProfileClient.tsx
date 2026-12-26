'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate, formatDateOnly, formatDateTime, formatInitials } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession, useSessionScope } from '../../lib/session'
import type { StaffRole, StaffStudentProfile } from '../../lib/types'
import { StudentAttendancePanel } from '../attendance/StudentAttendancePanel'
import { StudentProgressPanel } from '../progress/StudentProgressPanel'
import {
  AccessDeniedState,
  ArrowLeftIcon,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InfoIcon,
  LoadingSkeleton,
  StudentsIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tabs,
} from '../ui'
import {
  formatGuardianRelation,
  formatMedium,
  getEnrollmentStatusMeta,
} from './status'
import './directory.css'

type ProfileTab = 'profile' | 'attendance' | 'progress'

function isProfileTab(value: string): value is ProfileTab {
  return value === 'profile' || value === 'attendance' || value === 'progress'
}

export interface StudentProfileClientProps {
  studentId: string
}

export function StudentProfileClient({ studentId }: StudentProfileClientProps) {
  const { role } = useSession()
  const scope = useSessionScope()
  const effectiveRole: StaffRole = role ?? scope.role
  const isAdmin = effectiveRole === 'ADMIN'

  const [activeTab, setActiveTab] = useState<ProfileTab>('profile')

  // Hydrate initial tab from ?tab= query param without Suspense requirements.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const rawTab = (params.get('tab') ?? '').trim().toLowerCase()
    if (isProfileTab(rawTab)) {
      setActiveTab(rawTab)
    }
  }, [])

  function handleTabChange(nextId: string) {
    if (!isProfileTab(nextId)) return
    setActiveTab(nextId)
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (nextId === 'profile') {
      params.delete('tab')
    } else {
      params.set('tab', nextId)
    }
    const qs = params.toString()
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    window.history.replaceState(null, '', target)
  }

  const profileQuery = useQuery({
    queryKey: queryKeys.students.detail(scope, studentId),
    queryFn: ({ signal }) =>
      apiRequest<StaffStudentProfile>(`/staff/students/${encodeURIComponent(studentId)}`, {
        signal,
      }),
    enabled: Boolean(studentId),
  })

  const profile = profileQuery.data
  const displayName = profile?.name?.trim() || 'Student profile'
  const statusMeta = profile ? getEnrollmentStatusMeta(profile.enrollmentStatus) : null

  return (
    <div className="amb-stack">
      <div className="amb-profile-topbar">
        <Link href="/students" className="amb-profile-back">
          <ArrowLeftIcon size={16} />
          <span>Back to students</span>
        </Link>
      </div>

      {profileQuery.isLoading ? (
        <Card padding="lg">
          <LoadingSkeleton lines={6} height={22} />
        </Card>
      ) : profileQuery.isError ? (
        <Card padding="md">
          {isApiError(profileQuery.error) && profileQuery.error.isForbidden ? (
            <AccessDeniedState
              title="Student access denied"
              description="You do not have permission to view this student profile."
              action={
                <Link href="/students" className="amb-btn amb-btn--secondary amb-btn--sm">
                  Back to students
                </Link>
              }
            />
          ) : isApiError(profileQuery.error) && profileQuery.error.isNotFound ? (
            <EmptyState
              icon={<StudentsIcon size={22} />}
              title="Student not found"
              description={
                isAdmin
                  ? 'This student record does not exist or could not be loaded.'
                  : 'This student does not exist or is not actively enrolled in any of your assigned batches.'
              }
              action={
                <Link href="/students" className="amb-btn amb-btn--secondary amb-btn--sm">
                  Back to students
                </Link>
              }
            />
          ) : (
            <ErrorState
              title="Unable to load student profile"
              description={
                isApiError(profileQuery.error)
                  ? profileQuery.error.message
                  : 'Please check your connection and try again.'
              }
              onRetry={() => void profileQuery.refetch()}
              retrying={profileQuery.isFetching}
            />
          )}
        </Card>
      ) : profile ? (
        <>
          <Card padding="lg">
            <div className="amb-profile-hero">
              <div className="amb-profile-identity">
                <span className="amb-dir-avatar amb-dir-avatar--lg" aria-hidden="true">
                  {formatInitials(displayName, 'S')}
                </span>
                <div style={{ minWidth: 0 }}>
                  <h1 className="amb-profile-name">{displayName}</h1>
                  <div className="amb-profile-badges">
                    <Badge tone="neutral" size="sm">
                      {profile.classLevel}
                    </Badge>
                    {statusMeta ? (
                      <Badge tone={statusMeta.tone} size="sm" dot title={statusMeta.description}>
                        {statusMeta.label}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="amb-profile-meta-line">
                    <span className="tabular-nums">
                      Registered {formatDate(profile.registeredAt)}
                    </span>
                    {profile.currentBatch ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <Link
                          href={`/batches/${encodeURIComponent(profile.currentBatch.id)}`}
                          className="amb-dir-batch-link"
                        >
                          {profile.currentBatch.name}
                        </Link>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="amb-dir-quick-links">
                <Link
                  href={
                    profile.currentBatch
                      ? `/progress?studentId=${encodeURIComponent(profile.id)}&batchId=${encodeURIComponent(profile.currentBatch.id)}`
                      : `/progress?studentId=${encodeURIComponent(profile.id)}`
                  }
                  className="amb-btn amb-btn--secondary amb-btn--sm"
                >
                  Open progress view
                </Link>
              </div>
            </div>
          </Card>

          <Tabs
            ariaLabel="Student profile sections"
            activeId={activeTab}
            onChange={handleTabChange}
            items={[
              { id: 'profile', label: 'Profile' },
              { id: 'attendance', label: 'Attendance' },
              { id: 'progress', label: 'Progress' },
            ]}
          >
            {activeTab === 'profile' ? (
              <div className="amb-stack">
                <div
                  className={
                    profile.guardians.length > 0
                      ? 'amb-profile-grid'
                      : 'amb-profile-grid amb-profile-grid--single'
                  }
                >
                  <Card padding="md">
                    <CardHeader
                      title="Student summary"
                      subtitle="Read-only record scoped to your staff permissions."
                    />
                    <dl className="amb-dl">
                      <div className="amb-dl-item">
                        <dt className="amb-dl-term">Full name</dt>
                        <dd className="amb-dl-desc">{displayName}</dd>
                      </div>
                      <div className="amb-dl-item">
                        <dt className="amb-dl-term">Class level</dt>
                        <dd className="amb-dl-desc">{profile.classLevel}</dd>
                      </div>
                      <div className="amb-dl-item">
                        <dt className="amb-dl-term">Registered on</dt>
                        <dd className="amb-dl-desc tabular-nums">
                          {formatDate(profile.registeredAt)}
                        </dd>
                      </div>
                      <div className="amb-dl-item">
                        <dt className="amb-dl-term">Current batch</dt>
                        <dd className="amb-dl-desc">
                          {profile.currentBatch ? (
                            <Link
                              href={`/batches/${encodeURIComponent(profile.currentBatch.id)}`}
                              className="amb-dir-batch-link"
                            >
                              {profile.currentBatch.name}
                            </Link>
                          ) : (
                            <span className="amb-dir-muted">No batch in scope</span>
                          )}
                        </dd>
                      </div>
                      {profile.fatherName?.trim() ? (
                        <div className="amb-dl-item">
                          <dt className="amb-dl-term">Father&apos;s name</dt>
                          <dd className="amb-dl-desc">{profile.fatherName.trim()}</dd>
                        </div>
                      ) : null}
                      {isAdmin && profile.email?.trim() ? (
                        <div className="amb-dl-item">
                          <dt className="amb-dl-term">Email</dt>
                          <dd className="amb-dl-desc">{profile.email.trim()}</dd>
                        </div>
                      ) : null}
                      {isAdmin && profile.dateOfBirth ? (
                        <div className="amb-dl-item">
                          <dt className="amb-dl-term">Date of birth</dt>
                          <dd className="amb-dl-desc tabular-nums">
                            {formatDateOnly(profile.dateOfBirth)}
                          </dd>
                        </div>
                      ) : null}
                      {isAdmin && profile.schoolName?.trim() ? (
                        <div className="amb-dl-item">
                          <dt className="amb-dl-term">School</dt>
                          <dd className="amb-dl-desc">{profile.schoolName.trim()}</dd>
                        </div>
                      ) : null}
                      {isAdmin && profile.proposedGuardianName?.trim() ? (
                        <div className="amb-dl-item">
                          <dt className="amb-dl-term">Proposed guardian name</dt>
                          <dd className="amb-dl-desc">{profile.proposedGuardianName.trim()}</dd>
                        </div>
                      ) : null}
                    </dl>
                  </Card>

                  {profile.guardians.length > 0 ? (
                    <Card padding="md">
                      <CardHeader
                        title="Verified linked guardians"
                        subtitle={`${profile.guardians.length} verified ${profile.guardians.length === 1 ? 'link' : 'links'}`}
                      />
                      <div className="amb-guardian-list">
                        {profile.guardians.map(guardian => {
                          const guardianName = guardian.name?.trim() || 'Unnamed guardian'
                          return (
                            <div key={guardian.id} className="amb-guardian-item">
                              <div style={{ minWidth: 0 }}>
                                <div className="amb-guardian-name">{guardianName}</div>
                                {isAdmin && guardian.email?.trim() ? (
                                  <div className="amb-guardian-email">{guardian.email.trim()}</div>
                                ) : null}
                              </div>
                              <Badge tone="blue" size="sm">
                                {formatGuardianRelation(guardian.relation)}
                              </Badge>
                            </div>
                          )
                        })}
                      </div>
                    </Card>
                  ) : null}
                </div>

                <Card padding="none" className="amb-dir-card-flush">
                  <div style={{ padding: '20px 22px 14px' }}>
                    <CardHeader
                      title="Enrollment history"
                      subtitle="Batch selections and membership periods returned for your role."
                      className="amb-dir-history-head"
                    />
                    <div className="amb-dir-note amb-dir-note--info">
                      <span className="amb-dir-note-icon" aria-hidden="true">
                        <InfoIcon size={16} />
                      </span>
                      <span>
                        <strong>How to read dates:</strong> Active membership depends on{' '}
                        <code>startsAt</code> and <code>endsAt</code>. A <code>closedAt</code>{' '}
                        timestamp marks when the batch choice closed — it does <strong>not</strong>{' '}
                        end an active enrollment. <em>Pending</em> choices are never counted as
                        enrolled.
                      </span>
                    </div>
                  </div>

                  {profile.enrollments.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<StudentsIcon size={20} />}
                      title="No enrollment records"
                      description="This student is registered with no batch enrollment records in scope."
                    />
                  ) : (
                    <>
                      <div className="amb-dir-desktop-table">
                        <Table aria-label="Student enrollment history">
                          <TableHead>
                            <TableRow>
                              <TableHeaderCell>Batch</TableHeaderCell>
                              <TableHeaderCell>Status</TableHeaderCell>
                              <TableHeaderCell>Selected at</TableHeaderCell>
                              <TableHeaderCell>Starts at</TableHeaderCell>
                              <TableHeaderCell>Ends at</TableHeaderCell>
                              <TableHeaderCell>Choice closed at</TableHeaderCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {profile.enrollments.map(enrollment => {
                              const eStatus = getEnrollmentStatusMeta(enrollment.status)
                              const tz = enrollment.batch.timeZone
                              return (
                                <TableRow key={enrollment.id} hoverable>
                                  <TableCell>
                                    <div className="amb-dir-student-copy">
                                      <Link
                                        href={`/batches/${encodeURIComponent(enrollment.batch.id)}`}
                                        className="amb-dir-batch-link"
                                      >
                                        {enrollment.batch.name}
                                      </Link>
                                      <span className="amb-dir-cell-sub">
                                        {enrollment.batch.classLevel} ·{' '}
                                        {formatMedium(enrollment.batch.medium)}
                                      </span>
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      tone={eStatus.tone}
                                      size="sm"
                                      dot
                                      title={eStatus.description}
                                    >
                                      {eStatus.label}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="tabular-nums">
                                    {formatDateTime(enrollment.selectedAt, tz)}
                                  </TableCell>
                                  <TableCell className="tabular-nums">
                                    {enrollment.startsAt
                                      ? formatDateTime(enrollment.startsAt, tz)
                                      : '—'}
                                  </TableCell>
                                  <TableCell className="tabular-nums">
                                    {enrollment.endsAt
                                      ? formatDateTime(enrollment.endsAt, tz)
                                      : enrollment.startsAt
                                        ? 'Ongoing'
                                        : '—'}
                                  </TableCell>
                                  <TableCell className="tabular-nums">
                                    {enrollment.closedAt ? (
                                      <div className="amb-dir-student-copy">
                                        <span>{formatDateTime(enrollment.closedAt, tz)}</span>
                                        {enrollment.status === 'ACTIVE' ? (
                                          <span className="amb-dir-cell-sub">
                                            Choice closed; still active
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : (
                                      <span className="amb-dir-muted">—</span>
                                    )}
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                      </div>

                      <div className="amb-dir-mobile-list" aria-label="Student enrollment history">
                        {profile.enrollments.map(enrollment => {
                          const eStatus = getEnrollmentStatusMeta(enrollment.status)
                          const tz = enrollment.batch.timeZone
                          return (
                            <article key={enrollment.id} className="amb-dir-mobile-card">
                              <div className="amb-dir-mobile-card-head">
                                <div className="amb-dir-student-copy">
                                  <Link
                                    href={`/batches/${encodeURIComponent(enrollment.batch.id)}`}
                                    className="amb-dir-batch-link"
                                  >
                                    {enrollment.batch.name}
                                  </Link>
                                  <span className="amb-dir-cell-sub">
                                    {enrollment.batch.classLevel} ·{' '}
                                    {formatMedium(enrollment.batch.medium)}
                                  </span>
                                </div>
                                <Badge tone={eStatus.tone} size="sm" dot title={eStatus.description}>
                                  {eStatus.label}
                                </Badge>
                              </div>
                              <div className="amb-dir-mobile-meta">
                                <div className="amb-dir-mobile-meta-item">
                                  <span className="amb-dir-mobile-meta-label">Selected at</span>
                                  <span className="amb-dir-mobile-meta-value tabular-nums">
                                    {formatDateTime(enrollment.selectedAt, tz)}
                                  </span>
                                </div>
                                <div className="amb-dir-mobile-meta-item">
                                  <span className="amb-dir-mobile-meta-label">Starts at</span>
                                  <span className="amb-dir-mobile-meta-value tabular-nums">
                                    {enrollment.startsAt
                                      ? formatDateTime(enrollment.startsAt, tz)
                                      : '—'}
                                  </span>
                                </div>
                                <div className="amb-dir-mobile-meta-item">
                                  <span className="amb-dir-mobile-meta-label">Ends at</span>
                                  <span className="amb-dir-mobile-meta-value tabular-nums">
                                    {enrollment.endsAt
                                      ? formatDateTime(enrollment.endsAt, tz)
                                      : enrollment.startsAt
                                        ? 'Ongoing'
                                        : '—'}
                                  </span>
                                </div>
                                <div className="amb-dir-mobile-meta-item">
                                  <span className="amb-dir-mobile-meta-label">Choice closed at</span>
                                  <span className="amb-dir-mobile-meta-value tabular-nums">
                                    {enrollment.closedAt ? (
                                      <>
                                        {formatDateTime(enrollment.closedAt, tz)}
                                        {enrollment.status === 'ACTIVE' ? (
                                          <span
                                            className="amb-dir-cell-sub"
                                            style={{ display: 'block' }}
                                          >
                                            Choice closed; still active
                                          </span>
                                        ) : null}
                                      </>
                                    ) : (
                                      '—'
                                    )}
                                  </span>
                                </div>
                              </div>
                            </article>
                          )
                        })}
                      </div>
                    </>
                  )}
                </Card>
              </div>
            ) : activeTab === 'attendance' ? (
              <StudentAttendancePanel studentId={profile.id} role={effectiveRole} />
            ) : (
              <StudentProgressPanel studentId={profile.id} role={effectiveRole} />
            )}
          </Tabs>
        </>
      ) : null}
    </div>
  )
}
