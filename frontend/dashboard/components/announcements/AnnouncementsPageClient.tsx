'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type { AnnouncementResult, SentAnnouncementItem, SentAnnouncementPage } from '../../lib/types'
import {
  AccessDeniedState,
  AnnouncementsIcon,
  Badge,
  Button,
  Card,
  CardHeader,
  CheckCircleIcon,
  EmptyState,
  ErrorState,
  InfoIcon,
  LoadingSkeleton,
  Modal,
  Pagination,
  PlusIcon,
  RefreshIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  XIcon,
} from '../ui'
import { ComposeAnnouncementModal } from './ComposeAnnouncementModal'
import './announcements.css'

const PAGE_SIZE = 25

function formatTargets(batchCount: number, studentCount: number): string {
  const b = `${batchCount} batch${batchCount === 1 ? '' : 'es'}`
  const s = `${studentCount} student${studentCount === 1 ? '' : 's'}`
  return `${b} · ${s}`
}

export function AnnouncementsPageClient() {
  const { role, sessionScope, isAdmin } = useSession()
  const [composeOpen, setComposeOpen] = useState(false)
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<SentAnnouncementItem | null>(null)
  const [lastPublished, setLastPublished] = useState<AnnouncementResult | null>(null)

  // Cursor pagination stack: index 0 = first page (null cursor).
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null])
  const currentCursor = cursorStack[cursorStack.length - 1] ?? null

  // Safely read ?compose=1 on mount (no useSearchParams Suspense requirement).
  useEffect(() => {
    if (!isAdmin || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('compose') === '1') {
      setComposeOpen(true)
    }
  }, [isAdmin])

  const historyQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.announcements.list(sessionScope, { limit: PAGE_SIZE, cursor: currentCursor })
      : ['announcements', 'disabled'],
    queryFn: ({ signal }) =>
      apiRequest<SentAnnouncementPage>('/staff/announcements', {
        query: {
          limit: PAGE_SIZE,
          cursor: currentCursor ?? undefined,
        },
        signal,
      }),
    enabled: Boolean(isAdmin && sessionScope),
  })

  if (role !== 'ADMIN' || !sessionScope) {
    return (
      <div className="amb-ann-page">
        <AccessDeniedState
          title="Admin access required"
          description="Announcements history and publishing are restricted to administrators."
          action={
            <Link href="/" className="amb-btn amb-btn--secondary amb-btn--sm">
              Back to overview
            </Link>
          }
        />
      </div>
    )
  }

  const items = historyQuery.data?.items ?? []
  const total = historyQuery.data?.total ?? null
  const nextCursor = historyQuery.data?.nextCursor ?? null

  function handleNextPage() {
    if (!nextCursor || historyQuery.isFetching) return
    setCursorStack((prev) => [...prev, nextCursor])
  }

  function handlePreviousPage() {
    if (cursorStack.length <= 1 || historyQuery.isFetching) return
    setCursorStack((prev) => prev.slice(0, -1))
  }

  function handlePublished(result: AnnouncementResult) {
    setLastPublished(result)
    setComposeOpen(false)
    // Jump back to page 1 so the newly queued announcement appears at the top.
    setCursorStack([null])
    if (typeof window !== 'undefined' && window.location.search.includes('compose=1')) {
      const url = new URL(window.location.href)
      url.searchParams.delete('compose')
      window.history.replaceState({}, '', `${url.pathname}${url.search}`)
    }
  }

  const isForbidden = isApiError(historyQuery.error) && historyQuery.error.isForbidden

  return (
    <div className="amb-ann-page">
      <div className="amb-page-header" style={{ marginBottom: 4 }}>
        <div className="amb-page-header-copy">
          <h1 className="amb-page-title">Announcements</h1>
          <p className="amb-page-subtitle">
            Publish targeted updates to active batches or individual students and review queued
            announcements.
          </p>
        </div>
        <div className="amb-page-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void historyQuery.refetch()}
            loading={historyQuery.isFetching && !historyQuery.isLoading}
            leftIcon={<RefreshIcon size={15} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            leftIcon={<PlusIcon size={16} />}
            onClick={() => setComposeOpen(true)}
          >
            New announcement
          </Button>
        </div>
      </div>

      {lastPublished ? (
        <div className="amb-ann-banner" role="status" aria-live="polite">
          <div className="amb-ann-banner-main">
            <CheckCircleIcon size={20} className="amb-ann-banner-icon" />
            <div>
              <div className="amb-ann-banner-title">
                Accepted for publishing. Notice delivery runs asynchronously.
              </div>
              <div className="amb-ann-banner-desc">
                <strong>{lastPublished.title}</strong> has been queued. Overlapping batch and
                individual targets were deduplicated server-side to compute the distinct active
                audience count below.
              </div>
              <div className="amb-ann-banner-metrics">
                <span className="amb-ann-metric-pill">
                  {lastPublished.batchTargetCount} batch target
                  {lastPublished.batchTargetCount === 1 ? '' : 's'}
                </span>
                <span className="amb-ann-metric-pill">
                  {lastPublished.studentTargetCount} student target
                  {lastPublished.studentTargetCount === 1 ? '' : 's'}
                </span>
                <span className="amb-ann-metric-pill">
                  {lastPublished.distinctActiveAudienceCount} distinct active audience
                </span>
              </div>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLastPublished(null)}
            aria-label="Dismiss confirmation banner"
            leftIcon={<XIcon size={15} />}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

      <div className="amb-ann-note">
        <InfoIcon size={17} className="amb-ann-note-icon" />
        <span>
          Status reflects acceptance into the publishing delivery queue. This dashboard does not
          report SMS, push, or external delivery confirmations.
        </span>
      </div>

      <Card padding="none">
        <div style={{ padding: '20px 24px 0' }}>
          <CardHeader
            title="Sent announcement history"
            subtitle={
              typeof total === 'number'
                ? `${total} total announcement${total === 1 ? '' : 's'} recorded`
                : 'Newest announcements first'
            }
          />
        </div>

        {historyQuery.isLoading ? (
          <div style={{ padding: '20px 24px 28px' }}>
            <LoadingSkeleton lines={5} height={24} />
          </div>
        ) : isForbidden ? (
          <AccessDeniedState
            title="Access denied"
            description="Your session is not permitted to view announcement history."
          />
        ) : historyQuery.isError ? (
          <ErrorState
            title="Unable to load announcements"
            description={
              isApiError(historyQuery.error)
                ? historyQuery.error.message
                : 'Please check your connection and try again.'
            }
            onRetry={() => void historyQuery.refetch()}
            retrying={historyQuery.isFetching}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<AnnouncementsIcon size={22} />}
            title="No announcements yet"
            description="Publish your first update to active batches or individual students."
            action={
              <Button
                variant="primary"
                leftIcon={<PlusIcon size={16} />}
                onClick={() => setComposeOpen(true)}
              >
                New announcement
              </Button>
            }
          />
        ) : (
          <>
            <Table aria-label="Sent announcement history">
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Announcement</TableHeaderCell>
                  <TableHeaderCell>Targets</TableHeaderCell>
                  <TableHeaderCell>Author</TableHeaderCell>
                  <TableHeaderCell>Published</TableHeaderCell>
                  <TableHeaderCell>Queue status</TableHeaderCell>
                  <TableHeaderCell align="right">Details</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id} hoverable>
                    <TableCell className="amb-ann-title-cell">
                      <div className="amb-ann-row-title">{item.title}</div>
                      <div className="amb-ann-row-preview">{item.body}</div>
                    </TableCell>
                    <TableCell>
                      <div className="amb-ann-target-text tabular-nums">
                        {formatTargets(item.batchTargetCount, item.studentTargetCount)}
                      </div>
                      <div className="amb-ann-meta-sub">Duplicates merged automatically</div>
                    </TableCell>
                    <TableCell>{item.authorName?.trim() || 'Admin'}</TableCell>
                    <TableCell className="tabular-nums amb-ann-nowrap">
                      {formatDateTime(item.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge tone="blue" dot size="sm">
                        Published to delivery queue
                      </Badge>
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedAnnouncement(item)}
                      >
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div style={{ padding: '0 24px 20px' }}>
              <Pagination
                total={total}
                currentCount={items.length}
                page={cursorStack.length}
                hasPrevious={cursorStack.length > 1}
                hasNext={Boolean(nextCursor)}
                loading={historyQuery.isFetching}
                itemLabel="announcements"
                onPrevious={handlePreviousPage}
                onNext={handleNextPage}
              />
            </div>
          </>
        )}
      </Card>

      <ComposeAnnouncementModal
        open={composeOpen}
        sessionScope={sessionScope}
        onClose={() => setComposeOpen(false)}
        onPublished={handlePublished}
      />

      <Modal
        open={Boolean(selectedAnnouncement)}
        onClose={() => setSelectedAnnouncement(null)}
        size="md"
        title={selectedAnnouncement?.title ?? 'Announcement'}
        description={
          selectedAnnouncement
            ? `Queued ${formatDateTime(selectedAnnouncement.createdAt)} · ${selectedAnnouncement.authorName?.trim() || 'Admin'}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setSelectedAnnouncement(null)}>
            Close
          </Button>
        }
      >
        {selectedAnnouncement ? (
          <div>
            <div className="amb-ann-detail-body">{selectedAnnouncement.body}</div>
            <div className="amb-ann-detail-meta tabular-nums">
              <Badge tone="blue" dot size="sm">
                Published to delivery queue
              </Badge>
              <span>
                {formatTargets(
                  selectedAnnouncement.batchTargetCount,
                  selectedAnnouncement.studentTargetCount,
                )}
              </span>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
