'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateOnly, formatDateTime, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  StaffBatchListResponse,
  StaffRole,
  StudentProgress,
} from '../../lib/types'
import {
  DEFAULT_TZ,
  addDaysToDateStr,
  firstDayOfMonthStr,
  formatExactPercent,
  isValidDateOnly,
  isValidUuid,
  localDateRangeToIsoBounds,
  parseQueryDateToDateOnly,
} from '../attendance/date-helpers'
import {
  AccessDeniedState,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  InfoIcon,
  Input,
  LoadingSkeleton,
  MetricBar,
  ProgressIcon,
  ProgressRing,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../ui'
import './progress.css'

export interface StudentProgressPanelProps {
  studentId: string
  role: StaffRole
  initialBatchId?: string
  initialFrom?: string
  initialUntil?: string
}

type PresetKey = '30d' | '42d' | 'month' | '90d'

function getPresetRange(preset: PresetKey, timeZone: string): { from: string; until: string } {
  const today = todayInTimeZone(timeZone)
  switch (preset) {
    case '30d':
      return { from: addDaysToDateStr(today, -29), until: today }
    case '42d':
      return { from: addDaysToDateStr(today, -41), until: today }
    case 'month':
      return { from: firstDayOfMonthStr(today), until: today }
    case '90d':
      return { from: addDaysToDateStr(today, -89), until: today }
  }
}

export function StudentProgressPanel({
  studentId,
  role,
  initialBatchId,
  initialFrom,
  initialUntil,
}: StudentProgressPanelProps) {
  const { sessionScope } = useSession()
  const safeInitialBatch = isValidUuid(initialBatchId) ? initialBatchId : ''
  const defaultRange = useMemo(() => getPresetRange('30d', DEFAULT_TZ), [])

  const [batchId, setBatchId] = useState<string>(safeInitialBatch)
  const [fromDate, setFromDate] = useState<string>(
    () => parseQueryDateToDateOnly(initialFrom, DEFAULT_TZ) ?? defaultRange.from,
  )
  const [untilDate, setUntilDate] = useState<string>(
    () => parseQueryDateToDateOnly(initialUntil, DEFAULT_TZ) ?? defaultRange.until,
  )

  // Keep local filters aligned when parent switches student or URL prefill props.
  useEffect(() => {
    setBatchId(isValidUuid(initialBatchId) ? initialBatchId : '')
  }, [studentId, initialBatchId])

  useEffect(() => {
    const parsedFrom = parseQueryDateToDateOnly(initialFrom, DEFAULT_TZ)
    const parsedUntil = parseQueryDateToDateOnly(initialUntil, DEFAULT_TZ)
    if (parsedFrom) setFromDate(parsedFrom)
    if (parsedUntil) setUntilDate(parsedUntil)
  }, [initialFrom, initialUntil])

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

  const selectedBatch = useMemo(
    () => (batchId ? batches.find(b => b.id === batchId) ?? null : null),
    [batches, batchId],
  )

  const activeTimeZone = selectedBatch?.timeZone ?? DEFAULT_TZ

  const validationError = useMemo(() => {
    if (!fromDate || !untilDate) {
      return 'Choose both a start date and an end date.'
    }
    if (!isValidDateOnly(fromDate) || !isValidDateOnly(untilDate)) {
      return 'Use valid calendar dates (YYYY-MM-DD).'
    }
    if (fromDate > untilDate) {
      return 'Start date must be on or before end date.'
    }
    return null
  }, [fromDate, untilDate])

  const isoBounds = useMemo(() => {
    if (validationError) return null
    return localDateRangeToIsoBounds(fromDate, untilDate, activeTimeZone)
  }, [fromDate, untilDate, activeTimeZone, validationError])

  const progressQuery = useQuery({
    queryKey: queryKeys.students.progress(effectiveScope, studentId, {
      batchId: batchId || undefined,
      from: isoBounds?.fromIso ?? 'invalid',
      until: isoBounds?.untilIso ?? 'invalid',
    }),
    enabled: Boolean(sessionScope && validStudentId && isoBounds),
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<StudentProgress>(`/students/${encodeURIComponent(studentId)}/progress`, {
        query: {
          batchId: batchId || undefined,
          from: isoBounds!.fromIso,
          until: isoBounds!.untilIso,
        },
        signal,
      }),
  })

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

  const activePreset = useMemo<PresetKey | null>(() => {
    const keys: PresetKey[] = ['30d', '42d', 'month', '90d']
    for (const key of keys) {
      const range = getPresetRange(key, activeTimeZone)
      if (range.from === fromDate && range.until === untilDate) {
        return key
      }
    }
    return null
  }, [activeTimeZone, fromDate, untilDate])

  const applyPreset = (preset: PresetKey) => {
    const range = getPresetRange(preset, activeTimeZone)
    setFromDate(range.from)
    setUntilDate(range.until)
  }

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

  const data = progressQuery.data
  const error = progressQuery.error
  const isDenied = isApiError(error) && error.isForbidden
  const isNotFound = isApiError(error) && error.isNotFound

  const attendancePct = data?.attendance.percentage ?? null
  const attendanceEligible = data?.attendance.eligible ?? 0
  const attendancePresent = data?.attendance.present ?? 0
  const attendanceAbsent = data?.attendance.absent ?? 0

  const homeworkPct = data?.homework.percentage ?? null
  const homeworkEligible = data?.homework.eligible ?? 0
  const homeworkCompleted = data?.homework.completed ?? 0
  const homeworkRemaining = Math.max(0, homeworkEligible - homeworkCompleted)

  const scopeBatchLabel = data?.batchId
    ? selectedBatch?.name ?? 'Selected batch'
    : 'All permitted batches'

  return (
    <div className="prg-panel">
      <Card padding="md">
        <div className="prg-filters">
          <Select
            label="Batch scope"
            value={batchId}
            onChange={e => setBatchId(e.target.value)}
            options={batchOptions}
            disabled={batchesQuery.isLoading}
          />
          <Input
            label="From date"
            type="date"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            helperText={
              isValidDateOnly(fromDate)
                ? formatDateOnly(fromDate, { weekday: 'short' })
                : 'Use YYYY-MM-DD'
            }
            error={fromDate && !isValidDateOnly(fromDate) ? 'Use YYYY-MM-DD' : null}
          />
          <Input
            label="Until date"
            type="date"
            value={untilDate}
            onChange={e => setUntilDate(e.target.value)}
            helperText={
              isValidDateOnly(untilDate)
                ? formatDateOnly(untilDate, { weekday: 'short' })
                : 'Use YYYY-MM-DD'
            }
            error={
              untilDate && !isValidDateOnly(untilDate)
                ? 'Use YYYY-MM-DD'
                : validationError && isValidDateOnly(fromDate) && isValidDateOnly(untilDate)
                  ? validationError
                  : null
            }
          />
        </div>

        <div className="prg-presets" role="group" aria-label="Quick period presets">
          <span className="prg-presets-label">Period:</span>
          {(
            [
              { key: '30d', label: 'Last 30 days' },
              { key: '42d', label: 'Last 6 weeks' },
              { key: 'month', label: 'This month' },
              { key: '90d', label: 'Last 90 days' },
            ] as const
          ).map(preset => (
            <button
              key={preset.key}
              type="button"
              className={
                activePreset === preset.key
                  ? 'prg-preset-btn prg-preset-btn--active'
                  : 'prg-preset-btn'
              }
              aria-pressed={activePreset === preset.key}
              onClick={() => applyPreset(preset.key)}
            >
              {preset.label}
            </button>
          ))}
          {activePreset === null && isValidDateOnly(fromDate) && isValidDateOnly(untilDate) ? (
            <Badge tone="blue" size="sm">
              Custom range
            </Badge>
          ) : null}
          <Badge tone="outline" size="sm">
            Time zone: {activeTimeZone}
          </Badge>
        </div>

        {validationError && (!fromDate || !untilDate) ? (
          <p className="prg-error-inline" role="alert">
            {validationError}
          </p>
        ) : null}
      </Card>

      {validationError ? null : progressQuery.isLoading ? (
        <div className="prg-metrics-grid">
          <Card>
            <LoadingSkeleton lines={5} height={20} />
          </Card>
          <Card>
            <LoadingSkeleton lines={5} height={20} />
          </Card>
        </div>
      ) : isDenied ? (
        <Card>
          <AccessDeniedState
            title="Progress access denied"
            description={
              role === 'TEACHER'
                ? 'You can only view progress for students actively enrolled in your assigned batches.'
                : 'You do not have permission to view this student’s progress.'
            }
          />
        </Card>
      ) : isNotFound ? (
        <Card>
          <EmptyState
            compact
            icon={<ProgressIcon size={22} />}
            title="Student progress not found"
            description="No accessible student record matches this selection."
          />
        </Card>
      ) : progressQuery.isError ? (
        <Card>
          <ErrorState
            compact
            title="Unable to load student progress"
            description={
              isApiError(error)
                ? error.message
                : 'Please check your connection and try again.'
            }
            onRetry={() => void progressQuery.refetch()}
            retrying={progressQuery.isFetching}
          />
        </Card>
      ) : data ? (
        <>
          <div className="prg-metrics-grid">
            {/* Independent Attendance Metric Card */}
            <section
              className="prg-metric-card"
              aria-labelledby="prg-attendance-heading"
            >
              <div className="prg-metric-top">
                <div className="prg-metric-heading">
                  <span className="prg-metric-eyebrow">Verified metric</span>
                  <h3 id="prg-attendance-heading" className="prg-metric-title">
                    Attendance
                  </h3>
                  <div className="prg-metric-ratio">
                    <span className="prg-metric-fraction">
                      {attendancePresent} / {attendanceEligible}
                    </span>
                    <span className="prg-metric-fraction-unit">
                      {attendanceEligible === 0
                        ? 'classes eligible'
                        : 'present'}
                    </span>
                  </div>
                </div>

                <ProgressRing
                  value={attendancePct}
                  size={104}
                  strokeWidth={9}
                  tone={
                    attendancePct === null
                      ? 'blue'
                      : attendancePct === 0
                        ? 'error'
                        : 'sage'
                  }
                  label="Attendance rate"
                  centerValue={formatExactPercent(attendancePct)}
                  centerSublabel={
                    attendanceEligible === 0
                      ? 'Unavailable'
                      : `${attendancePresent} of ${attendanceEligible}`
                  }
                />
              </div>

              <div className="prg-metric-bar-wrap">
                <MetricBar
                  value={attendancePct}
                  tone={attendancePct === 0 ? 'error' : 'sage'}
                  label={`Attendance completion: ${
                    attendancePct === null
                      ? 'Unavailable — no eligible classes in this period'
                      : `${formatExactPercent(attendancePct)} (${attendancePresent} of ${attendanceEligible})`
                  }`}
                />
                <div className="prg-metric-bar-caption">
                  <span>
                    {attendanceEligible === 0
                      ? 'No eligible classes in this period'
                      : `${formatExactPercent(attendancePct)} attendance rate`}
                  </span>
                  <span>
                    {attendanceEligible === 0 ? '—' : `${attendancePresent} / ${attendanceEligible}`}
                  </span>
                </div>
              </div>

              <div className="prg-metric-breakdown">
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Present</span>
                  <span className="prg-breakdown-value prg-breakdown-value--sage">
                    {attendancePresent}
                  </span>
                </div>
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Absent</span>
                  <span className="prg-breakdown-value prg-breakdown-value--error">
                    {attendanceAbsent}
                  </span>
                </div>
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Eligible</span>
                  <span className="prg-breakdown-value">{attendanceEligible}</span>
                </div>
              </div>
            </section>

            {/* Independent Homework / Coursework Metric Card */}
            <section
              className="prg-metric-card"
              aria-labelledby="prg-homework-heading"
            >
              <div className="prg-metric-top">
                <div className="prg-metric-heading">
                  <span className="prg-metric-eyebrow">Verified metric</span>
                  <h3 id="prg-homework-heading" className="prg-metric-title">
                    Homework &amp; coursework
                  </h3>
                  <div className="prg-metric-ratio">
                    <span className="prg-metric-fraction">
                      {homeworkCompleted} / {homeworkEligible}
                    </span>
                    <span className="prg-metric-fraction-unit">
                      {homeworkEligible === 0
                        ? 'assignments eligible'
                        : 'completed'}
                    </span>
                  </div>
                </div>

                <ProgressRing
                  value={homeworkPct}
                  size={104}
                  strokeWidth={9}
                  tone={
                    homeworkPct === null
                      ? 'blue'
                      : homeworkPct === 0
                        ? 'error'
                        : 'blue'
                  }
                  label="Homework completion rate"
                  centerValue={formatExactPercent(homeworkPct)}
                  centerSublabel={
                    homeworkEligible === 0
                      ? 'Unavailable'
                      : `${homeworkCompleted} of ${homeworkEligible}`
                  }
                />
              </div>

              <div className="prg-metric-bar-wrap">
                <MetricBar
                  value={homeworkPct}
                  tone={homeworkPct === 0 ? 'error' : 'blue'}
                  label={`Homework completion: ${
                    homeworkPct === null
                      ? 'Unavailable — no eligible assignments due in this period'
                      : `${formatExactPercent(homeworkPct)} (${homeworkCompleted} of ${homeworkEligible})`
                  }`}
                />
                <div className="prg-metric-bar-caption">
                  <span>
                    {homeworkEligible === 0
                      ? 'No eligible assignments in this period'
                      : `${formatExactPercent(homeworkPct)} completion rate`}
                  </span>
                  <span>
                    {homeworkEligible === 0 ? '—' : `${homeworkCompleted} / ${homeworkEligible}`}
                  </span>
                </div>
              </div>

              <div className="prg-metric-breakdown">
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Completed</span>
                  <span className="prg-breakdown-value prg-breakdown-value--blue">
                    {homeworkCompleted}
                  </span>
                </div>
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Not complete</span>
                  <span className="prg-breakdown-value">{homeworkRemaining}</span>
                </div>
                <div className="prg-breakdown-cell">
                  <span className="prg-breakdown-label">Eligible</span>
                  <span className="prg-breakdown-value">{homeworkEligible}</span>
                </div>
              </div>
            </section>
          </div>

          {/* Accessible tabular text alternative for both independent metrics */}
          <Card padding="none">
            <Table compact>
              <caption className="sr-only">
                Independent attendance and homework progress metrics for the selected period
              </caption>
              <TableHead>
                <tr>
                  <TableHeaderCell>Metric</TableHeaderCell>
                  <TableHeaderCell align="right">Completed / Present</TableHeaderCell>
                  <TableHeaderCell align="right">Eligible</TableHeaderCell>
                  <TableHeaderCell align="right">Rate</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell style={{ fontWeight: 600 }}>Attendance</TableCell>
                  <TableCell numeric>{attendancePresent}</TableCell>
                  <TableCell numeric>{attendanceEligible}</TableCell>
                  <TableCell numeric style={{ fontWeight: 700 }}>
                    {formatExactPercent(attendancePct)}
                  </TableCell>
                  <TableCell>
                    {attendancePct === null ? (
                      <Badge tone="neutral" size="sm">
                        Unavailable (0 eligible)
                      </Badge>
                    ) : (
                      <Badge tone={attendancePct === 0 ? 'error' : 'sage'} size="sm">
                        {attendancePresent} / {attendanceEligible} present
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell style={{ fontWeight: 600 }}>Homework &amp; coursework</TableCell>
                  <TableCell numeric>{homeworkCompleted}</TableCell>
                  <TableCell numeric>{homeworkEligible}</TableCell>
                  <TableCell numeric style={{ fontWeight: 700 }}>
                    {formatExactPercent(homeworkPct)}
                  </TableCell>
                  <TableCell>
                    {homeworkPct === null ? (
                      <Badge tone="neutral" size="sm">
                        Unavailable (0 eligible)
                      </Badge>
                    ) : (
                      <Badge tone={homeworkPct === 0 ? 'error' : 'blue'} size="sm">
                        {homeworkCompleted} / {homeworkEligible} completed
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Card>

          {/* Exact API period, time zone & denominator methodology */}
          <aside className="prg-scope-note" aria-label="Progress calculation rules">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)' }}>
              <InfoIcon size={16} />
              <span>Scope &amp; denominator rules</span>
            </div>

            <div className="prg-scope-facts">
              <span className="prg-scope-fact">
                <strong>Scope:</strong> {scopeBatchLabel}
              </span>
              <span className="prg-scope-fact">
                <strong>Dates:</strong> {formatDateOnly(fromDate)} → {formatDateOnly(untilDate)} (inclusive)
              </span>
              <span className="prg-scope-fact">
                <strong>Time zone:</strong> {activeTimeZone}
              </span>
              <span className="prg-scope-fact">
                <strong>API window:</strong> {formatDateTime(data.period.from, activeTimeZone)} to{' '}
                {formatDateTime(data.period.until, activeTimeZone)} (exclusive)
              </span>
              <span className="prg-scope-fact">
                <strong>As of:</strong> {formatDateTime(data.period.asOf, activeTimeZone)}
              </span>
            </div>

            <ul className="prg-scope-rules">
              <li>
                <strong>Attendance</strong> counts only <strong>closed, non-cancelled</strong>{' '}
                sessions within active enrollment windows (<code>startsAt &le; session &lt; endsAt</code>).
                Open/unmarked sessions are excluded from this denominator.
              </li>
              <li>
                <strong>Homework</strong> counts only <strong>published, non-cancelled</strong>{' '}
                assignments due within the period (and on or before the snapshot time) where the
                student held an active enrollment at the due time. Submitted-only work does not
                count as completed until reviewed complete by staff.
              </li>
              <li>
                When eligible counts are <strong>0</strong>, the rate displays as{' '}
                <strong>— (Unavailable)</strong> — strictly separate from a real{' '}
                <strong>0%</strong> (0 out of 1 or more eligible items). Attendance and homework
                are reported independently with no combined score.
              </li>
            </ul>
          </aside>
        </>
      ) : null}
    </div>
  )
}
