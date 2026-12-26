'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  AssignmentItem,
  AssignmentList,
  MaterialList,
  StaffRole,
} from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  BookOpenIcon,
  Button,
  Card,
  CardHeader,
  DownloadIcon,
  EmptyState,
  ErrorState,
  FileIcon,
  IconTile,
  LoadingSkeleton,
  Pagination,
  PlusIcon,
  RefreshIcon,
  Tabs,
  useToast,
} from '../ui'
import { AssignmentSubmissionsDrawer } from './AssignmentSubmissionsDrawer'
import { downloadPrivateAsset, safeTimeZoneLabel } from './coursework-utils'
import { PublishAssignmentModal } from './PublishAssignmentModal'
import { PublishMaterialModal } from './PublishMaterialModal'
import './coursework.css'

const PAGE_SIZE = 20

export interface BatchCourseworkPanelProps {
  batchId: string
  role: StaffRole
  batchTimeZone?: string
}

export function BatchCourseworkPanel({
  batchId,
  role,
  batchTimeZone,
}: BatchCourseworkPanelProps) {
  const { sessionScope } = useSession()
  const { notify } = useToast()
  const resolvedTz = safeTimeZoneLabel(batchTimeZone)

  const [activeTab, setActiveTab] = useState<'materials' | 'assignments'>('materials')
  const [materialCursors, setMaterialCursors] = useState<Array<string | null>>([null])
  const [assignmentCursors, setAssignmentCursors] = useState<Array<string | null>>([null])
  const [publishMaterialOpen, setPublishMaterialOpen] = useState(false)
  const [publishAssignmentOpen, setPublishAssignmentOpen] = useState(false)
  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentItem | null>(null)
  const [downloadingAssetId, setDownloadingAssetId] = useState<string | null>(null)

  const isStaff = role === 'ADMIN' || role === 'TEACHER'
  const materialCursor = materialCursors[materialCursors.length - 1] ?? null
  const assignmentCursor = assignmentCursors[assignmentCursors.length - 1] ?? null

  useEffect(() => {
    setMaterialCursors([null])
    setAssignmentCursors([null])
    setSelectedAssignment(null)
  }, [batchId])

  const materialsQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.batches.materials(sessionScope, batchId, {
          limit: PAGE_SIZE,
          cursor: materialCursor,
        })
      : ['batches', 'materials', 'disabled'],
    queryFn: ({ signal }) =>
      apiRequest<MaterialList>(`/batches/${encodeURIComponent(batchId)}/materials`, {
        query: {
          limit: PAGE_SIZE,
          cursor: materialCursor ?? undefined,
        },
        signal,
      }),
    enabled: Boolean(sessionScope && isStaff && batchId),
  })

  const assignmentsQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.batches.assignments(sessionScope, batchId, {
          limit: PAGE_SIZE,
          cursor: assignmentCursor,
        })
      : ['batches', 'assignments', 'disabled'],
    queryFn: ({ signal }) =>
      apiRequest<AssignmentList>(`/batches/${encodeURIComponent(batchId)}/assignments`, {
        query: {
          limit: PAGE_SIZE,
          cursor: assignmentCursor ?? undefined,
        },
        signal,
      }),
    enabled: Boolean(sessionScope && isStaff && batchId),
  })

  if (!isStaff || !sessionScope) {
    return (
      <AccessDeniedState
        title="Access denied"
        description="Coursework management is available only to admins and assigned teachers."
      />
    )
  }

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

  const materials = materialsQuery.data?.items ?? []
  const materialsNext = materialsQuery.data?.nextCursor ?? null
  const materialsDenied =
    isApiError(materialsQuery.error) &&
    (materialsQuery.error.isForbidden || materialsQuery.error.isNotFound)

  const assignments = assignmentsQuery.data?.items ?? []
  const assignmentsNext = assignmentsQuery.data?.nextCursor ?? null
  const assignmentsDenied =
    isApiError(assignmentsQuery.error) &&
    (assignmentsQuery.error.isForbidden || assignmentsQuery.error.isNotFound)

  const scopeDenied = materialsDenied || assignmentsDenied

  if (scopeDenied) {
    return (
      <Card>
        <AccessDeniedState
          title="Batch coursework unavailable"
          description="This batch could not be found or you are not currently assigned to manage its coursework."
        />
      </Card>
    )
  }

  const nowMs = Date.now()

  return (
    <div className="amb-cw-panel">
      <div className="amb-cw-toolbar">
        <Tabs
          ariaLabel="Coursework sections"
          activeId={activeTab}
          onChange={(id) => setActiveTab(id === 'assignments' ? 'assignments' : 'materials')}
          items={[
            {
              id: 'materials',
              label: 'Study Materials',
              count:
                materialsQuery.isSuccess && materialCursors.length === 1 && !materialsNext
                  ? materials.length
                  : undefined,
            },
            {
              id: 'assignments',
              label: 'Assignments',
              count:
                assignmentsQuery.isSuccess && assignmentCursors.length === 1 && !assignmentsNext
                  ? assignments.length
                  : undefined,
            },
          ]}
        />
        <div className="amb-cw-toolbar-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeTab === 'materials') void materialsQuery.refetch()
              else void assignmentsQuery.refetch()
            }}
            loading={
              activeTab === 'materials'
                ? materialsQuery.isFetching && !materialsQuery.isLoading
                : assignmentsQuery.isFetching && !assignmentsQuery.isLoading
            }
            leftIcon={<RefreshIcon size={15} />}
          >
            Refresh
          </Button>
          {activeTab === 'materials' ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<PlusIcon size={15} />}
              onClick={() => setPublishMaterialOpen(true)}
            >
              Publish material
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<PlusIcon size={15} />}
              onClick={() => setPublishAssignmentOpen(true)}
            >
              Publish assignment
            </Button>
          )}
        </div>
      </div>

      {activeTab === 'materials' ? (
        <Card padding="none">
          <div style={{ padding: '20px 24px 0' }}>
            <CardHeader
              title="Study materials"
              subtitle="Private PDF notes and image handouts published to active batch members."
            />
          </div>

          {materialsQuery.isLoading ? (
            <div style={{ padding: '20px 24px 28px' }}>
              <LoadingSkeleton lines={4} height={48} />
            </div>
          ) : materialsQuery.isError ? (
            <ErrorState
              compact
              title="Unable to load study materials"
              description={
                isApiError(materialsQuery.error)
                  ? materialsQuery.error.message
                  : 'Please check your connection and try again.'
              }
              onRetry={() => void materialsQuery.refetch()}
              retrying={materialsQuery.isFetching}
            />
          ) : materials.length === 0 ? (
            <EmptyState
              compact
              icon={<FileIcon size={22} />}
              title="No study materials published"
              description="Upload a private PDF or image note for students in this batch."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<PlusIcon size={15} />}
                  onClick={() => setPublishMaterialOpen(true)}
                >
                  Publish material
                </Button>
              }
            />
          ) : (
            <>
              <div className="amb-cw-list" role="list" aria-label="Study materials">
                {materials.map((item) => (
                  <div key={item.id} className="amb-cw-item" role="listitem">
                    <div className="amb-cw-item-main">
                      <IconTile tone="blue" size="md">
                        <FileIcon size={19} />
                      </IconTile>
                      <div className="amb-cw-item-copy">
                        <div className="amb-cw-item-title">{item.title}</div>
                        <div className="amb-cw-item-meta">
                          <span>Published {formatDateTime(item.publishedAt, resolvedTz)}</span>
                          <Badge tone="neutral" size="sm">
                            Private file
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="amb-cw-item-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleDownload(item.assetId)}
                        loading={downloadingAssetId === item.assetId}
                        leftIcon={<DownloadIcon size={14} />}
                      >
                        Download
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ padding: '0 24px 20px' }}>
                <Pagination
                  currentCount={materials.length}
                  page={materialCursors.length}
                  hasPrevious={materialCursors.length > 1}
                  hasNext={Boolean(materialsNext)}
                  loading={materialsQuery.isFetching}
                  itemLabel="materials"
                  onPrevious={() => {
                    if (materialCursors.length <= 1 || materialsQuery.isFetching) return
                    setMaterialCursors((prev) => prev.slice(0, -1))
                  }}
                  onNext={() => {
                    if (!materialsNext || materialsQuery.isFetching) return
                    setMaterialCursors((prev) => [...prev, materialsNext])
                  }}
                />
              </div>
            </>
          )}
        </Card>
      ) : (
        <Card padding="none">
          <div style={{ padding: '20px 24px 0' }}>
            <CardHeader
              title="Assignments"
              subtitle={`Deadlines shown in ${resolvedTz}. Select an assignment to review submissions and mark completion.`}
            />
          </div>

          {assignmentsQuery.isLoading ? (
            <div style={{ padding: '20px 24px 28px' }}>
              <LoadingSkeleton lines={4} height={56} />
            </div>
          ) : assignmentsQuery.isError ? (
            <ErrorState
              compact
              title="Unable to load assignments"
              description={
                isApiError(assignmentsQuery.error)
                  ? assignmentsQuery.error.message
                  : 'Please check your connection and try again.'
              }
              onRetry={() => void assignmentsQuery.refetch()}
              retrying={assignmentsQuery.isFetching}
            />
          ) : assignments.length === 0 ? (
            <EmptyState
              compact
              icon={<BookOpenIcon size={22} />}
              title="No assignments published"
              description="Publish homework instructions and a deadline for enrolled students."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<PlusIcon size={15} />}
                  onClick={() => setPublishAssignmentOpen(true)}
                >
                  Publish assignment
                </Button>
              }
            />
          ) : (
            <>
              <div className="amb-cw-list" role="list" aria-label="Assignments">
                {assignments.map((item) => {
                  const isPastDue = Date.parse(item.dueAt) < nowMs
                  return (
                    <div key={item.id} className="amb-cw-item" role="listitem">
                      <div className="amb-cw-item-main">
                        <IconTile tone="amber" size="md">
                          <BookOpenIcon size={19} />
                        </IconTile>
                        <div className="amb-cw-item-copy">
                          <div className="amb-cw-item-title">{item.title}</div>
                          <div className="amb-cw-item-desc">{item.instructions}</div>
                          <div className="amb-cw-item-meta">
                            <span>Due {formatDateTime(item.dueAt, resolvedTz)}</span>
                            <Badge tone={isPastDue ? 'neutral' : 'amber'} size="sm">
                              {isPastDue ? 'Past deadline' : 'Open'}
                            </Badge>
                            {item.assetId ? (
                              <Badge tone="blue" size="sm">
                                Attachment included
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="amb-cw-item-actions">
                        {item.assetId ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleDownload(item.assetId!)}
                            loading={downloadingAssetId === item.assetId}
                            leftIcon={<DownloadIcon size={14} />}
                          >
                            Prompt
                          </Button>
                        ) : null}
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setSelectedAssignment(item)}
                        >
                          Submissions
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div style={{ padding: '0 24px 20px' }}>
                <Pagination
                  currentCount={assignments.length}
                  page={assignmentCursors.length}
                  hasPrevious={assignmentCursors.length > 1}
                  hasNext={Boolean(assignmentsNext)}
                  loading={assignmentsQuery.isFetching}
                  itemLabel="assignments"
                  onPrevious={() => {
                    if (assignmentCursors.length <= 1 || assignmentsQuery.isFetching) return
                    setAssignmentCursors((prev) => prev.slice(0, -1))
                  }}
                  onNext={() => {
                    if (!assignmentsNext || assignmentsQuery.isFetching) return
                    setAssignmentCursors((prev) => [...prev, assignmentsNext])
                  }}
                />
              </div>
            </>
          )}
        </Card>
      )}

      <PublishMaterialModal
        open={publishMaterialOpen}
        batchId={batchId}
        sessionScope={sessionScope}
        onClose={() => setPublishMaterialOpen(false)}
        onPublished={() => setMaterialCursors([null])}
      />

      <PublishAssignmentModal
        open={publishAssignmentOpen}
        batchId={batchId}
        batchTimeZone={resolvedTz}
        sessionScope={sessionScope}
        onClose={() => setPublishAssignmentOpen(false)}
        onPublished={() => setAssignmentCursors([null])}
      />

      <AssignmentSubmissionsDrawer
        assignment={selectedAssignment}
        batchTimeZone={resolvedTz}
        sessionScope={sessionScope}
        onClose={() => setSelectedAssignment(null)}
      />
    </div>
  )
}
