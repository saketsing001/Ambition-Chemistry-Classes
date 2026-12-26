'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { formatDateOnly, formatTimeOfDay, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type { StaffBatchListItem, StaffSession, StaffSessionList } from '../../lib/types'
import {
  Badge, Button, Card, ClockIcon, ConfirmDialog, EmptyState, ErrorState, Input,
  LoadingSkeleton, PlusIcon, useToast,
} from '../ui'
import { BulkScheduleModal, type RepeatClass } from './BulkScheduleModal'
import {
  addDaysToDateStr, getStaffBatchErrorText, MAX_BULK_DAYS, utcIsoToLocalDateStr,
  utcIsoToLocalTimeStr, weekdayOfDateStr, WEEKDAY_ORDER, WEEKDAY_SHORT,
} from './schedule-helpers'

interface TimeGroup {
  start: string
  end: string
  dates: { session: StaffSession; date: string }[]
}

function groupByTime(items: StaffSession[], timeZone: string) {
  const groups = new Map<string, TimeGroup>()
  // The endpoint returns the full batch in chronological order. Group by local clock
  // times so a UTC offset change does not split a recurring class.
  for (const session of items) {
    const start = utcIsoToLocalTimeStr(session.startsAt, timeZone)
    const end = utcIsoToLocalTimeStr(session.endsAt, timeZone)
    const key = start + '-' + end
    const group = groups.get(key) ?? { start, end, dates: [] }
    group.dates.push({ session, date: utcIsoToLocalDateStr(session.startsAt, timeZone) })
    groups.set(key, group)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
}

function selectionKey(session: StaffSession) {
  return [session.id, session.startsAt, session.endsAt].join('/')
}

function lockLabel(session: StaffSession) {
  if (session.cancelledAt) return 'Cancelled'
  if (session.closedAt) return 'Closed'
  if (session.hasAttendance) return 'Attendance recorded'
  if (Date.parse(session.endsAt) <= Date.now()) return 'Ended'
  return null
}

function ClassGroup({ group, batch, extend }: {
  group: TimeGroup
  batch: StaffBatchListItem
  extend: (draft: RepeatClass) => void
}) {
  const { start, end, dates } = group
  const time = formatTimeOfDay(start) + ' – ' + formatTimeOfDay(end)
  const scope = useSessionScope()
  const client = useQueryClient()
  const { notify } = useToast()
  const [expanded, setExpanded] = useState(false)
  const [keepThrough, setKeepThrough] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [confirmation, setConfirmation] = useState<{ key: string; sessions: StaffSession[] } | null>(null)

  const active = dates.filter(row => !row.session.cancelledAt)
  const eligible = batch.archivedAt ? [] : active.filter(row => !lockLabel(row.session))
  const checked = new Set(selected)
  const chosen = eligible.filter(row => checked.has(selectionKey(row.session)))
  const weekdays = WEEKDAY_ORDER.filter(day => active.some(row => weekdayOfDateStr(row.date) === day))
  const first = active[0]?.date
  const last = active.at(-1)?.date
  const today = todayInTimeZone(batch.timeZone)
  const next = last && last >= today ? addDaysToDateStr(last, 1) : today
  const canExtend = !batch.archivedAt && last && (!batch.endsOn || next <= batch.endsOn)

  const cancel = useMutation({
    mutationFn: ({ key, sessions }: NonNullable<typeof confirmation>) =>
      apiRequest<{ cancelledCount: number }>('/staff/batches/' + encodeURIComponent(batch.id) + '/sessions/cancel', {
        method: 'POST',
        idempotencyKey: key,
        body: { sessions: sessions.map(({ id, startsAt, endsAt }) => ({ id, startsAt, endsAt })) },
      }),
    retry: false,
    onSuccess: async ({ cancelledCount }) => {
      setSelected([])
      setKeepThrough('')
      setConfirmation(null)
      notify({ tone: 'success', title: cancelledCount === 1 ? 'Class cancelled' : cancelledCount + ' classes cancelled' })
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        client.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
    },
    onError: () => client.invalidateQueries({ queryKey: queryKeys.batches.sessions(scope, batch.id) }),
  })

  return (
    <Card className="amb-class-group">
      <div className="amb-class-row">
        <div className="amb-class-summary">
          <span className="amb-class-clock"><ClockIcon size={20} /></span>
          <div>
            <h3 className="amb-card-title">{time}</h3>
            <p className="amb-card-subtitle">
              {first && last ? (
                <>
                  {weekdays.length === 7 ? 'Every day' : weekdays.map(day => WEEKDAY_SHORT[day]).join(', ')}
                  {' · '}{formatDateOnly(first)}{last !== first ? ' – ' + formatDateOnly(last) : ''}
                </>
              ) : 'All dates cancelled'}
            </p>
          </div>
        </div>
        <div className="amb-class-controls">
          <Badge tone="blue">{active.length} {active.length === 1 ? 'class' : 'classes'}</Badge>
          {canExtend && (
            <Button variant="secondary" size="sm" onClick={() => extend({
              date: next, startTime: start, endTime: end, weekdays,
            })}>Extend</Button>
          )}
          <Button variant="secondary" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Hide dates' : 'Manage dates'}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="amb-class-dates">
          {eligible.length > 0 && (
            <div className="amb-class-row">
              <div className="amb-class-controls">
                <Button variant="secondary" size="sm" onClick={() => {
                  setSelected(chosen.length === eligible.length ? [] : eligible.map(row => selectionKey(row.session)))
                  setKeepThrough('')
                }}>
                  {chosen.length === eligible.length ? 'Clear selection' : 'Select all available'}
                </Button>
                <Input
                  label="Keep classes through"
                  type="date"
                  value={keepThrough}
                  max={last}
                  onChange={event => {
                    const cutoff = event.target.value
                    setKeepThrough(cutoff)
                    setSelected(eligible.filter(row => cutoff && row.date > cutoff).map(row => selectionKey(row.session)))
                  }}
                />
              </div>
              <Button variant="danger" size="sm" disabled={!chosen.length || chosen.length > MAX_BULK_DAYS || cancel.isPending}
                onClick={() => {
                  cancel.reset()
                  setConfirmation({ key: createIdempotencyKey('cancel-group'), sessions: chosen.map(row => row.session) })
                }}>
                Cancel selected ({chosen.length})
              </Button>
            </div>
          )}
          <p className="amb-card-subtitle">
            {chosen.length > MAX_BULK_DAYS ? 'Choose up to ' + MAX_BULK_DAYS + ' dates at a time.'
              : eligible.length ? 'Pick dates individually or enter a cutoff to select every available class after it.'
              : 'These dates are read-only.'}
          </p>
          <div className="amb-class-grid" role="group" aria-label={'Class dates for ' + time}>
            {dates.map(({ session, date }) => {
              const locked = lockLabel(session) ?? (batch.archivedAt ? 'Archived' : null)
              const key = selectionKey(session)
              return (
                <label key={session.id} className="amb-class-date" data-locked={Boolean(locked)}>
                  {!locked && (
                    <input type="checkbox" checked={checked.has(key)} onChange={event => {
                      setKeepThrough('')
                      setSelected(event.target.checked ? [...selected, key] : selected.filter(k => k !== key))
                    }} />
                  )}
                  <span>{formatDateOnly(date, { weekday: 'short' })}</span>
                  {locked && <small>{locked}</small>}
                </label>
              )
            })}
          </div>
        </div>
      )}
      {confirmation && (
        <ConfirmDialog
          open
          destructive
          title={'Cancel ' + confirmation.sessions.length + (confirmation.sessions.length === 1 ? ' class?' : ' classes?')}
          description={
            <>
              <strong>{batch.name} · {time}</strong>
              <p>Only these dates will be cancelled. They will remain in the timetable history.</p>
              <ul className="amb-class-review">
                {confirmation.sessions.map(s => (
                  <li key={s.id}>{formatDateOnly(utcIsoToLocalDateStr(s.startsAt, batch.timeZone), { weekday: 'short' })}</li>
                ))}
              </ul>
              {cancel.isError && <div className="amb-notice amb-notice--error" role="alert">
                {getStaffBatchErrorText(cancel.error, 'Could not cancel the selected classes.')}
              </div>}
            </>
          }
          cancelLabel="Go back"
          confirmLabel="Confirm cancellation"
          loading={cancel.isPending}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => cancel.mutate(confirmation)}
        />
      )}
    </Card>
  )
}

