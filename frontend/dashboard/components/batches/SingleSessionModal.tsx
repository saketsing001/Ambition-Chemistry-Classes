'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { RepeatClass } from './BulkScheduleModal'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type {
  CreateSessionInput,
  StaffBatchListItem,
  StaffSession,
} from '../../lib/types'
import { Button, Input, Modal, useToast } from '../ui'
import {
  getStaffBatchErrorText,
  isValidDateStr,
  isValidTimeStr,
  zonedLocalToUtcIso,
} from './schedule-helpers'

export interface SingleSessionModalProps {
  open: boolean
  batch: StaffBatchListItem
  initialDate?: string | null
  onRepeat: (draft: RepeatClass) => void
  onClose: () => void
}

export function SingleSessionModal({
  open,
  batch,
  initialDate,
  onRepeat,
  onClose,
}: SingleSessionModalProps) {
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
    if (!open) return
    idempotencyRef.current = null
    setFormError(null)
    const defaultDate = initialDate || todayInTimeZone(batch.timeZone)
    const clampedDate = defaultDate < batch.startsOn ? batch.startsOn : defaultDate
    setDate(clampedDate)
    setStartTime(batch.defaultStartTime)
    setEndTime(batch.defaultEndTime)
    setCloseTime('')
  }, [open, initialDate, batch])

  const mutation = useMutation({
    mutationFn: async (payload: CreateSessionInput) => {
      const fingerprint = JSON.stringify({ batchId: batch.id, payload })
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          fingerprint,
          key: createIdempotencyKey('add-sess'),
        }
      }
      return apiRequest<StaffSession>(
        `/staff/batches/${encodeURIComponent(batch.id)}/sessions`,
        {
          method: 'POST',
          idempotencyKey: idempotencyRef.current.key,
          body: payload,
        },
      )
    },
    onSuccess: async () => {
      idempotencyRef.current = null
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      notify({
        tone: 'success',
        title: 'Class session added',
        description: `Scheduled on ${date} (${startTime}–${endTime} ${batch.timeZone}).`,
      })
      onClose()
    },
    onError: error => {
      setFormError(getStaffBatchErrorText(error, 'Could not add class session.'))
    },
  })

  function handleSubmit() {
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
      setFormError(`That local time does not exist in ${batch.timeZone}. Choose a different time.`)
      return
    }

    let closesAt: string | undefined
    if (closeTime.trim()) {
      if (!isValidTimeStr(closeTime.trim())) {
        setFormError('Enter a valid attendance close time (HH:MM) or leave blank.')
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
      closesAt = parsedClose
    }

    const payload: CreateSessionInput = {
      startsAt,
      endsAt,
      ...(closesAt ? { closesAt } : {}),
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
      title="Add extra class"
      description={`Schedule a one-off session for ${batch.name}. Times are entered in ${batch.timeZone}.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} loading={mutation.isPending}>
            Add class
          </Button>
        </>
      }
    >
      <div className="amb-form-stack">
        <div className="amb-segmented" role="group" aria-label="Schedule type">
          <button className="amb-segmented-btn" type="button" disabled aria-pressed="true">One class</button>
          <button
            type="button"
            className="amb-segmented-btn"
            aria-pressed="false"
            disabled={mutation.isPending}
            onClick={() => onRepeat({
              date, startTime, endTime,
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
          label="Class date"
          type="date"
          value={date}
          onChange={e => {
            setDate(e.target.value)
            setFormError(null)
          }}
          disabled={mutation.isPending}
          required
          helperText={`Must be within batch dates (${batch.startsOn}${batch.endsOn ? ` to ${batch.endsOn}` : ' onwards'}).`}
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
          label="Attendance close time (optional)"
          type="time"
          value={closeTime}
          onChange={e => setCloseTime(e.target.value)}
          disabled={mutation.isPending}
          helperText="Defaults to session end time if left blank."
        />

      </div>
    </Modal>
  )
}
