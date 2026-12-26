'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate, formatDateOnly, formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  AttendanceStatus,
  StaffBatchListResponse,
  StaffRole,
  StudentAttendanceHistory,
} from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  Button,
  CalendarIcon,
  Card,
  EmptyState,
  ErrorState,
  InfoIcon,
  Input,
  LoadingSkeleton,
  Pagination,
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
  computeRatioPercent,
  formatExactPercent,
  formatTimeRange,
  isValidDateOnly,
  isValidUuid,
  localDateRangeToIsoBounds,
} from './date-helpers'
import './attendance.css'

export interface StudentAttendancePanelProps {
  studentId: string
  role: StaffRole
  initialBatchId?: string
}

const PAGE_LIMIT = 20

function AttendanceStatusBadge({ status }: { status: AttendanceStatus }) {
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

export function StudentAttendancePanel({
  studentId,
  role,
  initialBatchId,
}: StudentAttendancePanelProps) {
  const { sessionScope } = useSession()
  const safeInitialBatch = isValidUuid(initialBatchId) ? initialBatchId : ''

  const [batchId, setBatchId] = useState<string>(safeInitialBatch)
  const [fromDate, setFromDate] = useState<string>('')
  const [untilDate, setUntilDate] = useState<string>('')
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null])

  // Sync batch filter if parent changes initialBatchId or studentId.
  useEffect(() => {
    setBatchId(isValidUuid(initialBatchId) ? initialBatchId : '')
    setCursorStack([null])
  }, [studentId, initialBatchId])

  const validStudentId = isValidUuid(studentId)
  const effectiveScope = sessionScope ?? { accountId: 'pending', role }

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

  const batchTimeZoneMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const batch of batches) {
      map.set(batch.id, batch.timeZone)
    }
    return map
  }, [batches])

  const selectedBatch = useMemo(
    () => (batchId ? batches.find(b => b.id === batchId) ?? null : null),
    [batches, batchId],
  )

  const filterTimeZone = selectedBatch?.timeZone ?? DEFAULT_TZ

  const dateValidationError = useMemo(() => {
    if (fromDate && !isValidDateOnly(fromDate)) {
      return 'Enter a valid start date (YYYY-MM-DD).'
    }
    if (untilDate && !isValidDateOnly(untilDate)) {
      return 'Enter a valid end date (YYYY-MM-DD).'
    }
    if (fromDate && untilDate && fromDate > untilDate) {
      return 'Start date must be on or before end date.'
    }
    return null
  }, [fromDate, untilDate])

  // Convert local calendar dates to explicit ISO instants so batch & all-batch windows
  // never drift across UTC vs local timezone boundaries.
  const isoBounds = useMemo(() => {
    if (dateValidationError) return null
    if (fromDate && untilDate) {
      return localDateRangeToIsoBounds(fromDate, untilDate, filterTimeZone)
    }
    const fromIso = fromDate
      ? localDateRangeToIsoBounds(fromDate, fromDate, filterTimeZone)?.fromIso
      : undefined
    const untilIso = untilDate
      ? localDateRangeToIsoBounds(untilDate, untilDate, filterTimeZone)?.untilIso
      : undefined
    return { fromIso, untilIso }
  }, [fromDate, untilDate, filterTimeZone, dateValidationError])

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null

  const attendanceParams = useMemo(
    () => ({
      batchId: batchId || undefined,
      from: isoBounds?.fromIso,
      until: isoBounds?.untilIso,
      limit: PAGE_LIMIT,
      cursor: currentCursor,
    }),
    [batchId, isoBounds?.fromIso, isoBounds?.untilIso, currentCursor],
  )

  const attendanceQuery = useQuery({
    queryKey: queryKeys.students.attendance(effectiveScope, studentId, attendanceParams),
    enabled: Boolean(sessionScope && validStudentId && !dateValidationError),
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<StudentAttendanceHistory>(`/students/${encodeURIComponent(studentId)}/attendance`, {
        query: {
          batchId: attendanceParams.batchId,
          from: attendanceParams.from,
          until: attendanceParams.until,
          limit: attendanceParams.limit,
          cursor: attendanceParams.cursor,
        },
        signal,
      }),
  })

  const handleBatchChange = (nextBatchId: string) => {
    setBatchId(nextBatchId)
    setCursorStack([null])
  }

  const handleFromChange = (nextFrom: string) => {
    setFromDate(nextFrom)
    setCursorStack([null])
  }

  const handleUntilChange = (nextUntil: string) => {
    setUntilDate(nextUntil)
    setCursorStack([null])
  }

  const handleClearFilters = () => {
    setBatchId('')
    setFromDate('')
    setUntilDate('')
    setCursorStack([null])
  }

  const hasFilters = Boolean(batchId || fromDate || untilDate)

  const batchOptions = useMemo(
    () => [
      { value: '', label: 'All permitted batches' },
      ...batches.map(batch => ({
        value: batch.id,
        label: batch.archivedAt ? `${batch.name} (Archived)` : batch.name,
      })),
    ],
    [batches],
  )

  if (!validStudentId) {
    return (
      <Card>
        <ErrorState
          compact
          title="Invalid student reference"
          description="The selected student identifier is not valid."
        />
      </Card>
    )
  }

  const data = attendanceQuery.data
  const totals = data?.totals ?? null
  const ratePercent = totals ? computeRatioPercent(totals.present, totals.eligible) : null

  const error = attendanceQuery.error
  const isDenied = isApiError(error) && error.isForbidden
  const isNotFound = isApiError(error) && error.isNotFound

  return (
    <div className="att-panel">
      <Card padding="md">
        <div className="att-panel-filters">
          <Select
            label="Batch"
            value={batchId}
            onChange={e => handleBatchChange(e.target.value)}
            options={batchOptions}
            disabled={batchesQuery.isLoading}
          />
          <Input
            label="From date"
            type="date"
            value={fromDate}
            onChange={e => handleFromChange(e.target.value)}
            helperText={
              isValidDateOnly(fromDate)
                ? formatDateOnly(fromDate, { weekday: 'short' })
                : 'Optional start date'
            }
            error={fromDate && !isValidDateOnly(fromDate) ? 'Use YYYY-MM-DD' : null}
          />
          <Input
            label="Until date"
            type="date"
            value={untilDate}
            onChange={e => handleUntilChange(e.target.value)}
            helperText={
              isValidDateOnly(untilDate)
                ? formatDateOnly(untilDate, { weekday: 'short' })
                : 'Optional end date'
            }
            error={
              untilDate && !isValidDateOnly(untilDate)
                ? 'Use YYYY-MM-DD'
                : dateValidationError && isValidDateOnly(fromDate) && isValidDateOnly(untilDate)
                  ? dateValidationError
                  : null
            }
          />
          <div className="att-filter-action">
            <Button
              variant="secondary"
              onClick={handleClearFilters}
              disabled={!hasFilters}
            >
              Clear filters
            </Button>
          </div>
        </div>

        <div className="att-tz-strip">
          <div className="att-tz-meta">
            <Badge tone="outline" size="sm">
              Time zone: {filterTimeZone}
            </Badge>
            {fromDate || untilDate ? (
              <span>
                Filter window:{' '}
                {fromDate ? formatDateOnly(fromDate) : 'Earliest'} →{' '}
                {untilDate ? formatDateOnly(untilDate) : 'Latest'} (inclusive)
              </span>
            ) : (
              <span>Showing all eligible dates within active enrollment windows</span>
            )}
          </div>
          <span className="att-readonly-note">Read-only verified record</span>
        </div>
      </Card>

      {dateValidationError ? null : attendanceQuery.isLoading ? (
        <Card>
          <LoadingSkeleton lines={5} height={22} />
        </Card>
      ) : isDenied ? (
        <Card>
          <AccessDeniedState
            title="Attendance access denied"
            description={
              role === 'TEACHER'
                ? 'You can only view attendance history for students actively enrolled in your assigned batches.'
                : 'You do not have permission to view this attendance record.'
            }
          />
        </Card>
      ) : isNotFound ? (
        <Card>
          <EmptyState
            compact
            icon={<CalendarIcon size={22} />}
            title="Student record not found"
            description="No accessible student attendance record matches this selection."
          />
        </Card>
      ) : attendanceQuery.isError ? (
        <Card>
          <ErrorState
            compact
            title="Unable to load attendance history"
            description={
              isApiError(error)
                ? error.message
                : 'Please check your connection and try again.'
            }
            onRetry={() => void attendanceQuery.refetch()}
            retrying={attendanceQuery.isFetching}
          />
        </Card>
      ) : data && totals ? (
        <>
          <div
            className="att-summary-grid att-summary-grid--5"
            aria-label="Attendance summary totals"
          >
            <div className="att-stat-card">
              <span className="att-stat-label">Eligible</span>
              <span className="att-stat-value">{totals.eligible}</span>
              <span className="att-stat-sub">Non-cancelled sessions</span>
            </div>
            <div className="att-stat-card att-stat-card--sage">
              <span className="att-stat-label">Present</span>
              <span className="att-stat-value">{totals.present}</span>
              <span className="att-stat-sub">Verified present</span>
            </div>
            <div className="att-stat-card att-stat-card--error">
              <span className="att-stat-label">Absent</span>
              <span className="att-stat-value">{totals.absent}</span>
              <span className="att-stat-sub">Recorded absent</span>
            </div>
            <div className="att-stat-card att-stat-card--neutral">
              <span className="att-stat-label">Unmarked</span>
              <span className="att-stat-value">{totals.unmarked}</span>
              <span className="att-stat-sub">Not counted as absent</span>
            </div>
            <div className="att-stat-card att-stat-card--blue">
              <span className="att-stat-label">Attendance rate</span>
              <span
                className={
                  ratePercent === null
                    ? 'att-stat-value att-stat-value--unavailable'
                    : 'att-stat-value'
                }
              >
                {formatExactPercent(ratePercent)}
              </span>
              <span className="att-stat-sub">
                {totals.eligible === 0
                  ? 'No eligible classes'
                  : `${totals.present} / ${totals.eligible} present`}
              </span>
            </div>
          </div>

          <div className="att-divider-note" role="note">
            <InfoIcon size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Totals include all non-cancelled classes within the student&apos;s active enrollment
              window. Cancelled sessions are excluded, and <strong>Unmarked</strong> classes are
              tracked separately from <strong>Absent</strong>.
            </span>
          </div>

          <Card padding="none">
            {data.items.length === 0 ? (
              <EmptyState
                compact
                icon={<CalendarIcon size={22} />}
                title="No attendance sessions found"
                description={
                  hasFilters
                    ? 'No eligible non-cancelled classes matched the selected batch or date filters.'
                    : 'No eligible non-cancelled classes fall within this student’s active enrollment window yet.'
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="att-desktop-table">
                  <Table>
                    <TableHead>
                      <tr>
                        <TableHeaderCell>Session date &amp; time</TableHeaderCell>
                        <TableHeaderCell>Batch</TableHeaderCell>
                        <TableHeaderCell>Session</TableHeaderCell>
                        <TableHeaderCell>Status</TableHeaderCell>
                        <TableHeaderCell>Recorded at</TableHeaderCell>
                      </tr>
                    </TableHead>
                    <TableBody>
                      {data.items.map(item => {
                        const rowTz = batchTimeZoneMap.get(item.batchId) ?? filterTimeZone
                        return (
                          <TableRow key={item.sessionId} hoverable>
                            <TableCell className="tabular-nums">
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {formatDate(item.startsAt, rowTz, { weekday: 'short' })}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                {formatTimeRange(item.startsAt, item.endsAt, rowTz)} ({rowTz})
                              </div>
                            </TableCell>
                            <TableCell>
                              <Link
                                href={`/batches/${encodeURIComponent(item.batchId)}?tab=timetable`}
                                className="att-student-link"
                              >
                                {item.batchName}
                              </Link>
                            </TableCell>
                            <TableCell>
                              {item.closedAt ? (
                                <Badge tone="neutral" size="sm">
                                  Closed
                                </Badge>
                              ) : (
                                <Badge tone="blue" size="sm">
                                  Open
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <AttendanceStatusBadge status={item.status} />
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {item.recordedAt ? formatDateTime(item.recordedAt, rowTz) : '—'}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="att-mobile-list">
                  {data.items.map(item => {
                    const rowTz = batchTimeZoneMap.get(item.batchId) ?? filterTimeZone
                    return (
                      <div key={item.sessionId} className="att-mobile-card">
                        <div className="att-mobile-card-top">
                          <Link
                            href={`/batches/${encodeURIComponent(item.batchId)}?tab=timetable`}
                            className="att-student-link"
                          >
                            {item.batchName}
                          </Link>
                          <AttendanceStatusBadge status={item.status} />
                        </div>
                        <div className="att-mobile-card-meta">
                          <span>
                            {formatDate(item.startsAt, rowTz, { weekday: 'short' })} ·{' '}
                            {formatTimeRange(item.startsAt, item.endsAt, rowTz)}
                          </span>
                          <span>
                            {item.closedAt ? 'Closed session' : 'Open session'} · Recorded:{' '}
                            {item.recordedAt ? formatDateTime(item.recordedAt, rowTz) : '—'}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <Pagination
                  total={totals.eligible}
                  currentCount={data.items.length}
                  page={cursorStack.length}
                  hasPrevious={cursorStack.length > 1}
                  hasNext={Boolean(data.nextCursor)}
                  loading={attendanceQuery.isFetching}
                  itemLabel="sessions"
                  onPrevious={() => {
                    setCursorStack(prev => (prev.length > 1 ? prev.slice(0, -1) : prev))
                  }}
                  onNext={() => {
                    if (data.nextCursor) {
                      setCursorStack(prev => [...prev, data.nextCursor])
                    }
                  }}
                />
              </>
            )}
          </Card>
        </>
      ) : null}
    </div>
  )
}
