'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import type {
  AssignmentItem,
  SessionScope,
  StaffSubmissionItem,
  StaffSubmissionList,
  SubmissionRecord,
} from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  Button,
  CheckCircleIcon,
  ConfirmDialog,
  DownloadIcon,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useToast,
  XIcon,
} from '../ui'
import { downloadPrivateAsset, safeTimeZoneLabel } from './coursework-utils'

const PAGE_SIZE = 25

export interface AssignmentSubmissionsDrawerProps {
  assignment: AssignmentItem | null
  batchTimeZone?: string
  sessionScope: SessionScope
  onClose: () => void
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function AssignmentSubmissionsDrawer({
  assignment,
  batchTimeZone,
  sessionScope,
  onClose,
}: AssignmentSubmissionsDrawerProps) {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const titleId = useId()
  const drawerRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const resolvedTz = safeTimeZoneLabel(batchTimeZone)

  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null])
  const [downloadingAssetId, setDownloadingAssetId] = useState<string | null>(null)
  const [confirmTarget, setConfirmTarget] = useState<StaffSubmissionItem | null>(null)

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null

  // Reset pagination whenever a different assignment is opened.
  useEffect(() => {
    setCursorStack([null])
    setConfirmTarget(null)
  }, [assignment?.id])

  // Accessible dialog focus trap & Escape handler (yields to ConfirmDialog when open).
  useEffect(() => {
    if (!assignment) return
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusTimer = window.setTimeout(() => {
      const drawer = drawerRef.current
      if (!drawer) return
      const firstFocusable = drawer.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
      if (firstFocusable) firstFocusable.focus()
      else drawer.focus()
    }, 0)

    function handleKeyDown(event: KeyboardEvent) {
      if (confirmTarget) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const drawer = drawerRef.current
      if (!drawer) return
      const items = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !drawer.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !drawer.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocusRef.current?.focus?.()
    }
  }, [assignment, confirmTarget, onClose])

  const submissionsQuery = useQuery({
    queryKey: assignment
      ? queryKeys.assignments.submissions(sessionScope, assignment.id, {
          limit: PAGE_SIZE,
          cursor: currentCursor,
        })
      : ['assignments', 'disabled'],
    queryFn: ({ signal }) =>
      apiRequest<StaffSubmissionList>(
        `/staff/assignments/${encodeURIComponent(assignment!.id)}/submissions`,
        {
          query: {
            limit: PAGE_SIZE,
            cursor: currentCursor ?? undefined,
          },
          signal,
        },
      ),
    enabled: Boolean(assignment),
  })

  const completeMutation = useMutation({
    mutationFn: ({ assignmentId, studentId }: { assignmentId: string; studentId: string }) =>
      apiRequest<SubmissionRecord>(
        `/staff/assignments/${encodeURIComponent(assignmentId)}/submissions/${encodeURIComponent(studentId)}/completion`,
        {
          method: 'PUT',
        },
      ),
    retry: false,
    onSuccess: (updated) => {
      if (assignment) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.assignments.submissions(sessionScope, assignment.id, {
            limit: PAGE_SIZE,
            cursor: currentCursor,
          }),
        })
        void queryClient.invalidateQueries({ queryKey: queryKeys.assignments.all(sessionScope) })
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(sessionScope) })
      setConfirmTarget(null)
      notify({
        tone: 'success',
        title: 'Submission marked completed',
        description: `Completed ${formatDateTime(updated.completedAt, resolvedTz)}.`,
      })
    },
    onError: (err) => {
      setConfirmTarget(null)
      if (isApiError(err) && err.isConflict) {
        if (assignment) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.assignments.submissions(sessionScope, assignment.id, {
              limit: PAGE_SIZE,
              cursor: currentCursor,
            }),
          })
        }
        notify({
          tone: 'warning',
          title: 'Submission state already changed',
          description: err.message,
        })
        return
      }
      notify({
        tone: 'error',
        title: 'Could not mark submission completed',
        description: isApiError(err) ? err.message : 'Please try again.',
      })
    },
  })

  if (!assignment) return null

  const items = submissionsQuery.data?.items ?? []
  const total = submissionsQuery.data?.total ?? null
  const nextCursor = submissionsQuery.data?.nextCursor ?? null
  const isDenied =
    isApiError(submissionsQuery.error) &&
    (submissionsQuery.error.isForbidden || submissionsQuery.error.isNotFound)

  async function handleDownload(assetId: string) {
    if (downloadingAssetId) return
    setDownloadingAssetId(assetId)
    try {
      await downloadPrivateAsset(assetId)
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Download failed',
        description: isApiError(err)
          ? err.message
          : 'Unable to download this private file right now.',
      })
    } finally {
      setDownloadingAssetId(null)
    }
  }

  return (
    <>
      <div
        className="amb-cw-drawer-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !completeMutation.isPending) {
            onClose()
          }
        }}
      >
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="amb-cw-drawer"
        >
          <div className="amb-cw-drawer-header">
            <div style={{ minWidth: 0 }}>
              <h2 id={titleId} className="amb-cw-drawer-title">
                {assignment.title}
              </h2>
              <p className="amb-cw-drawer-subtitle">
                Due {formatDateTime(assignment.dueAt, resolvedTz)} ({resolvedTz})
                {typeof total === 'number'
                  ? ` · ${total} submission${total === 1 ? '' : 's'}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              className="amb-modal-close"
              onClick={onClose}
              aria-label="Close submissions drawer"
            >
              <XIcon size={18} />
            </button>
          </div>

          <div className="amb-cw-drawer-body">
            <div className="amb-cw-drawer-section">
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: 'var(--text-secondary)',
                }}
              >
                Instructions
              </div>
              <p className="amb-cw-drawer-instructions">{assignment.instructions}</p>
              {assignment.assetId ? (
                <div style={{ marginTop: 12 }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleDownload(assignment.assetId!)}
                    loading={downloadingAssetId === assignment.assetId}
                    leftIcon={<DownloadIcon size={14} />}
                  >
                    Download prompt attachment
                  </Button>
                </div>
              ) : null}
            </div>

            <div>
              <h3
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  marginBottom: 10,
                }}
              >
                Student submissions
              </h3>

              {submissionsQuery.isLoading ? (
                <LoadingSkeleton lines={4} height={28} />
              ) : isDenied ? (
                <AccessDeniedState
                  title="Access unavailable"
                  description="You do not have permission to view submissions for this assignment."
                />
              ) : submissionsQuery.isError ? (
                <ErrorState
                  compact
                  title="Unable to load submissions"
                  description={
                    isApiError(submissionsQuery.error)
                      ? submissionsQuery.error.message
                      : 'Please try again.'
                  }
                  onRetry={() => void submissionsQuery.refetch()}
                  retrying={submissionsQuery.isFetching}
                />
              ) : items.length === 0 ? (
                <EmptyState
                  compact
                  title="No submissions yet"
                  description="Enrolled students can upload their homework before the deadline."
                />
              ) : (
                <div
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-metric)',
                    overflow: 'hidden',
                  }}
                >
                  <Table compact aria-label="Assignment submissions">
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Student</TableHeaderCell>
                        <TableHeaderCell>Submitted</TableHeaderCell>
                        <TableHeaderCell>Status</TableHeaderCell>
                        <TableHeaderCell align="right">Actions</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {items.map((sub) => {
                        const isCompleted = sub.status === 'COMPLETED'
                        return (
                          <TableRow key={sub.enrollmentId} hoverable>
                            <TableCell>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {sub.studentName?.trim() || 'Student'}
                              </div>
                              {isCompleted && sub.completedAt ? (
                                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                                  Done {formatDateTime(sub.completedAt, resolvedTz)}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {formatDateTime(sub.submittedAt, resolvedTz)}
                            </TableCell>
                            <TableCell>
                              <Badge tone={isCompleted ? 'sage' : 'amber'} size="sm" dot>
                                {isCompleted ? 'Completed' : 'Submitted'}
                              </Badge>
                            </TableCell>
                            <TableCell align="right">
                              <div
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  flexWrap: 'wrap',
                                  justifyContent: 'flex-end',
                                }}
                              >
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handleDownload(sub.assetId)}
                                  loading={downloadingAssetId === sub.assetId}
                                  leftIcon={<DownloadIcon size={14} />}
                                >
                                  File
                                </Button>
                                {!isCompleted ? (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => setConfirmTarget(sub)}
                                    disabled={completeMutation.isPending}
                                    leftIcon={<CheckCircleIcon size={14} />}
                                  >
                                    Mark completed
                                  </Button>
                                ) : null}
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                  <div style={{ padding: '0 16px 14px' }}>
                    <Pagination
                      total={total}
                      currentCount={items.length}
                      page={cursorStack.length}
                      hasPrevious={cursorStack.length > 1}
                      hasNext={Boolean(nextCursor)}
                      loading={submissionsQuery.isFetching}
                      itemLabel="submissions"
                      onPrevious={() => {
                        if (cursorStack.length <= 1 || submissionsQuery.isFetching) return
                        setCursorStack((prev) => prev.slice(0, -1))
                      }}
                      onNext={() => {
                        if (!nextCursor || submissionsQuery.isFetching) return
                        setCursorStack((prev) => [...prev, nextCursor])
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="amb-cw-drawer-footer">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Mark submission completed?"
        description={
          confirmTarget
            ? `Mark ${confirmTarget.studentName?.trim() || 'this student'}'s submission for "${assignment.title}" as completed. This records your review in the audit log and does not assign numeric marks.`
            : ''
        }
        confirmLabel="Mark completed"
        loading={completeMutation.isPending}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (!confirmTarget) return
          completeMutation.mutate({
            assignmentId: assignment.id,
            studentId: confirmTarget.studentId,
          })
        }}
      />
    </>
  )
}
