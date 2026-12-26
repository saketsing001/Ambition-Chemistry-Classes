'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey, isApiError } from '../../lib/api'
import { formatDateOnly, formatTimeOfDay } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type { StaffBatchDetail, StaffBatchListItem } from '../../lib/types'
import { BatchCourseworkPanel } from '../coursework/BatchCourseworkPanel'
import { BatchRosterPanel } from '../directory/BatchRosterPanel'
import {
  AccessDeniedState,
  ArchiveIcon,
  ArrowLeftIcon,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EditIcon,
  ErrorState,
  LoadingSkeleton,
  RestoreIcon,
  Tabs,
  useToast,
} from '../ui'
import { BatchClassesTab } from './BatchClassesTab'
import { BatchCalendarTab } from './BatchCalendarTab'
import { BatchFormModal } from './BatchFormModal'
import { FeePlansEditor } from './FeePlansEditor'
import { getStaffBatchErrorText, WEEKDAY_ORDER, WEEKDAY_SHORT } from './schedule-helpers'
import './batches.css'

type BatchTabId = 'timetable' | 'classes' | 'roster' | 'coursework' | 'details'

function parseTabId(raw: string | null): BatchTabId {
  if (raw === 'classes' || raw === 'roster' || raw === 'coursework' || raw === 'details') return raw
  return 'timetable'
}

export interface BatchDetailClientProps {
  batchId: string
}

