'use client'

import { WeekdayPicker } from './WeekdayPicker'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { formatDateOnly, formatTimeOfDay } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type {
  BulkGenerateSessionsInput,
  BulkGenerateSessionsResult,
  StaffBatchListItem,
  Weekday,
} from '../../lib/types'
import { Badge, Button, Input, Modal, PlusIcon, useToast, XIcon } from '../ui'
import {
  addDaysToDateStr,
  computeBulkPreview,
  getMonthBounds,
  getStaffBatchErrorText,
  isValidDateStr,
  isValidTimeStr,
  MAX_BULK_DAYS,
  WEEKDAY_ORDER,
} from './schedule-helpers'

export interface RepeatClass {
  date: string
  startTime: string
  endTime: string
  weekdays?: Weekday[]
  originalDate?: string
}

export interface BulkScheduleModalProps {
  initial: RepeatClass | null
  onGenerated: (date: string) => void
  open: boolean
  batch: StaffBatchListItem
  monthKey: string
  onClose: () => void
}

export function BulkScheduleModal({
  initial,
  onGenerated,
  open,
  batch,
  monthKey,
  onClose,
}: BulkScheduleModalProps) {
  const scope = useSessionScope()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [weekdays, setWeekdays] = useState<Weekday[]>([])
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [closeOffsetStr, setCloseOffsetStr] = useState('')
  const [holidayInput, setHolidayInput] = useState('')
  const [excludeDates, setExcludeDates] = useState<string[]>([])
  const [formError, setFormError] = useState<string | null>(null)

  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null)

  useEffect(() => {
    if (!open) return
    idempotencyRef.current = null
    setFormError(null)
    const { firstDay } = getMonthBounds(monthKey)
    let start = initial?.date || firstDay
    if (initial?.originalDate === start && isValidDateStr(start)) start = addDaysToDateStr(start, 1)
    if (start < batch.startsOn) start = batch.startsOn
    if (batch.endsOn && start > batch.endsOn) start = batch.endsOn
    const lastAllowed = addDaysToDateStr(start, MAX_BULK_DAYS - 1)
    const end = batch.endsOn ?? getMonthBounds(start.slice(0, 7)).lastDay
    setFrom(start)
    setTo(end > lastAllowed ? lastAllowed : end)
    setWeekdays(initial?.weekdays ?? [...batch.defaultWeekdays])
    setStartTime(initial?.startTime ?? batch.defaultStartTime)
    setEndTime(initial?.endTime ?? batch.defaultEndTime)
    setCloseOffsetStr('')
    setHolidayInput('')
    setExcludeDates([])
  }, [open, monthKey, batch, initial])

  const datesToSkip = useMemo(() => {
    const original = initial?.originalDate
    return original && original >= from && original <= to
      ? [...new Set([...excludeDates, original])]
      : excludeDates
  }, [excludeDates, initial, from, to])

  const preview = useMemo(
    () =>
      computeBulkPreview({
        from,
        to,
        weekdays,
        excludeDates: datesToSkip,
        batchStartsOn: batch.startsOn,
        batchEndsOn: batch.endsOn,
      }),
    [from, to, weekdays, datesToSkip, batch.startsOn, batch.endsOn],
  )

  const mutation = useMutation({
    mutationFn: async (payload: BulkGenerateSessionsInput) => {
      const fingerprint = JSON.stringify({ batchId: batch.id, payload })
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          fingerprint,
          key: createIdempotencyKey('bulk-sess'),
        }
      }
      return apiRequest<BulkGenerateSessionsResult>(
        `/staff/batches/${encodeURIComponent(batch.id)}/sessions/bulk`,
        {
          method: 'POST',
          idempotencyKey: idempotencyRef.current.key,
          body: payload,
        },
      )
    },
    onSuccess: async result => {
      idempotencyRef.current = null
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      notify({
        tone: 'success',
        title: `Generated ${result.createdCount} ${result.createdCount === 1 ? 'class' : 'classes'}`,
        description: [
          result.skippedHolidayDates > 0
            ? `${result.skippedHolidayDates} holiday date${result.skippedHolidayDates === 1 ? '' : 's'} skipped`
            : null,
          result.skippedOutOfRangeDates > 0
            ? `${result.skippedOutOfRangeDates} out-of-range date${result.skippedOutOfRangeDates === 1 ? '' : 's'} skipped`
            : null,
        ]
          .filter(Boolean)
          .join(' · ') || `Added to ${batch.name} timetable.`,
      })
      if (preview.scheduledDates[0]) onGenerated(preview.scheduledDates[0])
      onClose()
    },
    onError: error => {
      setFormError(getStaffBatchErrorText(error, 'Could not generate class sessions.'))
    },
  })

  function addHoliday() {
    const trimmed = holidayInput.trim()
    if (!isValidDateStr(trimmed)) {
      setFormError('Choose a valid holiday date (YYYY-MM-DD).')
      return
    }
    if (excludeDates.length >= MAX_BULK_DAYS) {
      setFormError(`You can exclude at most ${MAX_BULK_DAYS} holiday dates.`)
      return
    }
    if (!excludeDates.includes(trimmed)) {
      setExcludeDates(prev => [...prev, trimmed].sort())
    }
    setHolidayInput('')
    setFormError(null)
  }

  function removeHoliday(dateStr: string) {
    setExcludeDates(prev => prev.filter(d => d !== dateStr))
  }

  function handleSubmit() {
    if (!preview.validRange || preview.scheduledDates.length === 0) {
      setFormError(preview.error ?? 'No sessions match the selected range.')
      return
    }
    if (!isValidTimeStr(startTime) || !isValidTimeStr(endTime)) {
      setFormError('Enter valid start and end times (HH:MM).')
      return
    }
    if (endTime <= startTime) {
      setFormError('End time must be after start time.')
      return
    }

    let attendanceCloseOffsetMinutes: number | undefined
    const trimmedOffset = closeOffsetStr.trim()
    if (trimmedOffset) {
      if (!/^\d+$/.test(trimmedOffset)) {
        setFormError('Attendance close offset must be a whole number of minutes (1–1440).')
        return
      }
      const parsed = Number(trimmedOffset)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
        setFormError('Attendance close offset must be between 1 and 1440 minutes.')
        return
      }
      attendanceCloseOffsetMinutes = parsed
    }

    const payload: BulkGenerateSessionsInput = {
      from,
      to,
      weekdays: WEEKDAY_ORDER.filter(d => weekdays.includes(d)),
      ...(datesToSkip.length > 0 ? { excludeDates: datesToSkip } : {}),
      startTime,
      endTime,
      ...(attendanceCloseOffsetMinutes !== undefined ? { attendanceCloseOffsetMinutes } : {}),
    }

    setFormError(null)
    mutation.mutate(payload)
  }

  return (
    <Modal
      open={open}
      onClose={mutation.isPending ? () => undefined : onClose}
      closeOnBackdrop={!mutation.isPending}
      closeOnEscape={!mutation.isPending}
      title="Schedule a date range"
      description={initial?.originalDate
        ? `Keep the original class on ${formatDateOnly(initial.originalDate)}. Add new classes on the weekdays below. Existing classes stay unchanged.`
        : `Repeat on the selected weekdays for ${batch.name} (${batch.timeZone}), up to ${MAX_BULK_DAYS} days at a time.`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            loading={mutation.isPending}
            disabled={!preview.validRange || preview.scheduledDates.length === 0}
          >
            {preview.scheduledDates.length > 0
              ? `Generate ${preview.scheduledDates.length} ${preview.scheduledDates.length === 1 ? 'class' : 'classes'}`
              : 'Generate classes'}
          </Button>
        </>
      }
    >
      <div className="amb-form-stack">
        {formError ? (
          <div className="amb-notice amb-notice--error" role="alert">
            <span>{formError}</span>
          </div>
        ) : null}

        <div className="amb-form-grid">
          <Input
            label="From date"
            type="date"
            min={batch.startsOn}
            max={batch.endsOn ?? undefined}
            value={from}
            onChange={e => {
              setFrom(e.target.value)
              setFormError(null)
            }}
            disabled={mutation.isPending}
            required
          />
          <Input
            label="To date (inclusive)"
            type="date"
            min={from || batch.startsOn}
            max={batch.endsOn ?? undefined}
            value={to}
            onChange={e => {
              setTo(e.target.value)
              setFormError(null)
            }}
            disabled={mutation.isPending}
            required
          />
        </div>

        <div className="amb-field">
          <span className="amb-field-label">
            <span>Weekdays</span>
            <span className="amb-field-required" aria-hidden="true">
              *
            </span>
          </span>
          <WeekdayPicker
            value={weekdays}
            onChange={setWeekdays}
            disabled={mutation.isPending}
          />
        </div>

        <div className="amb-form-grid--3">
          <Input
            label={`Start time (${batch.timeZone})`}
            type="time"
            value={startTime}
            onChange={e => setStartTime(e.target.value)}
            disabled={mutation.isPending}
            required
          />
          <Input
            label={`End time (${batch.timeZone})`}
            type="time"
            value={endTime}
            onChange={e => setEndTime(e.target.value)}
            disabled={mutation.isPending}
            required
          />
          <Input
            label="Attendance close offset (min)"
            type="number"
            min={1}
            max={1440}
            step={1}
            placeholder="Default: end time"
            value={closeOffsetStr}
            onChange={e => setCloseOffsetStr(e.target.value)}
            disabled={mutation.isPending}
            helperText="Minutes after start time (1–1440)."
          />
        </div>

        <div className="amb-field">
          <span className="amb-field-label">Exclude holiday dates</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', maxWidth: 260 }}>
              <Input
                type="date"
                aria-label="Holiday date to exclude"
                value={holidayInput}
                onChange={e => setHolidayInput(e.target.value)}
                disabled={mutation.isPending}
              />
            </div>
            <Button
              variant="secondary"
              leftIcon={<PlusIcon size={15} />}
              onClick={addHoliday}
              disabled={mutation.isPending || !holidayInput}
            >
              Add holiday
            </Button>
          </div>
          {excludeDates.length > 0 ? (
            <div className="amb-chip-list" style={{ marginTop: 10 }}>
              {excludeDates.map(dateStr => (
                <span key={dateStr} className="amb-chip-removable">
                  <span>{formatDateOnly(dateStr, { includeYear: true })}</span>
                  <button
                    type="button"
                    className="amb-chip-remove-btn"
                    onClick={() => removeHoliday(dateStr)}
                    aria-label={`Remove excluded date ${dateStr}`}
                    disabled={mutation.isPending}
                  >
                    <XIcon size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="amb-field-helper">No holiday dates excluded.</p>
          )}
        </div>

        <div className="amb-preview-box" aria-live="polite">
          <div className="amb-preview-header">
            <span className="amb-preview-title">
              Date preview · {formatTimeOfDay(startTime)} – {formatTimeOfDay(endTime)}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Badge tone="blue" size="sm">
                {preview.scheduledDates.length} scheduled
              </Badge>
              {preview.skippedHolidayDates.length > 0 ? (
                <Badge tone="amber" size="sm">
                  {preview.skippedHolidayDates.length} holiday skipped
                </Badge>
              ) : null}
              {preview.skippedOutOfRangeDates.length > 0 ? (
                <Badge tone="neutral" size="sm">
                  {preview.skippedOutOfRangeDates.length} outside batch dates
                </Badge>
              ) : null}
            </div>
          </div>

          {!preview.validRange || preview.scheduledDates.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-error)', fontWeight: 500 }}>
              {preview.error}
            </p>
          ) : (
            <div className="amb-preview-dates">
              {preview.scheduledDates.map(d => (
                <span key={d} className="amb-preview-pill amb-preview-pill--scheduled">
                  {formatDateOnly(d, { weekday: 'short', includeYear: false })}
                </span>
              ))}
              {preview.skippedHolidayDates.map(d => (
                <span
                  key={`hol-${d}`}
                  className="amb-preview-pill amb-preview-pill--holiday"
                  title="Excluded holiday"
                >
                  {formatDateOnly(d, { weekday: 'short', includeYear: false })}
                </span>
              ))}
              {preview.skippedOutOfRangeDates.map(d => (
                <span
                  key={`oor-${d}`}
                  className="amb-preview-pill amb-preview-pill--out"
                  title="Outside batch start/end dates"
                >
                  {formatDateOnly(d, { weekday: 'short', includeYear: false })}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
