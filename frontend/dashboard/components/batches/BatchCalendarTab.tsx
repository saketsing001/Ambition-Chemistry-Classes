'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateOnly, formatTime, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type { StaffBatchListItem, StaffSession, StaffSessionList } from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  Button,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  PlusIcon,
} from '../ui'
import { BulkScheduleModal, type RepeatClass } from './BulkScheduleModal'
import { CancelSessionDialog, RescheduleSessionModal } from './SessionActionModal'
import { SingleSessionModal } from './SingleSessionModal'
import {
  buildMonthGridCells,
  formatMonthHeading,
  getMonthKeyFromDate,
  getSessionVisualStatus,
  getStaffBatchErrorText,
  shiftMonthKey,
  sortSessionsChronologically,
  utcIsoToLocalDateStr,
  WEEKDAY_ORDER,
  WEEKDAY_SHORT,
  type SessionVisualStatus,
} from './schedule-helpers'

export interface BatchCalendarTabProps {
  batch: StaffBatchListItem
}

function statusBadge(status: SessionVisualStatus) {
  switch (status) {
    case 'cancelled':
      return { tone: 'error' as const, label: 'Cancelled' }
    case 'closed':
      return { tone: 'sage' as const, label: 'Closed' }
    case 'rescheduled':
      return { tone: 'amber' as const, label: 'Rescheduled' }
    default:
      return { tone: 'blue' as const, label: 'Scheduled' }
  }
}

