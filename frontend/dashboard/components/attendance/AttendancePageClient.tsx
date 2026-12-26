'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateOnly, formatDateTime, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  AttendanceStatus,
  StaffBatchAttendance,
  StaffBatchListResponse,
  StaffBatchSessionAttendance,
} from '../../lib/types'
import {
  AccessDeniedState,
  ArrowRightIcon,
  Badge,
  BatchesIcon,
  Button,
  CalendarIcon,
  Card,
  ClockIcon,
  EmptyState,
  ErrorState,
  InfoIcon,
  Input,
  LoadingSkeleton,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../ui'
import {
  DEFAULT_TZ,
  formatTimeRange,
  isValidDateOnly,
  isValidUuid,
} from './date-helpers'
import './attendance.css'

function StudentStatusBadge({ status }: { status: AttendanceStatus }) {
  if (status === 'PRESENT') {
    return (
      <Badge tone="sage" dot>
        Present
      </Badge>
    )
  }
  if (status === 'ABSENT') {
    return (
      <Badge tone="error" dot>
        Absent
      </Badge>
    )
  }
  return (
    <Badge tone="neutral" dot>
      Unmarked
    </Badge>
  )
}

function SessionCard({
  session,
  timeZone,
}: {
  session: StaffBatchSessionAttendance
  timeZone: string
}) {
  const isCancelled = session.state === 'CANCELLED'

  if (isCancelled) {
    return (
      <article
        className="att-session-card att-session-card--cancelled"
        aria-label={`Cancelled session ${formatTimeRange(session.startsAt, session.endsAt, timeZone)}`}
      >
        <div className="att-session-header">
          <div>
            <div className="att-session-title-row">
              <span className="att-session-time">
                {formatTimeRange(session.startsAt, session.endsAt, timeZone)}
              </span>
              <Badge tone="amber" dot>
                Cancelled
              </Badge>
            </div>
            <div className="att-session-meta">
              <span>{timeZone}</span>
              {session.cancelledAt ? (
                <span>Cancelled on {formatDateTime(session.cancelledAt, timeZone)}</span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="att-cancelled-notice" role="note">
          <InfoIcon size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Cancelled classes are excluded from attendance totals and attendance rates. No student
            attendance rows are recorded for this session.
          </span>
          <span className="att-cancelled-zero">
            0 eligible · 0 present · 0 absent · 0 unmarked
          </span>
        </div>
      </article>
    )
  }

  return (
    <article
      className="att-session-card"
      aria-label={`Session ${formatTimeRange(session.startsAt, session.endsAt, timeZone)} (${session.state})`}
    >
      <div className="att-session-header">
        <div>
          <div className="att-session-title-row">
            <span className="att-session-time">
              {formatTimeRange(session.startsAt, session.endsAt, timeZone)}
            </span>
            {session.state === 'OPEN' ? (
              <Badge tone="blue" dot>
                Open
              </Badge>
            ) : (
              <Badge tone="neutral" dot>
                Closed
              </Badge>
            )}
          </div>
          <div className="att-session-meta">
            <span>{timeZone}</span>
            {session.state === 'CLOSED' && session.closedAt ? (
              <span>Closed at {formatDateTime(session.closedAt, timeZone)}</span>
            ) : (
              <span>Window closes at {formatDateTime(session.closesAt, timeZone)}</span>
            )}
          </div>
        </div>
      </div>

      <div className="att-session-counts">
        <div className="att-summary-grid" aria-label="Session attendance counts">
          <div className="att-stat-card">
            <span className="att-stat-label">Eligible</span>
            <span className="att-stat-value">{session.totals.eligible}</span>
            <span className="att-stat-sub">Enrolled at start</span>
          </div>
          <div className="att-stat-card att-stat-card--sage">
            <span className="att-stat-label">Present</span>
            <span className="att-stat-value">{session.totals.present}</span>
            <span className="att-stat-sub">Verified present</span>
          </div>
          <div className="att-stat-card att-stat-card--error">
            <span className="att-stat-label">Absent</span>
            <span className="att-stat-value">{session.totals.absent}</span>
            <span className="att-stat-sub">Recorded absent</span>
          </div>
          <div className="att-stat-card att-stat-card--neutral">
            <span className="att-stat-label">Unmarked</span>
            <span className="att-stat-value">{session.totals.unmarked}</span>
            <span className="att-stat-sub">Separate from absent</span>
          </div>
        </div>
      </div>

      {session.students.length === 0 ? (
        <EmptyState
          compact
          icon={<CalendarIcon size={20} />}
          title="No eligible students for this session"
          description="No students held an active enrollment when this class started."
        />
      ) : (
        <>
          <div className="att-desktop-table">
            <Table>
              <TableHead>
                <tr>
                  <TableHeaderCell>Student</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Recorded at</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {session.students.map(student => (
                  <TableRow key={student.enrollmentId} hoverable>
                    <TableCell>
                      <Link
                        href={`/students/${encodeURIComponent(student.studentId)}`}
                        className="att-student-link"
                      >
                        {student.name?.trim() ? (
                          student.name
                        ) : (
                          <span className="att-unnamed">Unnamed student</span>
                        )}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StudentStatusBadge status={student.status} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {student.recordedAt ? formatDateTime(student.recordedAt, timeZone) : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="att-mobile-list">
            {session.students.map(student => (
              <div key={student.enrollmentId} className="att-mobile-card">
                <div className="att-mobile-card-top">
                  <Link
                    href={`/students/${encodeURIComponent(student.studentId)}`}
                    className="att-student-link"
                  >
                    {student.name?.trim() ? (
                      student.name
                    ) : (
                      <span className="att-unnamed">Unnamed student</span>
                    )}
                  </Link>
                  <StudentStatusBadge status={student.status} />
                </div>
                <div className="att-mobile-card-meta">
                  <span>
                    Recorded:{' '}
                    {student.recordedAt ? formatDateTime(student.recordedAt, timeZone) : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </article>
  )
}

export function AttendancePageClient() {
  const { sessionScope, role } = useSession()
  const [urlReady, setUrlReady] = useState(false)
  const [selectedBatchId, setSelectedBatchId] = useState<string>('')
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [dateTouched, setDateTouched] = useState<boolean>(false)
  const [invalidBatchParam, setInvalidBatchParam] = useState<boolean>(false)

  // Read URL query params after mount without requiring useSearchParams Suspense boundary.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawBatchId = params.get('batchId')
    const rawDate = params.get('date')

    if (rawBatchId) {
      if (isValidUuid(rawBatchId)) {
        setSelectedBatchId(rawBatchId)
        setInvalidBatchParam(false)
      } else {
        setInvalidBatchParam(true)
      }
    }

    if (rawDate && isValidDateOnly(rawDate)) {
      setSelectedDate(rawDate)
      setDateTouched(true)
    }

    setUrlReady(true)
  }, [])

  const effectiveScope = sessionScope ?? { accountId: 'pending', role: role ?? 'TEACHER' }

  const batchesQuery = useQuery({
    queryKey: queryKeys.batches.list(effectiveScope, { includeArchived: true }),
    enabled: Boolean(sessionScope),
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchListResponse>('/staff/batches', {
        query: { includeArchived: true },
        signal,
      }),
  })

  const batches = batchesQuery.data?.items ?? []

  // Pick a sensible initial batch when URL didn't specify one.
  useEffect(() => {
    if (!urlReady || batchesQuery.isLoading) return
    if (invalidBatchParam) return
    if (!selectedBatchId && batches.length > 0) {
      const firstActive = batches.find(b => b.archivedAt === null) ?? batches[0]
      setSelectedBatchId(firstActive.id)
    }
  }, [urlReady, batchesQuery.isLoading, batches, selectedBatchId, invalidBatchParam])

  const activeBatch = useMemo(
    () => batches.find(b => b.id === selectedBatchId) ?? null,
    [batches, selectedBatchId],
  )

  const effectiveTimeZone = activeBatch?.timeZone ?? DEFAULT_TZ

  // Default date to today in the selected batch's own IANA time zone.
  useEffect(() => {
    if (!urlReady) return
    if (!dateTouched) {
      setSelectedDate(todayInTimeZone(effectiveTimeZone))
    }
  }, [urlReady, effectiveTimeZone, dateTouched])

  // Keep shareable URL query parameters in sync without polluting browser history stack.
  useEffect(() => {
    if (!urlReady || typeof window === 'undefined') return
    if (!selectedBatchId && !selectedDate) return
    const nextParams = new URLSearchParams(window.location.search)
    if (selectedBatchId && isValidUuid(selectedBatchId)) {
      nextParams.set('batchId', selectedBatchId)
    }
    if (selectedDate && isValidDateOnly(selectedDate)) {
      nextParams.set('date', selectedDate)
    }
    const qs = nextParams.toString()
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    window.history.replaceState(null, '', nextUrl)
  }, [urlReady, selectedBatchId, selectedDate])

  const canQueryAttendance = Boolean(
    sessionScope &&
      urlReady &&
      isValidUuid(selectedBatchId) &&
      isValidDateOnly(selectedDate),
  )

  const attendanceQuery = useQuery({
    queryKey: queryKeys.batches.attendance(
      effectiveScope,
      selectedBatchId || 'none',
      selectedDate || 'none',
    ),
    enabled: canQueryAttendance,
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchAttendance>(
        `/staff/batches/${encodeURIComponent(selectedBatchId)}/attendance`,
        {
          query: { date: selectedDate },
          signal,
        },
      ),
  })

  const batchOptions = useMemo(
    () =>
      batches.map(batch => ({
        value: batch.id,
        label: batch.archivedAt
          ? `${batch.name} · ${batch.classLevel} (Archived)`
          : `${batch.name} · ${batch.classLevel}`,
      })),
    [batches],
  )

  const handleBatchChange = (nextId: string) => {
    setInvalidBatchParam(false)
    setSelectedBatchId(nextId)
    if (!dateTouched) {
      const nextBatch = batches.find(b => b.id === nextId)
      setSelectedDate(todayInTimeZone(nextBatch?.timeZone ?? DEFAULT_TZ))
    }
  }

  const handleDateChange = (nextDate: string) => {
    setDateTouched(true)
    setSelectedDate(nextDate)
  }

  const handleJumpToday = () => {
    setDateTouched(true)
    setSelectedDate(todayInTimeZone(effectiveTimeZone))
  }

  const data = attendanceQuery.data
  const responseTimeZone = data?.timeZone ?? effectiveTimeZone
  const activeSessionsCount = data?.sessions.filter(s => s.state !== 'CANCELLED').length ?? 0
  const cancelledSessionsCount = data?.sessions.filter(s => s.state === 'CANCELLED').length ?? 0

  const error = attendanceQuery.error
  const isDenied = isApiError(error) && error.isForbidden
  const isNotFound = isApiError(error) && error.isNotFound

  return (
    <div className="att-page">
      <header className="att-header">
        <div className="att-header-copy">
          <h1 className="att-title">Attendance</h1>
          <p className="att-subtitle">
            Inspect daily class attendance records across your authorized batches.
          </p>
        </div>

        <div className="att-header-actions">
          {isValidUuid(selectedBatchId) ? (
            <Link
              href={`/batches/${encodeURIComponent(selectedBatchId)}?tab=timetable`}
              className="amb-btn amb-btn--secondary amb-btn--md"
            >
              <span>Open batch timetable</span>
              <ArrowRightIcon size={16} />
            </Link>
          ) : null}
        </div>
      </header>

      {batchesQuery.isLoading ? (
        <Card>
          <LoadingSkeleton lines={4} height={22} />
        </Card>
      ) : batchesQuery.isError ? (
        <Card>
          <ErrorState
            title="Unable to load authorized batches"
            description={
              isApiError(batchesQuery.error)
                ? batchesQuery.error.message
                : 'Check your connection and try again.'
            }
            onRetry={() => void batchesQuery.refetch()}
            retrying={batchesQuery.isFetching}
          />
        </Card>
      ) : batches.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BatchesIcon size={24} />}
            title="No batches available"
            description={
              role === 'TEACHER'
                ? 'You are not currently assigned to any batches. Contact an admin if you expect to see classes here.'
                : 'Create a batch first to start tracking scheduled class attendance.'
            }
            action={
              <Link href="/batches" className="amb-btn amb-btn--primary amb-btn--sm">
                Go to Batches
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <Card padding="md">
            <div className="att-controls-grid">
              <Select
                label="Batch"
                value={selectedBatchId}
                onChange={e => handleBatchChange(e.target.value)}
                options={batchOptions}
                placeholder="Select a batch"
              />
              <Input
                label="Date"
                type="date"
                value={selectedDate}
                onChange={e => handleDateChange(e.target.value)}
                helperText={
                  isValidDateOnly(selectedDate)
                    ? `${formatDateOnly(selectedDate, { weekday: 'short' })} · ${responseTimeZone}`
                    : 'Use YYYY-MM-DD'
                }
                error={selectedDate && !isValidDateOnly(selectedDate) ? 'Use YYYY-MM-DD' : null}
              />
              <div className="att-date-quick">
                <Button variant="secondary" onClick={handleJumpToday}>
                  Today
                </Button>
              </div>
            </div>

            <div className="att-tz-strip">
              <div className="att-tz-meta">
                <Badge tone="blue" size="sm">
                  <ClockIcon size={12} />
                  <span>Time zone: {responseTimeZone}</span>
                </Badge>
                {activeBatch?.archivedAt ? (
                  <Badge tone="amber" size="sm">
                    Archived batch
                  </Badge>
                ) : null}
                {isValidDateOnly(selectedDate) ? (
                  <span>
                    Showing sessions on <strong>{formatDateOnly(selectedDate, { weekday: 'short' })}</strong>
                  </span>
                ) : null}
              </div>
              <span className="att-readonly-note">
                Read-only view · No manual overrides or raw location data
              </span>
            </div>
          </Card>

          {invalidBatchParam ? (
            <Card>
              <ErrorState
                title="Invalid batch link"
                description="The batch ID in the URL is invalid. Pick an authorized batch from the selector above."
              />
            </Card>
          ) : !canQueryAttendance ? (
            <Card>
              <EmptyState
                compact
                icon={<CalendarIcon size={22} />}
                title="Select a batch and date"
                description="Choose a batch and calendar date to view attendance sessions."
              />
            </Card>
          ) : attendanceQuery.isLoading ? (
            <div className="att-session-list">
              <Card>
                <LoadingSkeleton lines={5} height={20} />
              </Card>
            </div>
          ) : isDenied ? (
            <Card>
              <AccessDeniedState
                title="Batch attendance access denied"
                description={
                  role === 'TEACHER'
                    ? 'You do not have an active teaching assignment for this batch.'
                    : 'You do not have permission to view attendance for this batch.'
                }
              />
            </Card>
          ) : isNotFound ? (
            <Card>
              <EmptyState
                icon={<CalendarIcon size={24} />}
                title="Batch not found"
                description="This batch could not be found or is no longer accessible."
                action={
                  <Link href="/batches" className="amb-btn amb-btn--secondary amb-btn--sm">
                    Browse batches
                  </Link>
                }
              />
            </Card>
          ) : attendanceQuery.isError ? (
            <Card>
              <ErrorState
                title="Unable to load attendance"
                description={
                  isApiError(error)
                    ? error.message
                    : 'Please check your connection and try again.'
                }
                onRetry={() => void attendanceQuery.refetch()}
                retrying={attendanceQuery.isFetching}
              />
            </Card>
          ) : data && data.sessions.length === 0 ? (
            <Card>
              <EmptyState
                icon={<CalendarIcon size={24} />}
                title="No classes scheduled on this date"
                description={`There are no sessions for ${data.batch.name} on ${formatDateOnly(data.date)} (${data.timeZone}).`}
                action={
                  <Link
                    href={`/batches/${encodeURIComponent(data.batch.id)}?tab=timetable`}
                    className="amb-btn amb-btn--secondary amb-btn--sm"
                  >
                    Open batch timetable
                  </Link>
                }
              />
            </Card>
          ) : data ? (
            <>
              <div className="att-legend-bar">
                <span>
                  <strong>{activeSessionsCount}</strong>{' '}
                  {activeSessionsCount === 1 ? 'active/closed session' : 'active/closed sessions'}
                  {cancelledSessionsCount > 0
                    ? ` · ${cancelledSessionsCount} cancelled (excluded from totals)`
                    : ''}
                </span>
                <span>
                  <strong>Unmarked</strong> is strictly separate from <strong>Absent</strong>.
                </span>
              </div>

              <div className="att-session-list">
                {data.sessions.map(session => (
                  <SessionCard
                    key={session.sessionId}
                    session={session}
                    timeZone={data.timeZone}
                  />
                ))}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