export function BatchDetailClient({ batchId }: BatchDetailClientProps) {
  const { sessionScope, role, isAdmin } = useSession()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const activeTab = parseTabId(searchParams.get('tab'))
  const [editOpen, setEditOpen] = useState(false)
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const archiveKeyRef = useRef<{ action: 'archive' | 'restore'; key: string } | null>(null)

  const batchQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.batches.detail(sessionScope, batchId)
      : ['staff', 'batches', 'detail', batchId, 'unauth'],
    enabled: Boolean(sessionScope),
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchListItem>(`/staff/batches/${encodeURIComponent(batchId)}`, {
        signal,
      }),
  })

  const archiveMutation = useMutation({
    mutationFn: async (archived: boolean) => {
      const action = archived ? 'archive' : 'restore'
      if (!archiveKeyRef.current || archiveKeyRef.current.action !== action) {
        archiveKeyRef.current = {
          action,
          key: createIdempotencyKey(`batch-${action}`),
        }
      }
      return apiRequest<StaffBatchDetail>(`/staff/batches/${encodeURIComponent(batchId)}`, {
        method: 'PATCH',
        idempotencyKey: archiveKeyRef.current.key,
        body: { archived },
      })
    },
    onSuccess: async updated => {
      archiveKeyRef.current = null
      setArchiveConfirmOpen(false)
      setArchiveError(null)
      if (sessionScope) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(sessionScope) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(sessionScope) }),
        ])
      }
      notify({
        tone: 'success',
        title: updated.archivedAt ? 'Batch archived' : 'Batch restored',
        description: updated.archivedAt
          ? `${updated.name} is archived and hidden from active scheduling.`
          : `${updated.name} is active again.`,
      })
    },
    onError: error => {
      setArchiveError(getStaffBatchErrorText(error, 'Could not update batch status.'))
    },
  })

  function handleTabChange(nextTab: string) {
    const valid = parseTabId(nextTab)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', valid)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  if (!sessionScope || !role) {
    return (
      <div className="amb-card amb-card--padded-md">
        <LoadingSkeleton lines={6} height={24} />
      </div>
    )
  }

  if (batchQuery.isLoading) {
    return (
      <div>
        <div className="amb-batch-back-row">
          <Link href="/batches" className="amb-back-link">
            <ArrowLeftIcon size={16} />
            Back to batches
          </Link>
        </div>
        <div className="amb-card amb-card--padded-lg">
          <LoadingSkeleton lines={6} height={24} />
        </div>
      </div>
    )
  }

  if (batchQuery.isError || !batchQuery.data) {
    const denied =
      isApiError(batchQuery.error) && (batchQuery.error.isForbidden || batchQuery.error.isNotFound)

    return (
      <div>
        <div className="amb-batch-back-row">
          <Link href="/batches" className="amb-back-link">
            <ArrowLeftIcon size={16} />
            Back to batches
          </Link>
        </div>
        <div className="amb-card amb-card--padded-lg">
          {denied ? (
            <AccessDeniedState
              title="Batch not accessible"
              description={getStaffBatchErrorText(
                batchQuery.error,
                'This batch does not exist or you are not assigned to access it.',
              )}
              action={
                <Link href="/batches" className="amb-btn amb-btn--secondary amb-btn--sm">
                  Return to batches
                </Link>
              }
            />
          ) : (
            <ErrorState
              title="Unable to load batch"
              description={getStaffBatchErrorText(
                batchQuery.error,
                'Could not load batch details.',
              )}
              onRetry={() => void batchQuery.refetch()}
              retrying={batchQuery.isFetching}
            />
          )}
        </div>
      </div>
    )
  }

  const batch = batchQuery.data
  const isArchived = batch.archivedAt !== null
  const orderedDays = WEEKDAY_ORDER.filter(d => batch.defaultWeekdays.includes(d))

  return (
    <div>
      <div className="amb-batch-back-row">
        <Link href="/batches" className="amb-back-link">
          <ArrowLeftIcon size={16} />
          Back to batches
        </Link>
      </div>

      <section className="amb-batch-hero" aria-label="Batch summary">
        <div className="amb-batch-hero-top">
          <div style={{ minWidth: 0 }}>
            <h1 className="amb-batch-hero-title">{batch.name}</h1>
            <div className="amb-batch-badges">
              <Badge tone="blue">{batch.classLevel}</Badge>
              <Badge tone="neutral">
                {batch.medium === 'ENGLISH' ? 'English medium' : 'Hindi medium'}
              </Badge>
              {isArchived ? (
                <Badge tone="amber" dot>
                  Archived
                </Badge>
              ) : (
                <Badge tone="sage" dot>
                  Active
                </Badge>
              )}
            </div>
          </div>

          {isAdmin ? (
            <div className="amb-page-actions">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<EditIcon size={15} />}
                onClick={() => setEditOpen(true)}
              >
                Edit batch
              </Button>
              <Button
                variant={isArchived ? 'secondary' : 'danger'}
                size="sm"
                leftIcon={isArchived ? <RestoreIcon size={15} /> : <ArchiveIcon size={15} />}
                onClick={() => {
                  setArchiveError(null)
                  archiveKeyRef.current = null
                  setArchiveConfirmOpen(true)
                }}
              >
                {isArchived ? 'Restore' : 'Archive'}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="amb-batch-summary-grid">
          <div className="amb-batch-summary-item">
            <div className="amb-batch-summary-label">Default class time</div>
            <div className="amb-batch-summary-value">
              {formatTimeOfDay(batch.defaultStartTime)} – {formatTimeOfDay(batch.defaultEndTime)}
            </div>
          </div>
          <div className="amb-batch-summary-item">
            <div className="amb-batch-summary-label">Teaching weekdays</div>
            <div className="amb-batch-summary-value">
              {orderedDays.map(d => WEEKDAY_SHORT[d]).join(', ')}
            </div>
          </div>
          <div className="amb-batch-summary-item">
            <div className="amb-batch-summary-label">Date range</div>
            <div className="amb-batch-summary-value">
              {formatDateOnly(batch.startsOn)} –{' '}
              {batch.endsOn ? formatDateOnly(batch.endsOn) : 'Open-ended'}
            </div>
          </div>
          <div className="amb-batch-summary-item">
            <div className="amb-batch-summary-label">Time zone</div>
            <div className="amb-batch-summary-value">{batch.timeZone}</div>
          </div>
          <div className="amb-batch-summary-item">
            <div className="amb-batch-summary-label">Active students</div>
            <div className="amb-batch-summary-value">{batch.activeStudentCount}</div>
          </div>
        </div>
      </section>

      <Tabs
        ariaLabel="Batch sections"
        activeId={activeTab}
        onChange={handleTabChange}
        items={[
          { id: 'timetable', label: 'Timetable' },
          { id: 'classes', label: 'Classes' },
          { id: 'roster', label: 'Roster', count: batch.activeStudentCount },
          { id: 'coursework', label: 'Coursework' },
          { id: 'details', label: 'Details' },
        ]}
      >
        {activeTab === 'timetable' ? (
          <BatchCalendarTab batch={batch} />
        ) : activeTab === 'classes' ? (
          <BatchClassesTab key={batch.id} batch={batch} />
        ) : activeTab === 'roster' ? (
          <BatchRosterPanel batchId={batch.id} role={role} />
        ) : activeTab === 'coursework' ? (
          <BatchCourseworkPanel
            batchId={batch.id}
            role={role}
            batchTimeZone={batch.timeZone}
          />
        ) : (
          <div className="amb-stack">
            <Card>
              <CardHeader
                title="Batch defaults & schedule policy"
                subtitle="Applies to newly generated classes in this batch"
                action={
                  isAdmin ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<EditIcon size={14} />}
                      onClick={() => setEditOpen(true)}
                    >
                      Edit defaults
                    </Button>
                  ) : null
                }
              />

              <div className="amb-notice amb-notice--amber" style={{ marginBottom: 18 }}>
                <span>
                  Changes apply to future schedules. Existing classes keep their dates and times.
                </span>
              </div>

              <div className="amb-details-grid">
                <div className="amb-details-kv">
                  <span className="amb-details-k">Batch name</span>
                  <span className="amb-details-v">{batch.name}</span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Class level</span>
                  <span className="amb-details-v">{batch.classLevel}</span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Medium</span>
                  <span className="amb-details-v">
                    {batch.medium === 'ENGLISH' ? 'English' : 'Hindi'}
                  </span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Default class time</span>
                  <span className="amb-details-v">
                    {formatTimeOfDay(batch.defaultStartTime)} –{' '}
                    {formatTimeOfDay(batch.defaultEndTime)}
                  </span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Teaching weekdays</span>
                  <span className="amb-details-v">
                    {orderedDays.map(d => WEEKDAY_SHORT[d]).join(', ')}
                  </span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Start / End dates</span>
                  <span className="amb-details-v">
                    {formatDateOnly(batch.startsOn)} –{' '}
                    {batch.endsOn ? formatDateOnly(batch.endsOn) : 'Open-ended'}
                  </span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Time zone</span>
                  <span className="amb-details-v">{batch.timeZone}</span>
                </div>
                <div className="amb-details-kv">
                  <span className="amb-details-k">Assigned teachers</span>
                  <span className="amb-details-v">
                    {batch.teachers && batch.teachers.length > 0
                      ? batch.teachers.map(t => t.name?.trim() || 'Assigned teacher').join(', ')
                      : 'No teachers assigned'}
                  </span>
                </div>
              </div>
            </Card>

            {isAdmin ? (
              <FeePlansEditor
                batchId={batch.id}
                batchStartsOn={batch.startsOn}
                plans={batch.plans}
                role={role}
              />
            ) : null}
          </div>
        )}
      </Tabs>

      {isAdmin ? (
        <>
          <BatchFormModal
            open={editOpen}
            mode="edit"
            batch={batch}
            onClose={() => setEditOpen(false)}
          />

          <ConfirmDialog
            open={archiveConfirmOpen}
            title={isArchived ? 'Restore this batch?' : 'Archive this batch?'}
            description={
              <div className="amb-form-stack" style={{ gap: 10 }}>
                <p>
                  {isArchived
                    ? `${batch.name} will return to active scheduling and management.`
                    : `${batch.name} will be archived. Existing attendance, enrollment history, and sessions remain preserved, but new classes cannot be scheduled until it is restored.`}
                </p>
                {archiveError ? (
                  <div className="amb-notice amb-notice--error" role="alert">
                    <span>{archiveError}</span>
                  </div>
                ) : null}
              </div>
            }
            confirmLabel={isArchived ? 'Restore batch' : 'Archive batch'}
            destructive={!isArchived}
            loading={archiveMutation.isPending}
            onCancel={() => {
              if (!archiveMutation.isPending) setArchiveConfirmOpen(false)
            }}
            onConfirm={() => archiveMutation.mutate(!isArchived)}
          />
        </>
      ) : null}
    </div>
  )
}
