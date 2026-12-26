'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { RepeatClass } from './BulkScheduleModal'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { formatDateOnly, formatTime } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type {
  StaffBatchListItem,
  StaffSession,
  UpdateSessionInput,
} from '../../lib/types'
import { Button, ConfirmDialog, Input, Modal, useToast } from '../ui'
import {
  getStaffBatchErrorText,
  isValidDateStr,
  isValidTimeStr,
  utcIsoToLocalDateStr,
  utcIsoToLocalTimeStr,
  zonedLocalToUtcIso,
} from './schedule-helpers'

export interface RescheduleSessionModalProps {
  open: boolean
  session: StaffSession | null
  batch: StaffBatchListItem
  onRepeat: (draft: RepeatClass) => void
  onClose: () => void
}

export function RescheduleSessionModal({
  open,
  session,
  batch,
  onRepeat,
  onClose,
}: RescheduleSessionModalProps) {
  const scope = useSessionScope()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [date, setDate] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [closeTime, setCloseTime] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null)

  useEffect(() => {
    if (!open || !session) return
    idempotencyRef.current = null
    setFormError(null)
    setDate(utcIsoToLocalDateStr(session.startsAt, batch.timeZone))
    setStartTime(utcIsoToLocalTimeStr(session.startsAt, batch.timeZone))
    setEndTime(utcIsoToLocalTimeStr(session.endsAt, batch.timeZone))
    setCloseTime(utcIsoToLocalTimeStr(session.closesAt, batch.timeZone))
  }, [open, session, batch.timeZone])

  const mutation = useMutation({
    mutationFn: async (payload: UpdateSessionInput) => {
      if (!session) throw new Error('No session selected.')
      const fingerprint = JSON.stringify({ sessionId: session.id, payload })
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          fingerprint,
          key: createIdempotencyKey('resched'),
        }
      }
      return apiRequest<StaffSession>(`/staff/sessions/${encodeURIComponent(session.id)}`, {
        method: 'PATCH',
        idempotencyKey: idempotencyRef.current.key,
        body: payload,
      })
    },
    onSuccess: async () => {
      idempotencyRef.current = null
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      notify({
        tone: 'success',
        title: 'Class rescheduled',
        description: `Updated to ${date} (${startTime}–${endTime} ${batch.timeZone}).`,
      })
      onClose()
    },
    onError: error => {
      setFormError(getStaffBatchErrorText(error, 'Could not reschedule class session.'))
    },
  })

  function handleSubmit() {
    if (!session) return
    if (!isValidDateStr(date)) {
      setFormError('Enter a valid class date (YYYY-MM-DD).')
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

    const startsAt = zonedLocalToUtcIso(date, startTime, batch.timeZone)
    const endsAt = zonedLocalToUtcIso(date, endTime, batch.timeZone)
    if (!startsAt || !endsAt) {
      setFormError(`That local time does not exist in ${batch.timeZone}.`)
      return
    }

    const patch: UpdateSessionInput = {}
    if (Date.parse(startsAt) !== Date.parse(session.startsAt)) patch.startsAt = startsAt
    if (Date.parse(endsAt) !== Date.parse(session.endsAt)) patch.endsAt = endsAt

    const origCloseLocal = utcIsoToLocalTimeStr(session.closesAt, batch.timeZone)
    if (closeTime.trim() && closeTime.trim() !== origCloseLocal) {
      if (!isValidTimeStr(closeTime.trim())) {
        setFormError('Enter a valid attendance close time (HH:MM).')
        return
      }
      const parsedClose = zonedLocalToUtcIso(date, closeTime.trim(), batch.timeZone)
      if (!parsedClose) {
        setFormError(`That attendance close time does not exist in ${batch.timeZone}.`)
        return
      }
      if (Date.parse(parsedClose) <= Date.parse(startsAt)) {
        setFormError('Attendance close time must be after the session start time.')
        return
      }
      patch.closesAt = parsedClose
    }

    if (Object.keys(patch).length === 0) {
      onClose()
      return
    }

    setFormError(null)
    mutation.mutate(patch)
  }

  return (
    <Modal
      open={open && session !== null}
      onClose={mutation.isPending ? () => undefined : onClose}
      closeOnBackdrop={!mutation.isPending}
      closeOnEscape={!mutation.isPending}
      title="Reschedule class"
      description={`Move this ${batch.name} session in ${batch.timeZone}. Closed sessions or sessions with recorded attendance cannot be moved.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} loading={mutation.isPending}>
            Save schedule
          </Button>
        </>
      }
    >
      <div className="amb-form-stack">
        <div className="amb-segmented" role="group" aria-label="Schedule type">
          <button className="amb-segmented-btn" type="button" disabled aria-pressed="true">Move this class</button>
          <button
            type="button"
            className="amb-segmented-btn"
            aria-pressed="false"
            disabled={mutation.isPending}
            onClick={() => onRepeat({
              date, startTime, endTime,
              originalDate: session ? utcIsoToLocalDateStr(session.startsAt, batch.timeZone) : undefined,
            })}
          >
            Repeat over dates
          </button>
        </div>
        {formError ? (
          <div className="amb-notice amb-notice--error" role="alert">
            <span>{formError}</span>
          </div>
        ) : null}

        <Input
          label="New date"
          min={batch.startsOn}
          max={batch.endsOn ?? undefined}
          type="date"
          value={date}
          onChange={e => {
            setDate(e.target.value)
            setFormError(null)
          }}
          disabled={mutation.isPending}
          required
        />

        <div className="amb-form-grid">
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
        </div>

        <Input
          label="Attendance close time"
          type="time"
          value={closeTime}
          onChange={e => setCloseTime(e.target.value)}
          disabled={mutation.isPending}
          helperText="Updating start/end time automatically updates attendance close unless overridden."
        />

      </div>
    </Modal>
  )
}

export interface CancelSessionDialogProps {
  open: boolean
  session: StaffSession | null
  batch: StaffBatchListItem
  onClose: () => void
}

export function CancelSessionDialog({
  open,
  session,
  batch,
  onClose,
}: CancelSessionDialogProps) {
  const scope = useSessionScope()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [errorText, setErrorText] = useState<string | null>(null)
  const idempotencyRef = useRef<{ sessionId: string; key: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setErrorText(null)
    if (session && idempotencyRef.current?.sessionId !== session.id) {
      idempotencyRef.current = {
        sessionId: session.id,
        key: createIdempotencyKey('cancel-sess'),
      }
    }
  }, [open, session])

  const mutation = useMutation({
    mutationFn: async (targetId: string) => {
      if (!idempotencyRef.current || idempotencyRef.current.sessionId !== targetId) {
        idempotencyRef.current = {
          sessionId: targetId,
          key: createIdempotencyKey('cancel-sess'),
        }
      }
      return apiRequest<StaffSession>(`/staff/sessions/${encodeURIComponent(targetId)}/cancel`, {
        method: 'POST',
        idempotencyKey: idempotencyRef.current.key,
      })
    },
    onSuccess: async () => {
      idempotencyRef.current = null
      setErrorText(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      notify({
        tone: 'success',
        title: 'Class cancelled',
        description: `The session remains visible as cancelled in ${batch.name} timetable.`,
      })
      onClose()
    },
    onError: error => {
      setErrorText(getStaffBatchErrorText(error, 'Could not cancel this class session.'))
    },
  })

  const localDate = session ? utcIsoToLocalDateStr(session.startsAt, batch.timeZone) : ''

  return (
    <ConfirmDialog
      open={open && session !== null}
      title="Cancel this class session?"
      description={
        <div className="amb-form-stack" style={{ gap: 10 }}>
          {session ? (
            <p>
              Are you sure you want to cancel <strong>{batch.name}</strong> on{' '}
              <strong>{formatDateOnly(localDate, { weekday: 'long' })}</strong> from{' '}
              <strong className="tabular-nums">
                {formatTime(session.startsAt, batch.timeZone)} –{' '}
                {formatTime(session.endsAt, batch.timeZone)}
              </strong>{' '}
              ({batch.timeZone})?
            </p>
          ) : null}
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Cancelled sessions remain visible on the timetable and cannot be cancelled if closed or
            if attendance has already been recorded.
          </p>
          {errorText ? (
            <div className="amb-notice amb-notice--error" role="alert">
              <span>{errorText}</span>
            </div>
          ) : null}
        </div>
      }
      confirmLabel="Cancel class"
      cancelLabel="Keep class"
      destructive
      loading={mutation.isPending}
      onCancel={() => {
        if (!mutation.isPending) onClose()
      }}
      onConfirm={() => {
        if (session) mutation.mutate(session.id)
      }}
    />
  )
}
