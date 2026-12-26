'use client'

import { WeekdayPicker } from './WeekdayPicker'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { formatDateOnly, formatTimeOfDay, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type {
  ClassLevel,
  CreateBatchInput,
  FeePlanInput,
  Medium,
  StaffBatchDetail,
  StaffBatchListItem,
  StaffTeacherListResponse,
  UpdateBatchInput,
  Weekday,
} from '../../lib/types'
import { Button, Input, Modal, Select, useToast } from '../ui'
import { createEmptyPlanDraft, PlanDraftFields } from './FeePlansEditor'
import {
  COMMON_TIME_ZONES,
  getStaffBatchErrorText,
  isValidDateStr,
  isValidTimeStr,
  isValidTimeZone,
  validatePlanDraft,
  addDaysToDateStr,
  computeBulkPreview,
  getMonthBounds,
  MAX_BULK_DAYS,
  WEEKDAY_ORDER,
  type PlanDraft,
} from './schedule-helpers'

export interface BatchFormModalProps {
  open: boolean
  mode: 'create' | 'edit'
  batch?: StaffBatchListItem | null
  onClose: () => void
  onSaved?: (saved: StaffBatchDetail) => void
}

const DEFAULT_WEEKDAYS: Weekday[] = ['MON', 'WED', 'FRI']

function defaultScheduleEnd(startsOn: string, endsOn: string): string {
  if (!isValidDateStr(startsOn)) return startsOn
  const { lastDay } = getMonthBounds(startsOn.slice(0, 7))
  const limit = addDaysToDateStr(startsOn, MAX_BULK_DAYS - 1)
  return endsOn ? (endsOn < limit ? endsOn : limit) : lastDay
}

export function BatchFormModal({
  open,
  mode,
  batch,
  onClose,
  onSaved,
}: BatchFormModalProps) {
  const scope = useSessionScope()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [name, setName] = useState('')
  const [classLevel, setClassLevel] = useState<ClassLevel>('11th')
  const [medium, setMedium] = useState<Medium>('ENGLISH')
  const [defaultStartTime, setDefaultStartTime] = useState('07:00')
  const [defaultEndTime, setDefaultEndTime] = useState('08:00')
  const [defaultWeekdays, setDefaultWeekdays] = useState<Weekday[]>(DEFAULT_WEEKDAYS)
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [timeZone, setTimeZone] = useState('Asia/Kolkata')
  const [useCustomTz, setUseCustomTz] = useState(false)
  const [fromOverride, setFromOverride] = useState<string | null>(null)
  const [untilOverride, setUntilOverride] = useState<string | null>(null)
  const initialFrom = fromOverride ?? startsOn
  const initialUntil = untilOverride ?? defaultScheduleEnd(initialFrom, endsOn)
  const [teacherSearch, setTeacherSearch] = useState('')
  const [excludeDates, setExcludeDates] = useState<string[]>([])
  const [teacherIds, setTeacherIds] = useState<string[]>([])

  // Optional initial fee plans on batch creation only (Admin edits plans on Details tab).
  const [includeOneTime, setIncludeOneTime] = useState(false)
  const [oneTimeDraft, setOneTimeDraft] = useState<PlanDraft>(() =>
    createEmptyPlanDraft('ONE_TIME', todayInTimeZone('Asia/Kolkata')),
  )
  const [includeInstallment, setIncludeInstallment] = useState(false)
  const [installmentDraft, setInstallmentDraft] = useState<PlanDraft>(() =>
    createEmptyPlanDraft('INSTALLMENT', todayInTimeZone('Asia/Kolkata')),
  )

  const [formError, setFormError] = useState<string | null>(null)
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null)

  const teachersQuery = useQuery({
    queryKey: queryKeys.staffTeachers.all(scope),
    enabled: scope.role === 'ADMIN' && open && mode === 'create',
    queryFn: ({ signal }) => apiRequest<StaffTeacherListResponse>('/staff/teachers', { signal }),
  })

  const teachers = teachersQuery.data?.items ?? []
  const teacherLabel = (t: typeof teachers[number]) => t.name?.trim() || `Teacher · ${t.id.slice(0, 8)}`
  const search = teacherSearch.trim().toLowerCase()
  const matches = teachers.filter(t => !teacherIds.includes(t.id) && teacherLabel(t).toLowerCase().includes(search))
  const preview = useMemo(() => computeBulkPreview({
    from: initialFrom,
    to: initialUntil,
    weekdays: defaultWeekdays,
    excludeDates,
    batchStartsOn: startsOn,
    batchEndsOn: endsOn || null,
  }), [startsOn, initialFrom, initialUntil, defaultWeekdays, excludeDates, endsOn])
  const classCount = preview.scheduledDates.length
  const previewDates = [...preview.scheduledDates, ...preview.skippedHolidayDates].sort()
  const lastAllowed = isValidDateStr(initialFrom) ? addDaysToDateStr(initialFrom, MAX_BULK_DAYS - 1) : ''
  const maxUntil = endsOn && endsOn < lastAllowed ? endsOn : lastAllowed
  const scheduleError = initialFrom < startsOn || (endsOn && initialUntil > endsOn)
    ? 'Choose a schedule range within the batch dates.'
    : preview.error

  useEffect(() => {
    if (!open) return
    idempotencyRef.current = null
    setFormError(null)

    setTeacherSearch('')
    setFromOverride(null)
    setUntilOverride(null)
    if (mode === 'edit' && batch) {
      setName(batch.name)
      setClassLevel(batch.classLevel)
      setMedium(batch.medium)
      setDefaultStartTime(batch.defaultStartTime)
      setDefaultEndTime(batch.defaultEndTime)
      setDefaultWeekdays([...batch.defaultWeekdays])
      setStartsOn(batch.startsOn)
      setEndsOn(batch.endsOn ?? '')
      setExcludeDates([])
      setTeacherIds([])
      setTimeZone(batch.timeZone)
      setUseCustomTz(!COMMON_TIME_ZONES.includes(batch.timeZone))
      setIncludeOneTime(false)
      setIncludeInstallment(false)
    } else {
      const today = todayInTimeZone('Asia/Kolkata')
      setName('')
      setClassLevel('11th')
      setMedium('ENGLISH')
      setDefaultStartTime('07:00')
      setDefaultEndTime('08:00')
      setDefaultWeekdays(DEFAULT_WEEKDAYS)
      setStartsOn(today)
      setEndsOn('')
      setExcludeDates([])
      setTeacherIds([])
      setTimeZone('Asia/Kolkata')
      setUseCustomTz(false)
      setIncludeOneTime(false)
      setOneTimeDraft(createEmptyPlanDraft('ONE_TIME', today))
      setIncludeInstallment(false)
      setInstallmentDraft(createEmptyPlanDraft('INSTALLMENT', today))
    }
  }, [open, mode, batch])

  const mutation = useMutation({
    mutationFn: async (payload: CreateBatchInput | UpdateBatchInput) => {
      const endpoint =
        mode === 'edit' && batch
          ? `/staff/batches/${encodeURIComponent(batch.id)}`
          : '/staff/batches'
      const method = mode === 'edit' ? 'PATCH' : 'POST'
      const fingerprint = JSON.stringify({ method, endpoint, payload })
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          fingerprint,
          key: createIdempotencyKey(mode === 'edit' ? 'batch-upd' : 'batch-new'),
        }
      }
      return apiRequest<StaffBatchDetail>(endpoint, {
        method,
        idempotencyKey: idempotencyRef.current.key,
        body: payload,
      })
    },
    onSuccess: async saved => {
      idempotencyRef.current = null
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      notify({
        tone: 'success',
        title: mode === 'edit' ? 'Batch updated' : 'Batch created',
        description:
          mode === 'edit'
            ? `${saved.name} defaults have been updated. Existing scheduled sessions were not changed.`
            : `${saved.name} · ${classCount} ${classCount === 1 ? 'class' : 'classes'} scheduled.`,
      })
      onSaved?.(saved)
      onClose()
      if (mode === 'create') {
        const firstMonth = preview.scheduledDates[0].slice(0, 7)
        router.push(`/batches/${encodeURIComponent(saved.id)}?tab=timetable&month=${firstMonth}`)
      }
    },
    onError: error => {
      setFormError(
        getStaffBatchErrorText(
          error,
          mode === 'edit' ? 'Could not update batch.' : 'Could not create batch.',
        ),
      )
    },
  })

  function handleSubmit() {
    const trimmedName = name.trim()
    if (!trimmedName || trimmedName.length > 120) {
      setFormError('Enter a batch name between 1 and 120 characters.')
      return
    }
    if (!isValidTimeStr(defaultStartTime) || !isValidTimeStr(defaultEndTime)) {
      setFormError('Enter valid start and end times (HH:MM).')
      return
    }
    if (defaultEndTime <= defaultStartTime) {
      setFormError('Default end time must be after start time.')
      return
    }
    if (defaultWeekdays.length === 0) {
      setFormError('Select at least one default class weekday.')
      return
    }
    if (!isValidDateStr(startsOn)) {
      setFormError('Enter a valid batch start date (YYYY-MM-DD).')
      return
    }
    const trimmedEndsOn = endsOn.trim()
    if (trimmedEndsOn && !isValidDateStr(trimmedEndsOn)) {
      setFormError('Enter a valid batch end date (YYYY-MM-DD) or leave it blank.')
      return
    }
    if (trimmedEndsOn && trimmedEndsOn < startsOn) {
      setFormError('Batch end date must be on or after the start date.')
      return
    }
    if (mode === 'create' && scheduleError) {
      setFormError(scheduleError)
      return
    }
    if (mode === 'create' && teacherIds.length > 50) {
      setFormError('Select up to 50 teachers.')
      return
    }
    const trimmedTz = timeZone.trim()
    if (!isValidTimeZone(trimmedTz)) {
      setFormError('Enter a valid IANA time zone (for example, Asia/Kolkata).')
      return
    }

    const orderedWeekdays = WEEKDAY_ORDER.filter(d => defaultWeekdays.includes(d))

    if (mode === 'edit' && batch) {
      const patch: UpdateBatchInput = {}
      if (trimmedName !== batch.name) patch.name = trimmedName
      if (classLevel !== batch.classLevel) patch.classLevel = classLevel
      if (medium !== batch.medium) patch.medium = medium
      if (defaultStartTime !== batch.defaultStartTime) patch.defaultStartTime = defaultStartTime
      if (defaultEndTime !== batch.defaultEndTime) patch.defaultEndTime = defaultEndTime
      if (orderedWeekdays.join(',') !== batch.defaultWeekdays.join(',')) {
        patch.defaultWeekdays = orderedWeekdays
      }
      if (startsOn !== batch.startsOn) patch.startsOn = startsOn
      const nextEndsOn = trimmedEndsOn || null
      if (nextEndsOn !== batch.endsOn) patch.endsOn = nextEndsOn
      if (trimmedTz !== batch.timeZone) patch.timeZone = trimmedTz

      if (Object.keys(patch).length === 0) {
        onClose()
        return
      }
      setFormError(null)
      mutation.mutate(patch)
      return
    }

    const plans: FeePlanInput[] = []
    if (includeOneTime) {
      const validated = validatePlanDraft(oneTimeDraft)
      if (!validated.plan) {
        setFormError(`One-time plan: ${validated.error}`)
        return
      }
      plans.push(validated.plan)
    }
    if (includeInstallment) {
      const validated = validatePlanDraft(installmentDraft)
      if (!validated.plan) {
        setFormError(`Installment plan: ${validated.error}`)
        return
      }
      plans.push(validated.plan)
    }

    const createPayload: CreateBatchInput = {
      name: trimmedName,
      classLevel,
      medium,
      defaultStartTime,
      defaultEndTime,
      defaultWeekdays: orderedWeekdays,
      startsOn,
      endsOn: trimmedEndsOn || null,
      timeZone: trimmedTz,
      teacherIds,
      initialSchedule: {
        from: initialFrom,
        until: initialUntil,
        excludeDates: preview.skippedHolidayDates,
      },
      ...(plans.length > 0 ? { plans } : {}),
    }

    setFormError(null)
    mutation.mutate(createPayload)
  }

  return (
    <Modal
      open={open}
      onClose={mutation.isPending ? () => undefined : onClose}
      closeOnBackdrop={!mutation.isPending}
      closeOnEscape={!mutation.isPending}
      title={mode === 'edit' ? 'Edit batch defaults' : 'Create new batch'}
      description={
        mode === 'edit'
          ? 'Update batch metadata and default scheduling settings.'
          : 'Set the default class time, choose teachers and review the first timetable before saving.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            loading={mutation.isPending}
            disabled={mode === 'create' && Boolean(scheduleError)}
          >
            {mode === 'edit' ? 'Save changes' : 'Create batch'}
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

        {mode === 'edit' ? (
          <div className="amb-notice amb-notice--amber">
            <span>
              Changes apply to future schedules. Existing classes keep their dates and times.
            </span>
          </div>
        ) : null}

        <Input
          label="Batch name"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="e.g. 12th Morning · English"
          maxLength={120}
          required
          disabled={mutation.isPending}
          helperText="Use clear labels to distinguish morning, evening, or repeat groups."
        />

        <div className="amb-form-grid">
          <Select
            label="Class level"
            value={classLevel}
            onChange={e => setClassLevel(e.target.value as ClassLevel)}
            disabled={mutation.isPending}
            required
            options={[
              { value: '11th', label: '11th' },
              { value: '12th', label: '12th' },
              { value: 'Dropper', label: 'Dropper' },
            ]}
          />
          <Select
            label="Medium"
            value={medium}
            onChange={e => setMedium(e.target.value as Medium)}
            disabled={mutation.isPending}
            required
            options={[
              { value: 'ENGLISH', label: 'English medium' },
              { value: 'HINDI', label: 'Hindi medium' },
            ]}
          />
        </div>

        <div className="amb-form-grid">
          <Input
            label="Default class start time"
            type="time"
            value={defaultStartTime}
            onChange={e => setDefaultStartTime(e.target.value)}
            disabled={mutation.isPending}
            required
          />
          <Input
            label="Default class end time"
            type="time"
            value={defaultEndTime}
            onChange={e => setDefaultEndTime(e.target.value)}
            disabled={mutation.isPending}
            required
          />
        </div>

        <div className="amb-field">
          <span className="amb-field-label">
            <span>Teaching weekdays</span>
            <span className="amb-field-required" aria-hidden="true">
              *
            </span>
          </span>
          <WeekdayPicker
            value={defaultWeekdays}
            onChange={setDefaultWeekdays}
            disabled={mutation.isPending}
          />
        </div>

        <div className="amb-form-grid--3">
          <Input
            label="Starts on"
            type="date"
            value={startsOn}
            onChange={e => setStartsOn(e.target.value)}
            disabled={mutation.isPending}
            required
          />
          <Input
            label="Ends on (optional)"
            type="date"
            value={endsOn}
            onChange={e => setEndsOn(e.target.value)}
            disabled={mutation.isPending}
            helperText="Leave blank for open-ended."
          />
          {useCustomTz ? (
            <Input
              label="Time zone (IANA)"
              value={timeZone}
              onChange={e => setTimeZone(e.target.value)}
              disabled={mutation.isPending}
              placeholder="Asia/Kolkata"
              required
              helperText="Examples: Asia/Kolkata, UTC."
            />
          ) : (
            <Select
              label="Time zone"
              value={timeZone}
              onChange={e => {
                if (e.target.value === '__custom__') {
                  setUseCustomTz(true)
                  return
                }
                setTimeZone(e.target.value)
              }}
              disabled={mutation.isPending}
              required
              options={[
                ...COMMON_TIME_ZONES.map(tz => ({ value: tz, label: tz })),
                { value: '__custom__', label: 'Other IANA time zone…' },
              ]}
            />
          )}
        </div>

        {mode === 'create' ? (
          <>
            <section className="amb-form-stack amb-batch-create-section" aria-labelledby="assigned-teachers-heading">
              <div>
                <h3 id="assigned-teachers-heading" className="amb-batch-create-heading">
                  Assigned teachers <span className="amb-batch-optional">Optional</span>
                </h3>
                <p className="amb-batch-create-copy">
                  Assigned teachers can view and manage every class in this batch.
                </p>
              </div>
              {teachersQuery.isLoading ? (
                <p className="amb-batch-create-copy" role="status">Loading teachers…</p>
              ) : teachersQuery.isError ? (
                <div className="amb-notice amb-notice--error" role="alert">
                  Could not load teachers.
                  <Button variant="secondary" size="sm" onClick={() => void teachersQuery.refetch()}>Retry</Button>
                </div>
              ) : teachersQuery.data?.items.length ? (
                <div className="amb-teacher-picker">
                  {teacherIds.length > 0 && (
                    <div className="amb-chip-list" aria-label="Selected teachers">
                      {teachers.filter(t => teacherIds.includes(t.id)).map(t => (
                        <span key={t.id} className="amb-chip-removable">
                          {teacherLabel(t)}
                          <button
                            type="button"
                            className="amb-chip-remove-btn"
                            disabled={mutation.isPending}
                            aria-label={`Remove ${teacherLabel(t)}`}
                            onClick={() => setTeacherIds(ids => ids.filter(id => id !== t.id))}
                          >×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <Input
                    type="search"
                    aria-label="Search teachers"
                    autoComplete="off"
                    value={teacherSearch}
                    placeholder={teacherIds.length >= 50 ? '50 teachers selected' : 'Type a teacher’s name to add them'}
                    disabled={mutation.isPending || teacherIds.length >= 50}
                    onChange={event => setTeacherSearch(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Escape' && teacherSearch) {
                        event.stopPropagation()
                        setTeacherSearch('')
                      }
                    }}
                  />
                  {search && (
                    <div className="amb-teacher-results" role="group" aria-label="Matching teachers">
                      {matches.length === 0 && <p role="status">No matching teachers available.</p>}
                      {matches.map(t => (
                        <button
                          key={t.id}
                          type="button"
                          disabled={mutation.isPending}
                          onClick={() => {
                            setTeacherIds(ids => [...ids, t.id])
                            setTeacherSearch('')
                          }}
                        >
                          {teacherLabel(t)}
                          <span aria-hidden="true">+</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="amb-batch-create-copy">No active teacher accounts are available.</p>
              )}
            </section>

            <section className="amb-form-stack amb-batch-create-section" aria-labelledby="initial-schedule-heading">
              <h3 id="initial-schedule-heading" className="amb-batch-create-heading">Initial class schedule</h3>
              <div className="amb-form-grid">
                <Input
                  label="Generate classes from"
                  type="date"
                  value={initialFrom}
                  min={startsOn || undefined}
                  max={endsOn || undefined}
                  onChange={e => setFromOverride(e.target.value)}
                  disabled={mutation.isPending}
                  required
                />
                <Input
                  label="Generate classes until"
                  type="date"
                  value={initialUntil}
                  min={initialFrom || undefined}
                  max={maxUntil || undefined}
                  onChange={e => setUntilOverride(e.target.value)}
                  disabled={mutation.isPending}
                  required
                />
              </div>
              <p className="amb-batch-create-copy">
                Classes repeat on the selected weekdays through the last date, up to {MAX_BULK_DAYS} days at once.
                {!endsOn && ' Open-ended batches default to the end of the starting month.'}
              </p>
              <div className="amb-preview-box">
                <div className="amb-preview-header">
                  <strong className="amb-preview-title">
                    {formatTimeOfDay(defaultStartTime)} – {formatTimeOfDay(defaultEndTime)}
                  </strong>
                  <span className="amb-batch-preview-count" aria-live="polite">
                    {classCount} {classCount === 1 ? 'class' : 'classes'}
                  </span>
                </div>
                {previewDates.length > 0 && (
                  <>
                    <p className="amb-batch-create-copy">Select a date to skip a holiday. Select it again to restore the class.</p>
                    <div className="amb-preview-dates amb-batch-holidays" role="group" aria-label="Exclude holidays">
                      {previewDates.map(date => {
                        const excluded = excludeDates.includes(date)
                        return (
                          <button
                            key={date}
                            type="button"
                            aria-pressed={excluded}
                            disabled={mutation.isPending}
                            className={excluded ? 'amb-preview-pill amb-preview-pill--holiday' : 'amb-preview-pill amb-preview-pill--scheduled'}
                            onClick={() => setExcludeDates(previous => excluded
                              ? previous.filter(value => value !== date)
                              : [...previous, date])}
                          >
                            {formatDateOnly(date, { weekday: 'short', includeYear: false })}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
                {scheduleError && <p className="amb-batch-create-copy" role="status">{scheduleError}</p>}
              </div>
            </section>
          </>
        ) : null}

        {mode === 'create' ? (
          <div
            className="amb-form-stack"
            style={{
              paddingTop: 14,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                Initial fee plans (optional)
              </div>
              <p style={{ marginTop: 2, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                You can also add or update versioned plans later in the batch Details tab.
              </p>
            </div>

            <label className="amb-batch-filter-toggle" style={{ alignSelf: 'flex-start' }}>
              <input
                type="checkbox"
                checked={includeOneTime}
                disabled={mutation.isPending}
                onChange={e => setIncludeOneTime(e.target.checked)}
              />
              Include one-time payment plan
            </label>
            {includeOneTime ? (
              <div className="amb-plan-card">
                <PlanDraftFields
                  draft={oneTimeDraft}
                  onChange={setOneTimeDraft}
                  disabled={mutation.isPending}
                />
              </div>
            ) : null}

            <label className="amb-batch-filter-toggle" style={{ alignSelf: 'flex-start' }}>
              <input
                type="checkbox"
                checked={includeInstallment}
                disabled={mutation.isPending}
                onChange={e => setIncludeInstallment(e.target.checked)}
              />
              Include installment plan
            </label>
            {includeInstallment ? (
              <div className="amb-plan-card">
                <PlanDraftFields
                  draft={installmentDraft}
                  onChange={setInstallmentDraft}
                  disabled={mutation.isPending}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
