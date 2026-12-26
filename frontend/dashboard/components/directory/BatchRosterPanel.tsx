'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate, formatInitials } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type { BatchRosterPage, StaffRole } from '../../lib/types'
import {
  AccessDeniedState,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  InfoIcon,
  Input,
  LoadingSkeleton,
  Pagination,
  RefreshIcon,
  SearchIcon,
  Select,
  StudentsIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  XIcon,
} from '../ui'
import { getSearchPlaceholder, PAGE_SIZE_OPTIONS } from './status'
import './directory.css'

export interface BatchRosterPanelProps {
  batchId: string
  role: StaffRole
}

export function BatchRosterPanel({ batchId, role }: BatchRosterPanelProps) {
  const scope = useSessionScope()
  const isAdmin = role === 'ADMIN'

  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [limit, setLimit] = useState(25)
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null])

  // Debounce search input and reset cursor stack whenever search changes.
  useEffect(() => {
    const trimmed = searchDraft.trim()
    if (trimmed === appliedSearch) return
    const timer = window.setTimeout(() => {
      setAppliedSearch(trimmed)
      setCursorStack([null])
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchDraft, appliedSearch])

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null
  const pageNumber = cursorStack.length

  const rosterQuery = useQuery({
    queryKey: queryKeys.batches.roster(scope, batchId, {
      search: appliedSearch || undefined,
      limit,
      cursor: currentCursor,
    }),
    queryFn: ({ signal }) =>
      apiRequest<BatchRosterPage>(`/staff/batches/${encodeURIComponent(batchId)}/roster`, {
        query: {
          search: appliedSearch || undefined,
          limit,
          cursor: currentCursor,
        },
        signal,
      }),
    enabled: Boolean(batchId),
  })

  function handleSearchClear() {
    setSearchDraft('')
    setAppliedSearch('')
    setCursorStack([null])
  }

  function handleLimitChange(nextValue: string) {
    const parsed = Number(nextValue)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    setLimit(parsed)
    setCursorStack([null])
  }

  function handleNextPage() {
    const nextCursor = rosterQuery.data?.nextCursor
    if (!nextCursor) return
    setCursorStack(prev => [...prev, nextCursor])
  }

  function handlePreviousPage() {
    setCursorStack(prev => (prev.length > 1 ? prev.slice(0, -1) : prev))
  }

  const timeZone = rosterQuery.data?.batch.timeZone ?? 'Asia/Kolkata'

  if (rosterQuery.isError) {
    const err = rosterQuery.error
    if (isApiError(err) && err.isForbidden) {
      return (
        <Card padding="md">
          <AccessDeniedState
            title="Roster access denied"
            description="You are not assigned to this batch and cannot view its enrolled students."
          />
        </Card>
      )
    }
    if (isApiError(err) && err.isNotFound) {
      return (
        <Card padding="md">
          <EmptyState
            icon={<StudentsIcon size={22} />}
            title="Batch not found"
            description="This batch could not be found or is no longer available."
          />
        </Card>
      )
    }
    return (
      <Card padding="md">
        <ErrorState
          title="Unable to load batch roster"
          description={isApiError(err) ? err.message : 'Please check your connection and try again.'}
          onRetry={() => void rosterQuery.refetch()}
          retrying={rosterQuery.isFetching}
        />
      </Card>
    )
  }

  const data = rosterQuery.data
  const items = data?.items ?? []
  const total = data?.total ?? null

  return (
    <div className="amb-stack">
      <Card padding="md">
        <div className="amb-roster-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 className="amb-card-title">Active batch roster</h3>
              {typeof total === 'number' ? (
                <span className="amb-roster-total-pill" aria-live="polite">
                  {total} active {total === 1 ? 'student' : 'students'}
                </span>
              ) : null}
            </div>
            <p className="amb-card-subtitle" style={{ marginTop: 4 }}>
              Server-verified active enrollments for this batch ({timeZone}).
            </p>
          </div>

          <div className="amb-dir-refresh-row">
            <Link
              href={`/attendance?batchId=${encodeURIComponent(batchId)}`}
              className="amb-btn amb-btn--secondary amb-btn--sm"
            >
              Batch attendance
            </Link>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RefreshIcon size={15} />}
              onClick={() => void rosterQuery.refetch()}
              loading={rosterQuery.isFetching && !rosterQuery.isLoading}
            >
              Refresh
            </Button>
          </div>
        </div>

        <div className="amb-dir-note amb-dir-note--info" style={{ marginTop: 14 }}>
          <span className="amb-dir-note-icon" aria-hidden="true">
            <InfoIcon size={16} />
          </span>
          <span>
            Only <strong>active enrolled</strong> students are included in roster totals. Pending,
            upcoming, expired, and withdrawn choices are excluded. Active membership depends on{' '}
            <code>startsAt</code> and <code>endsAt</code>, even if the choice has a{' '}
            <code>closedAt</code> timestamp.
          </span>
        </div>

        <div className="amb-roster-controls" style={{ marginTop: 16 }}>
          <div className="amb-dir-search-box amb-roster-search">
            <Input
              label="Search roster"
              placeholder={getSearchPlaceholder(role)}
              prefixIcon={<SearchIcon size={16} />}
              value={searchDraft}
              style={searchDraft ? { paddingRight: 40 } : undefined}
              onChange={event => setSearchDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  const trimmed = searchDraft.trim()
                  if (trimmed !== appliedSearch) {
                    setAppliedSearch(trimmed)
                    setCursorStack([null])
                  }
                }
              }}
              aria-label="Search enrolled students in this batch"
            />
            {searchDraft ? (
              <button
                type="button"
                className="amb-dir-search-clear"
                onClick={handleSearchClear}
                aria-label="Clear roster search"
              >
                <XIcon size={15} />
              </button>
            ) : null}
          </div>

          <Select
            label="Rows per page"
            containerClassName="amb-roster-limit"
            options={PAGE_SIZE_OPTIONS}
            value={String(limit)}
            onChange={event => handleLimitChange(event.target.value)}
          />
        </div>
      </Card>

      <Card padding="none" className="amb-dir-card-flush">
        {rosterQuery.isLoading ? (
          <div className="amb-dir-loading-pad">
            <LoadingSkeleton lines={5} height={24} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<StudentsIcon size={22} />}
            title={appliedSearch ? 'No matching students in roster' : 'No active students enrolled'}
            description={
              appliedSearch
                ? `No active student in this batch matches "${appliedSearch}".`
                : 'Students with confirmed active memberships will appear here automatically. Pending selections are excluded.'
            }
            action={
              appliedSearch ? (
                <Button variant="secondary" size="sm" onClick={handleSearchClear}>
                  Clear search
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="amb-dir-desktop-table">
              <Table aria-label="Active batch roster">
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Student</TableHeaderCell>
                    <TableHeaderCell>Level</TableHeaderCell>
                    {isAdmin ? <TableHeaderCell>Email</TableHeaderCell> : null}
                    <TableHeaderCell>Enrolled since</TableHeaderCell>
                    <TableHeaderCell>Ends</TableHeaderCell>
                    <TableHeaderCell align="right">Quick links</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map(student => {
                    const displayName = student.name?.trim() || 'Unnamed student'
                    const profileHref = `/students/${encodeURIComponent(student.studentId)}`
                    const attendanceHref = `${profileHref}?tab=attendance`
                    const progressHref = `/progress?studentId=${encodeURIComponent(student.studentId)}&batchId=${encodeURIComponent(batchId)}`
                    return (
                      <TableRow key={student.enrollmentId} hoverable>
                        <TableCell>
                          <div className="amb-dir-student-cell">
                            <span className="amb-dir-avatar" aria-hidden="true">
                              {formatInitials(displayName, 'S')}
                            </span>
                            <div className="amb-dir-student-copy">
                              <Link href={profileHref} className="amb-dir-student-link">
                                {displayName}
                              </Link>
                              <span className="amb-dir-cell-sub">Active enrollment</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge tone="neutral" size="sm">
                            {student.classLevel}
                          </Badge>
                        </TableCell>
                        {isAdmin ? (
                          <TableCell>
                            <span className={student.email ? undefined : 'amb-dir-muted'}>
                              {student.email ?? '—'}
                            </span>
                          </TableCell>
                        ) : null}
                        <TableCell className="tabular-nums">
                          {formatDate(student.enrolledAt, timeZone)}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {student.endsAt ? formatDate(student.endsAt, timeZone) : 'Ongoing'}
                        </TableCell>
                        <TableCell align="right">
                          <div className="amb-dir-quick-links">
                            <Link href={attendanceHref} className="amb-dir-action-link">
                              Attendance
                            </Link>
                            <Link href={progressHref} className="amb-dir-action-link">
                              Progress
                            </Link>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="amb-dir-mobile-list" aria-label="Active batch roster">
              {items.map(student => {
                const displayName = student.name?.trim() || 'Unnamed student'
                const profileHref = `/students/${encodeURIComponent(student.studentId)}`
                const attendanceHref = `${profileHref}?tab=attendance`
                const progressHref = `/progress?studentId=${encodeURIComponent(student.studentId)}&batchId=${encodeURIComponent(batchId)}`
                return (
                  <article key={student.enrollmentId} className="amb-dir-mobile-card">
                    <div className="amb-dir-mobile-card-head">
                      <div className="amb-dir-student-cell">
                        <span className="amb-dir-avatar" aria-hidden="true">
                          {formatInitials(displayName, 'S')}
                        </span>
                        <div className="amb-dir-student-copy">
                          <Link href={profileHref} className="amb-dir-student-link">
                            {displayName}
                          </Link>
                          <span className="amb-dir-cell-sub">{student.classLevel}</span>
                        </div>
                      </div>
                      <Badge tone="sage" size="sm" dot>
                        Active
                      </Badge>
                    </div>

                    <div className="amb-dir-mobile-meta">
                      <div className="amb-dir-mobile-meta-item">
                        <span className="amb-dir-mobile-meta-label">Enrolled since</span>
                        <span className="amb-dir-mobile-meta-value tabular-nums">
                          {formatDate(student.enrolledAt, timeZone)}
                        </span>
                      </div>
                      <div className="amb-dir-mobile-meta-item">
                        <span className="amb-dir-mobile-meta-label">Ends</span>
                        <span className="amb-dir-mobile-meta-value tabular-nums">
                          {student.endsAt ? formatDate(student.endsAt, timeZone) : 'Ongoing'}
                        </span>
                      </div>
                      {isAdmin && student.email ? (
                        <div className="amb-dir-mobile-meta-item" style={{ gridColumn: '1 / -1' }}>
                          <span className="amb-dir-mobile-meta-label">Email</span>
                          <span className="amb-dir-mobile-meta-value">{student.email}</span>
                        </div>
                      ) : null}
                    </div>

                    <div className="amb-dir-mobile-actions">
                      <Link href={profileHref} className="amb-dir-action-link">
                        Profile
                      </Link>
                      <Link href={attendanceHref} className="amb-dir-action-link">
                        Attendance
                      </Link>
                      <Link href={progressHref} className="amb-dir-action-link">
                        Progress
                      </Link>
                    </div>
                  </article>
                )
              })}
            </div>

            <Pagination
              total={total}
              currentCount={items.length}
              page={pageNumber}
              hasPrevious={cursorStack.length > 1}
              hasNext={Boolean(data?.nextCursor)}
              loading={rosterQuery.isFetching}
              itemLabel={items.length === 1 ? 'active student' : 'active students'}
              onPrevious={handlePreviousPage}
              onNext={handleNextPage}
            />
          </>
        )}
      </Card>
    </div>
  )
}