export function BatchClassesTab({ batch }: { batch: StaffBatchListItem }) {
  const scope = useSessionScope()
  const [schedule, setSchedule] = useState<RepeatClass | null>(null)
  const query = useQuery({
    queryKey: queryKeys.batches.sessions(scope, batch.id),
    queryFn: ({ signal }) => apiRequest<StaffSessionList>(
      '/staff/batches/' + encodeURIComponent(batch.id) + '/sessions', { signal },
    ),
  })
  const groups = useMemo(() => groupByTime(query.data?.items ?? [], batch.timeZone), [query.data, batch.timeZone])
  if (query.isLoading) return <LoadingSkeleton lines={4} height={64} />
  if (query.isError) return <ErrorState title="Could not load classes" onRetry={() => void query.refetch()} />
  const today = todayInTimeZone(batch.timeZone)
  return (
    <div className="amb-stack">
      <div className="amb-class-row">
        <div>
          <h2 className="amb-card-title">Classes by time</h2>
          <p className="amb-card-subtitle">All dates in {batch.timeZone}. Teachers assigned to this batch can manage every class.</p>
        </div>
        {!batch.archivedAt && (
          <Button size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setSchedule({
            date: today < batch.startsOn ? batch.startsOn : today,
            startTime: batch.defaultStartTime, endTime: batch.defaultEndTime,
          })}>Schedule classes</Button>
        )}
      </div>
      {groups.length === 0 && <Card><EmptyState title="No classes scheduled" description="Scheduled times will appear here." /></Card>}
      {groups.map(([key, group]) => <ClassGroup key={key} group={group} batch={batch} extend={setSchedule} />)}
      <BulkScheduleModal
        batch={batch}
        initial={schedule}
        monthKey={today.slice(0, 7)}
        open={schedule !== null}
        onGenerated={() => setSchedule(null)}
        onClose={() => setSchedule(null)}
      />
    </div>
  )
}
