'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatTimeOfDay } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  ClassLevel,
  Medium,
  StaffBatchListItem,
  StaffBatchListResponse,
} from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  BatchesIcon,
  Button,
  ChevronRightIcon,
  ClockIcon,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PlusIcon,
  Select,
  StudentsIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../ui'
import { BatchFormModal } from './BatchFormModal'
import { getStaffBatchErrorText, WEEKDAY_ORDER, WEEKDAY_SHORT } from './schedule-helpers'
import './batches.css'

export function BatchesListClient() {
  const { sessionScope, isAdmin } = useSession()

  const [classLevel, setClassLevel] = useState<ClassLevel | ''>('')
  const [medium, setMedium] = useState<Medium | ''>('')
  // Default true so admins can easily locate and restore archived batches.
  const [includeArchived, setIncludeArchived] = useState(true)
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [createOpen, setCreateOpen] = useState(false)

  const batchesQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.batches.list(sessionScope, {
          includeArchived,
          ...(classLevel ? { classLevel } : {}),
          ...(medium ? { medium } : {}),
        })
      : ['staff', 'batches', 'unauth'],
    enabled: Boolean(sessionScope),
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchListResponse>('/staff/batches', {
        query: {
          includeArchived: includeArchived ? 'true' : 'false',
          ...(classLevel ? { classLevel } : {}),
          ...(medium ? { medium } : {}),
        },
        signal,
      }),
  })

  if (!sessionScope) {
    return (
      <div className="amb-card amb-card--padded-md">
        <LoadingSkeleton lines={5} height={24} />
      </div>
    )
  }

  const rawItems: StaffBatchListItem[] = batchesQuery.data?.items ?? []
  const items: StaffBatchListItem[] = [...rawItems].sort((a, b) => {
    const aArchived = a.archivedAt !== null ? 1 : 0
    const bArchived = b.archivedAt !== null ? 1 : 0
    return aArchived - bArchived
  })
  const total = batchesQuery.data?.total ?? 0
  const hasFilters = Boolean(classLevel || medium || !includeArchived)

  function clearFilters() {
    setClassLevel('')
    setMedium('')
    setIncludeArchived(true)
  }

  function formatMedium(value: Medium): string {
    return value === 'ENGLISH' ? 'English' : 'Hindi'
  }

  function formatTeacherSummary(batch: StaffBatchListItem): string {
    if (!batch.teachers || batch.teachers.length === 0) return 'No teacher assigned'
    return batch.teachers.map(t => t.name?.trim() || 'Assigned teacher').join(', ')
  }

  return (
    <div>
      <header className="amb-page-header">
        <div className="amb-page-header-copy">
          <h1 className="amb-page-title">Batches</h1>
          <p className="amb-page-subtitle">
            {isAdmin
              ? 'Manage batches, class times, monthly schedules and fee plans.'
              : 'View your assigned batches, manage class timetables, rosters, and coursework.'}
          </p>
        </div>
        {isAdmin ? (
          <div className="amb-page-actions">
            <Button
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              New batch
            </Button>
          </div>
        ) : null}
      </header>

      <div className="amb-batch-filters" role="region" aria-label="Batch filters">
        <div className="amb-batch-filter-group">
          <Select
            label="Class level"
            value={classLevel}
            onChange={e => setClassLevel(e.target.value as ClassLevel | '')}
            options={[
              { value: '', label: 'All levels' },
              { value: '11th', label: '11th' },
              { value: '12th', label: '12th' },
              { value: 'Dropper', label: 'Dropper' },
            ]}
          />
        </div>

        <div className="amb-batch-filter-group">
          <Select
            label="Medium"
            value={medium}
            onChange={e => setMedium(e.target.value as Medium | '')}
            options={[
              { value: '', label: 'All mediums' },
              { value: 'ENGLISH', label: 'English' },
              { value: 'HINDI', label: 'Hindi' },
            ]}
          />
        </div>

        <label className="amb-batch-filter-toggle">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={e => setIncludeArchived(e.target.checked)}
          />
          Include archived
        </label>

        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Reset filters
          </Button>
        ) : null}

        <div className="amb-batch-filter-meta">
          {!batchesQuery.isLoading && !batchesQuery.isError ? (
            <span className="amb-batch-count-label">
              {total} {total === 1 ? 'batch' : 'batches'}
            </span>
          ) : null}
          <div className="amb-segmented" role="group" aria-label="Batch layout">
            <button
              type="button"
              className="amb-segmented-btn"
              aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}
            >
              Cards
            </button>
            <button
              type="button"
              className="amb-segmented-btn"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
            >
              Table
            </button>
          </div>
        </div>
      </div>

      {batchesQuery.isLoading ? (
        <div className="amb-batch-grid">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="amb-card amb-card--padded-md">
              <LoadingSkeleton lines={4} height={18} />
            </div>
          ))}
        </div>
      ) : batchesQuery.isError ? (
        isApiError(batchesQuery.error) && batchesQuery.error.isForbidden ? (
          <AccessDeniedState
            title="Batches unavailable"
            description="Your account does not have permission to view this batch list."
          />
        ) : (
          <div className="amb-card amb-card--padded-md">
            <ErrorState
              title="Unable to load batches"
              description={getStaffBatchErrorText(
                batchesQuery.error,
                'Could not fetch batches from the server.',
              )}
              onRetry={() => void batchesQuery.refetch()}
              retrying={batchesQuery.isFetching}
            />
          </div>
        )
      ) : items.length === 0 ? (
        <div className="amb-card amb-card--padded-md">
          <EmptyState
            icon={<BatchesIcon size={22} />}
            title={hasFilters ? 'No batches match your filters' : 'No batches available yet'}
            description={
              hasFilters
                ? 'Try clearing filters or including archived batches.'
                : isAdmin
                  ? 'Create your first batch to start scheduling classes and enrolling students.'
                  : 'You are not currently assigned to any batches. Contact an admin for assignment.'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Reset filters
                </Button>
              ) : isAdmin ? (
                <Button size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setCreateOpen(true)}>
                  New batch
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : viewMode === 'cards' ? (
        <div className="amb-batch-grid">
          {items.map(batch => {
            const isArchived = batch.archivedAt !== null
            const orderedDays = WEEKDAY_ORDER.filter(d => batch.defaultWeekdays.includes(d))

            return (
              <Link
                key={batch.id}
                href={`/batches/${encodeURIComponent(batch.id)}`}
                className={isArchived ? 'amb-batch-card amb-batch-card--archived' : 'amb-batch-card'}
              >
                <div className="amb-batch-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h2 className="amb-batch-card-title">{batch.name}</h2>
                    <div className="amb-batch-badges">
                      <Badge tone="blue" size="sm">
                        {batch.classLevel}
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        {formatMedium(batch.medium)}
                      </Badge>
                      {isArchived ? (
                        <Badge tone="amber" size="sm" dot>
                          Archived
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <ChevronRightIcon size={18} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                </div>

                <div className="amb-batch-schedule">
                  <div className="amb-batch-schedule-row">
                    <ClockIcon size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                    <span>
                      {formatTimeOfDay(batch.defaultStartTime)} –{' '}
                      {formatTimeOfDay(batch.defaultEndTime)}
                    </span>
                    <span className="amb-batch-tz">({batch.timeZone})</span>
                  </div>
                  <div className="amb-weekday-pills" aria-label="Teaching weekdays">
                    {orderedDays.map(day => (
                      <span
                        key={day}
                        className={
                          isArchived
                            ? 'amb-weekday-pill amb-weekday-pill--muted'
                            : 'amb-weekday-pill'
                        }
                      >
                        {WEEKDAY_SHORT[day]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="amb-batch-teachers">
                  <span className="truncate">{formatTeacherSummary(batch)}</span>
                </div>

                <div className="amb-batch-card-footer">
                  <div className="amb-batch-stats">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <StudentsIcon size={14} />
                      <span className="amb-batch-stat-value">{batch.activeStudentCount}</span>
                      active
                    </span>
                    {isAdmin ? (
                      <span>
                        <span className="amb-batch-stat-value">{batch.planCount}</span>{' '}
                        {batch.planCount === 1 ? 'fee plan' : 'fee plans'}
                      </span>
                    ) : null}
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--brand-primary)' }}>
                    Open batch →
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      ) : (
        <div className="amb-card">
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Batch</TableHeaderCell>
                <TableHeaderCell>Level & Medium</TableHeaderCell>
                <TableHeaderCell>Default schedule</TableHeaderCell>
                <TableHeaderCell>Teachers</TableHeaderCell>
                <TableHeaderCell align="right">Active students</TableHeaderCell>
                {isAdmin ? <TableHeaderCell align="right">Fee plans</TableHeaderCell> : null}
                <TableHeaderCell>Status</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map(batch => {
                const isArchived = batch.archivedAt !== null
                const orderedDays = WEEKDAY_ORDER.filter(d => batch.defaultWeekdays.includes(d))

                return (
                  <TableRow key={batch.id} hoverable>
                    <TableCell>
                      <Link
                        href={`/batches/${encodeURIComponent(batch.id)}`}
                        style={{ fontWeight: 700, color: 'var(--text-primary)' }}
                      >
                        {batch.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge tone="blue" size="sm">
                          {batch.classLevel}
                        </Badge>
                        <Badge tone="neutral" size="sm">
                          {formatMedium(batch.medium)}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="tabular-nums" style={{ fontWeight: 600 }}>
                        {formatTimeOfDay(batch.defaultStartTime)} –{' '}
                        {formatTimeOfDay(batch.defaultEndTime)}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {orderedDays.map(d => WEEKDAY_SHORT[d]).join(', ')} · {batch.timeZone}
                      </div>
                    </TableCell>
                    <TableCell>{formatTeacherSummary(batch)}</TableCell>
                    <TableCell numeric>{batch.activeStudentCount}</TableCell>
                    {isAdmin ? <TableCell numeric>{batch.planCount}</TableCell> : null}
                    <TableCell>
                      {isArchived ? (
                        <Badge tone="amber" size="sm" dot>
                          Archived
                        </Badge>
                      ) : (
                        <Badge tone="sage" size="sm" dot>
                          Active
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {isAdmin ? (
        <BatchFormModal
          open={createOpen}
          mode="create"
          onClose={() => setCreateOpen(false)}
        />
      ) : null}
    </div>
  )
}