export function BatchCalendarTab({ batch }: BatchCalendarTabProps) {
  const scope = useSessionScope()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const requestedSessionId = searchParams.get('sessionId')
  const autoOpenedSessionRef = useRef<string | null>(null)
  const todayLocal = todayInTimeZone(batch.timeZone)
  const initialMonth = useMemo(() => {
    const requestedMonth = searchParams.get('month')
    if (requestedMonth && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(requestedMonth)) return requestedMonth
    const todayMonth = getMonthKeyFromDate(todayLocal)
    const startMonth = getMonthKeyFromDate(batch.startsOn)
    if (todayLocal < batch.startsOn) return startMonth || todayMonth
    if (batch.endsOn && todayLocal > batch.endsOn) return getMonthKeyFromDate(batch.endsOn) || todayMonth
    return todayMonth || startMonth
  }, [todayLocal, batch.startsOn, batch.endsOn, searchParams])

  const [monthKey, setMonthKey] = useState(initialMonth)
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar')
  const [includeCancelled, setIncludeCancelled] = useState(true)

  const [bulkOpen, setBulkOpen] = useState(false)
  const [repeatClass, setRepeatClass] = useState<RepeatClass | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [addInitialDate, setAddInitialDate] = useState<string | null>(null)
  const [selectedSession, setSelectedSession] = useState<StaffSession | null>(null)
  const [rescheduleTarget, setRescheduleTarget] = useState<StaffSession | null>(null)
  const [cancelTarget, setCancelTarget] = useState<StaffSession | null>(null)

  const gridCells = useMemo(() => buildMonthGridCells(monthKey), [monthKey])
  const rangeFrom = gridCells[0]?.dateStr ?? `${monthKey}-01`
  const rangeUntil = gridCells[gridCells.length - 1]?.dateStr ?? `${monthKey}-28`

  const sessionsQuery = useQuery({
    queryKey: queryKeys.batches.sessions(scope, batch.id, {
      from: rangeFrom,
      until: rangeUntil,
      includeCancelled,
    }),
    queryFn: ({ signal }) =>
      apiRequest<StaffSessionList>(`/staff/batches/${encodeURIComponent(batch.id)}/sessions`, {
        query: {
          from: rangeFrom,
          until: rangeUntil,
          includeCancelled: includeCancelled ? 'true' : 'false',
        },
        signal,
      }),
  })

  const teacherNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const t of batch.teachers ?? []) {
      map.set(t.id, t.name?.trim() || 'Assigned teacher')
    }
    return map
  }, [batch.teachers])

  const allSessions = useMemo(
    () => sortSessionsChronologically(sessionsQuery.data?.items ?? []),
    [sessionsQuery.data?.items],
  )

  useEffect(() => {
    if (!requestedSessionId || autoOpenedSessionRef.current === requestedSessionId) return
    const target = allSessions.find(s => s.id === requestedSessionId)
    if (!target) return
    autoOpenedSessionRef.current = requestedSessionId
    setSelectedSession(target)
    const nextParams = new URLSearchParams(searchParams.toString())
    nextParams.delete('sessionId')
    const qs = nextParams.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [requestedSessionId, allSessions, searchParams, pathname, router])

  const sessionsByLocalDate = useMemo(() => {
    const map = new Map<string, StaffSession[]>()
    for (const session of allSessions) {
      const localDate = utcIsoToLocalDateStr(session.startsAt, batch.timeZone)
      const existing = map.get(localDate) ?? []
      existing.push(session)
      map.set(localDate, existing)
    }
    return map
  }, [allSessions, batch.timeZone])

  const monthOnlySessions = useMemo(
    () =>
      allSessions.filter(s => {
        const localDate = utcIsoToLocalDateStr(s.startsAt, batch.timeZone)
        return localDate.startsWith(`${monthKey}-`)
      }),
    [allSessions, batch.timeZone, monthKey],
  )

  const isArchived = batch.archivedAt !== null

  function openAddForDate(dateStr?: string) {
    const visibleDate = todayLocal.startsWith(monthKey) ? todayLocal : monthKey + '-01'
    setAddInitialDate(dateStr ?? visibleDate)
    setAddOpen(true)
  }

  function openRange(draft: RepeatClass | null = null) {
    setAddOpen(false)
    setRescheduleTarget(null)
    setRepeatClass(draft)
    setBulkOpen(true)
  }

  function resolveTeacherLabel(teacherId: string | null): string | null {
    if (!teacherId) return null
    return teacherNameById.get(teacherId) ?? 'Assigned teacher'
  }

  function canMutateSession(session: StaffSession): boolean {
    return !isArchived && session.closedAt === null && session.cancelledAt === null && !session.hasAttendance
  }

  if (sessionsQuery.isError) {
    if (isApiError(sessionsQuery.error) && (sessionsQuery.error.isForbidden || sessionsQuery.error.isNotFound)) {
      return (
        <AccessDeniedState
          title="Timetable unavailable"
          description={getStaffBatchErrorText(
            sessionsQuery.error,
            'You do not have access to view sessions for this batch.',
          )}
        />
      )
    }
  }

  return (
    <div>
      {isArchived ? (
        <div className="amb-notice amb-notice--amber" style={{ marginBottom: 16 }}>
          <span>
            This batch is archived. Existing schedule history stays visible, but new classes cannot
            be generated, added, or modified until an admin restores the batch.
          </span>
        </div>
      ) : null}

      <div className="amb-cal-toolbar">
        <div className="amb-cal-nav">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMonthKey(prev => shiftMonthKey(prev, -1))}
            aria-label="Previous month"
            leftIcon={<ChevronLeftIcon size={15} />}
          >
            Prev
          </Button>
          <div className="amb-cal-month-title" aria-live="polite">
            {formatMonthHeading(monthKey)}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMonthKey(prev => shiftMonthKey(prev, 1))}
            aria-label="Next month"
            rightIcon={<ChevronRightIcon size={15} />}
          >
            Next
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMonthKey(getMonthKeyFromDate(todayLocal))}
          >
            Today
          </Button>
        </div>

        <div className="amb-cal-actions">
          <label className="amb-batch-filter-toggle" style={{ minHeight: 36, fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={includeCancelled}
              onChange={e => setIncludeCancelled(e.target.checked)}
            />
            Show cancelled
          </label>

          <div className="amb-segmented" role="group" aria-label="Timetable view mode">
            <button
              type="button"
              className="amb-segmented-btn"
              aria-pressed={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
            >
              Calendar
            </button>
            <button
              type="button"
              className="amb-segmented-btn"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
            >
              List
            </button>
          </div>

          {!isArchived ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={14} />}
                onClick={() => openAddForDate()}
              >
                Add class
              </Button>
              <Button
                size="sm"
                leftIcon={<CalendarIcon size={14} />}
                onClick={() => openRange()}
              >
                Schedule date range
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="amb-cal-legend">
        <span className="amb-cal-legend-item">
          <span className="amb-cal-dot amb-cal-dot--scheduled" aria-hidden="true" />
          Scheduled
        </span>
        <span className="amb-cal-legend-item">
          <span className="amb-cal-dot amb-cal-dot--rescheduled" aria-hidden="true" />
          Rescheduled
        </span>
        <span className="amb-cal-legend-item">
          <span className="amb-cal-dot amb-cal-dot--closed" aria-hidden="true" />
          Closed
        </span>
        {includeCancelled ? (
          <span className="amb-cal-legend-item">
            <span className="amb-cal-dot amb-cal-dot--cancelled" aria-hidden="true" />
            Cancelled
          </span>
        ) : null}
        <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 600 }}>
          Times shown in {batch.timeZone}
        </span>
      </div>

      {sessionsQuery.isLoading ? (
        <div className="amb-card amb-card--padded-md">
          <LoadingSkeleton lines={8} height={28} />
        </div>
      ) : sessionsQuery.isError ? (
        <div className="amb-card amb-card--padded-md">
          <ErrorState
            title="Unable to load timetable"
            description={getStaffBatchErrorText(
              sessionsQuery.error,
              'Could not load scheduled classes for this month.',
            )}
            onRetry={() => void sessionsQuery.refetch()}
            retrying={sessionsQuery.isFetching}
          />
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="amb-cal-scroll">
          <div className="amb-cal-grid" role="grid" aria-label={`${formatMonthHeading(monthKey)} timetable`}>
            {WEEKDAY_ORDER.map(day => (
              <div key={day} className="amb-cal-weekday-head" role="columnheader">
                {WEEKDAY_SHORT[day]}
              </div>
            ))}

            {gridCells.map(cell => {
              const daySessions = sessionsByLocalDate.get(cell.dateStr) ?? []
              const isToday = cell.dateStr === todayLocal
              const cellClasses = [
                'amb-cal-cell',
                !cell.inCurrentMonth ? 'amb-cal-cell--outside' : '',
                isToday ? 'amb-cal-cell--today' : '',
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <div key={cell.dateStr} className={cellClasses} role="gridcell">
                  <div className="amb-cal-cell-head">
                    <span className="amb-cal-day-num" aria-label={formatDateOnly(cell.dateStr)}>
                      {cell.dayNumber}
                    </span>
                    {!isArchived ? (
                      <button
                        type="button"
                        className="amb-cal-add-btn"
                        title={`Add class on ${cell.dateStr}`}
                        aria-label={`Add class on ${formatDateOnly(cell.dateStr)}`}
                        onClick={() => openAddForDate(cell.dateStr)}
                      >
                        <PlusIcon size={13} />
                      </button>
                    ) : null}
                  </div>

                  {daySessions.map(session => {
                    const visual = getSessionVisualStatus(session)
                    const badge = statusBadge(visual)
                    const startText = formatTime(session.startsAt, batch.timeZone)
                    const endText = formatTime(session.endsAt, batch.timeZone)

                    return (
                      <button
                        key={session.id}
                        type="button"
                        className={`amb-cal-slot amb-cal-slot--${visual}`}
                        onClick={() => setSelectedSession(session)}
                        aria-label={`${formatDateOnly(cell.dateStr)}, ${startText} to ${endText}, ${badge.label}`}
                      >
                        <span className="amb-cal-slot-time">
                          {startText} – {endText}
                        </span>
                        <span className="amb-cal-slot-meta">{badge.label}</span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      ) : monthOnlySessions.length === 0 ? (
        <div className="amb-card amb-card--padded-md">
          <EmptyState
            icon={<CalendarIcon size={22} />}
            title={`No classes scheduled in ${formatMonthHeading(monthKey)}`}
            description={
              isArchived
                ? 'This batch is archived and has no classes in the selected month.'
                : 'Schedule classes over a date range or add one class.'
            }
            action={
              !isArchived ? (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openAddForDate()}
                  >
                    Add class
                  </Button>
                  <Button size="sm" onClick={() => openRange()}>
                    Schedule date range
                  </Button>
                </div>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="amb-session-list">
          {monthOnlySessions.map(session => {
            const localDate = utcIsoToLocalDateStr(session.startsAt, batch.timeZone)
            const visual = getSessionVisualStatus(session)
            const badge = statusBadge(visual)
            const teacherLabel = resolveTeacherLabel(session.teacherId)
            const mutable = canMutateSession(session)

            return (
              <div
                key={session.id}
                className={
                  visual === 'cancelled'
                    ? 'amb-session-row amb-session-row--cancelled'
                    : 'amb-session-row'
                }
              >
                <div className="amb-session-row-main">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="amb-session-row-date">
                      {formatDateOnly(localDate, { weekday: 'short' })}
                    </span>
                    <Badge tone={badge.tone} size="sm" dot>
                      {badge.label}
                    </Badge>
                  </div>
                  <div className="amb-session-row-time">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <ClockIcon size={13} />
                      {formatTime(session.startsAt, batch.timeZone)} –{' '}
                      {formatTime(session.endsAt, batch.timeZone)} ({batch.timeZone})
                    </span>
                    <span>
                      Attendance closes {formatTime(session.closesAt, batch.timeZone)}
                    </span>
                    {teacherLabel ? <span>· {teacherLabel}</span> : null}
                  </div>
                </div>

                <div className="amb-session-row-actions">
                  <Link
                    href={`/attendance?batchId=${encodeURIComponent(batch.id)}&date=${encodeURIComponent(localDate)}`}
                    className="amb-btn amb-btn--ghost amb-btn--sm"
                  >
                    Open attendance →
                  </Link>
                  {mutable ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRescheduleTarget(session)}
                      >
                        Reschedule
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setCancelTarget(session)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Session details modal opened from calendar slot click */}
      <Modal
        open={selectedSession !== null}
        onClose={() => setSelectedSession(null)}
        title={
          selectedSession
            ? formatDateOnly(utcIsoToLocalDateStr(selectedSession.startsAt, batch.timeZone), {
                weekday: 'long',
              })
            : 'Class session'
        }
        description={batch.name}
        size="sm"
        footer={
          selectedSession ? (
            <>
              <Link
                href={`/attendance?batchId=${encodeURIComponent(batch.id)}&date=${encodeURIComponent(
                  utcIsoToLocalDateStr(selectedSession.startsAt, batch.timeZone),
                )}`}
                className="amb-btn amb-btn--ghost amb-btn--sm"
                style={{ marginRight: 'auto' }}
              >
                Open attendance →
              </Link>
              {canMutateSession(selectedSession) ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const target = selectedSession
                      setSelectedSession(null)
                      setRescheduleTarget(target)
                    }}
                  >
                    Reschedule
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      const target = selectedSession
                      setSelectedSession(null)
                      setCancelTarget(target)
                    }}
                  >
                    Cancel class
                  </Button>
                </>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setSelectedSession(null)}>
                  Close
                </Button>
              )}
            </>
          ) : null
        }
      >
        {selectedSession ? (() => {
          const visual = getSessionVisualStatus(selectedSession)
          const badge = statusBadge(visual)
          const teacherLabel = resolveTeacherLabel(selectedSession.teacherId)
          return (
            <div className="amb-form-stack" style={{ gap: 12 }}>
              <div>
                <Badge tone={badge.tone} dot>
                  {badge.label}
                </Badge>
              </div>
              <div className="amb-details-kv">
                <span className="amb-details-k">Class timing</span>
                <span className="amb-details-v">
                  {formatTime(selectedSession.startsAt, batch.timeZone)} –{' '}
                  {formatTime(selectedSession.endsAt, batch.timeZone)} ({batch.timeZone})
                </span>
              </div>
              <div className="amb-details-kv">
                <span className="amb-details-k">Attendance window closes</span>
                <span className="amb-details-v">
                  {formatTime(selectedSession.closesAt, batch.timeZone)}
                </span>
              </div>
              {teacherLabel ? (
                <div className="amb-details-kv">
                  <span className="amb-details-k">Assigned teacher</span>
                  <span className="amb-details-v">{teacherLabel}</span>
                </div>
              ) : null}
              {!canMutateSession(selectedSession) ? (
                <div className="amb-notice amb-notice--info">
                  <span>
                    {isArchived
                      ? 'Restore the batch before modifying sessions.'
                      : selectedSession.cancelledAt !== null
                        ? 'This class has already been cancelled.'
                        : 'Closed classes and classes with attendance cannot be changed.'}
                  </span>
                </div>
              ) : null}
            </div>
          )
        })() : null}
      </Modal>

      <BulkScheduleModal
        initial={repeatClass}
        onGenerated={date => setMonthKey(getMonthKeyFromDate(date))}
        open={bulkOpen}
        batch={batch}
        monthKey={monthKey}
        onClose={() => setBulkOpen(false)}
      />

      <SingleSessionModal
        onRepeat={openRange}
        open={addOpen}
        batch={batch}
        initialDate={addInitialDate}
        onClose={() => setAddOpen(false)}
      />

      <RescheduleSessionModal
        onRepeat={openRange}
        open={rescheduleTarget !== null}
        session={rescheduleTarget}
        batch={batch}
        onClose={() => setRescheduleTarget(null)}
      />

      <CancelSessionDialog
        open={cancelTarget !== null}
        session={cancelTarget}
        batch={batch}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  )
}
