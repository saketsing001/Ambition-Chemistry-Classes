'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate, formatInitials } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession, useSessionScope } from '../../lib/session'
import type {
  ClassLevel,
  DirectoryStudentPage,
  EnrollmentStatus,
  StaffBatchListResponse,
  StaffRole,
} from '../../lib/types'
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
import {
  CLASS_LEVEL_OPTIONS,
  formatMedium,
  getEnrollmentStatusMeta,
  getSearchPlaceholder,
  getStatusOptionsForRole,
  isClassLevel,
  isEnrollmentStatus,
  PAGE_SIZE_OPTIONS,
} from './status'
import './directory.css'

const ALLOWED_PAGE_SIZES = new Set([10, 25, 50])
const DEFAULT_PAGE_SIZE = 25

function readInitialFilters(role: StaffRole) {
  if (typeof window === 'undefined') {
    return {
      batchId: '',
      classLevel: '' as ClassLevel | '',
      status: (role === 'TEACHER' ? 'ACTIVE' : '') as EnrollmentStatus | '',
      limit: DEFAULT_PAGE_SIZE,
    }
  }
  const params = new URLSearchParams(window.location.search)
  const rawBatchId = (params.get('batchId') ?? '').trim()
  const rawLevel = (params.get('classLevel') ?? '').trim()
  const rawStatus = (params.get('status') ?? '').trim().toUpperCase()
  const rawLimit = Number((params.get('limit') ?? '').trim())

  const classLevel: ClassLevel | '' = isClassLevel(rawLevel) ? rawLevel : ''
  const status: EnrollmentStatus | '' =
    role === 'TEACHER'
      ? 'ACTIVE'
      : isEnrollmentStatus(rawStatus)
        ? rawStatus
        : ''
  const limit = ALLOWED_PAGE_SIZES.has(rawLimit) ? rawLimit : DEFAULT_PAGE_SIZE

  return { batchId: rawBatchId, classLevel, status, limit }
}

export function StudentsDirectoryClient() {
  const { role } = useSession()
  const scope = useSessionScope()
  const effectiveRole: StaffRole = role ?? scope.role
  const isAdmin = effectiveRole === 'ADMIN'

  const [initialized, setInitialized] = useState(false)
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [batchId, setBatchId] = useState('')
  const [classLevel, setClassLevel] = useState<ClassLevel | ''>('')
  const [status, setStatus] = useState<EnrollmentStatus | ''>(isAdmin ? '' : 'ACTIVE')
  const [limit, setLimit] = useState(DEFAULT_PAGE_SIZE)
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null])

  // Hydrate non-sensitive filters from URL query params on mount (no Suspense required).
  // Search text stays strictly in React state so names, emails, or mobile numbers never enter URLs or history.
  useEffect(() => {
    const initial = readInitialFilters(effectiveRole)
    setBatchId(initial.batchId)
    setClassLevel(initial.classLevel)
    setStatus(initial.status)
    setLimit(initial.limit)
    setCursorStack([null])
    setInitialized(true)
  }, [effectiveRole])

  // Debounce search text and reset cursor history stack when search changes.
  useEffect(() => {
    if (!initialized) return
    const trimmed = searchDraft.trim()
    if (trimmed === appliedSearch) return
    const timer = window.setTimeout(() => {
      setAppliedSearch(trimmed)
      setCursorStack([null])
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchDraft, appliedSearch, initialized])

  // Sync only non-sensitive filters to the URL (also strips any manually supplied ?search= param).
  useEffect(() => {
    if (!initialized || typeof window === 'undefined') return
    const params = new URLSearchParams()
    if (batchId) params.set('batchId', batchId)
    if (classLevel) params.set('classLevel', classLevel)
    if (isAdmin && status) params.set('status', status)
    if (limit !== DEFAULT_PAGE_SIZE) params.set('limit', String(limit))
    const nextSearch = params.toString()
    const target = nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname
    const current = `${window.location.pathname}${window.location.search}`
    if (target !== current) {
      window.history.replaceState(null, '', target)
    }
  }, [initialized, batchId, classLevel, status, limit, isAdmin])

  const effectiveStatus: EnrollmentStatus | undefined = isAdmin
    ? status || undefined
    : 'ACTIVE'

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null
  const pageNumber = cursorStack.length

  const batchesQuery = useQuery({
    queryKey: queryKeys.batches.list(scope, { includeArchived: true }),
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchListResponse>('/staff/batches', {
        query: { includeArchived: true },
        signal,
      }),
    enabled: initialized,
  })

  const studentsQuery = useQuery({
    queryKey: queryKeys.students.list(scope, {
      search: appliedSearch || undefined,
      batchId: batchId || undefined,
      classLevel: classLevel || undefined,
      status: effectiveStatus,
      limit,
      cursor: currentCursor,
    }),
    queryFn: ({ signal }) =>
      apiRequest<DirectoryStudentPage>('/staff/students', {
        query: {
          search: appliedSearch || undefined,
          batchId: batchId || undefined,
          classLevel: classLevel || undefined,
          status: effectiveStatus,
          limit,
          cursor: currentCursor,
        },
        signal,
      }),
    enabled: initialized,
  })

  const batchOptions = useMemo(() => {
    const items = batchesQuery.data?.items ?? []
    return [
      { value: '', label: 'All batches' },
      ...items.map(batch => ({
        value: batch.id,
        label: batch.archivedAt ? `${batch.name} (Archived)` : batch.name,
      })),
    ]
  }, [batchesQuery.data?.items])

  const statusOptions = useMemo(() => {
    const roleOptions = getStatusOptionsForRole(effectiveRole)
    if (effectiveRole === 'ADMIN') {
      return [{ value: '', label: 'All statuses' }, ...roleOptions]
    }
    return [...roleOptions]
  }, [effectiveRole])

  const hasActiveFilters = Boolean(
    appliedSearch ||
      batchId ||
      classLevel ||
      (isAdmin && status),
  )

  function handleResetFilters() {
    setSearchDraft('')
    setAppliedSearch('')
    setBatchId('')
    setClassLevel('')
    setStatus(isAdmin ? '' : 'ACTIVE')
    setCursorStack([null])
  }

  function handleSearchClear() {
    setSearchDraft('')
    setAppliedSearch('')
    setCursorStack([null])
  }

  function handleBatchChange(next: string) {
    setBatchId(next)
    setCursorStack([null])
  }

  function handleLevelChange(next: string) {
    setClassLevel(isClassLevel(next) ? next : '')
    setCursorStack([null])
  }

  function handleStatusChange(next: string) {
    if (!isAdmin) {
      setStatus('ACTIVE')
      setCursorStack([null])
      return
    }
    setStatus(isEnrollmentStatus(next) ? next : '')
    setCursorStack([null])
  }

  function handleLimitChange(next: string) {
    const parsed = Number(next)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    setLimit(parsed)
    setCursorStack([null])
  }

  function handleNextPage() {
    const nextCursor = studentsQuery.data?.nextCursor
    if (!nextCursor) return
    setCursorStack(prev => [...prev, nextCursor])
  }

  function handlePreviousPage() {
    setCursorStack(prev => (prev.length > 1 ? prev.slice(0, -1) : prev))
  }

  const data = studentsQuery.data
  const items = data?.items ?? []
  const total = data?.total ?? null

  return (
    <div className="amb-stack">
      <div className="amb-page-header" style={{ marginBottom: 0 }}>
        <div className="amb-page-header-copy">
          <h1 className="amb-page-title">Students</h1>
          <p className="amb-page-subtitle">
            {isAdmin
              ? 'Server-filtered directory across registered, pending, upcoming, active, expired, and withdrawn student records.'
              : 'Active students enrolled in your assigned batches.'}
          </p>
        </div>

        <div className="amb-page-actions">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshIcon size={15} />}
            onClick={() => void studentsQuery.refetch()}
            loading={studentsQuery.isFetching && !studentsQuery.isLoading}
          >
            Refresh
          </Button>
        </div>
      </div>

      <Card padding="md">
        <div className="amb-dir-toolbar">
          <div className="amb-dir-search-box">
            <Input
              label="Search"
              placeholder={getSearchPlaceholder(effectiveRole)}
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
              aria-label="Search students"
            />
            {searchDraft ? (
              <button
                type="button"
                className="amb-dir-search-clear"
                onClick={handleSearchClear}
                aria-label="Clear search"
              >
                <XIcon size={15} />
              </button>
            ) : null}
          </div>

          <Select
            label="Class level"
            options={[{ value: '', label: 'All levels' }, ...CLASS_LEVEL_OPTIONS]}
            value={classLevel}
            onChange={event => handleLevelChange(event.target.value)}
          />

          <Select
            label="Batch"
            options={batchOptions}
            value={batchId}
            disabled={batchesQuery.isLoading}
            onChange={event => handleBatchChange(event.target.value)}
          />

          <Select
            label="Enrollment status"
            options={statusOptions}
            value={isAdmin ? status : 'ACTIVE'}
            disabled={!isAdmin}
            onChange={event => handleStatusChange(event.target.value)}
          />

          <Select
            label="Page size"
            options={PAGE_SIZE_OPTIONS}
            value={String(limit)}
            onChange={event => handleLimitChange(event.target.value)}
          />
        </div>

        <div className="amb-dir-toolbar-footer">
          <div className="amb-dir-result-meta" aria-live="polite">
            {typeof total === 'number' ? (
              <>
                <strong style={{ color: 'var(--text-primary)' }}>{total}</strong>
                <span>{total === 1 ? 'matching student' : 'matching students'}</span>
              </>
            ) : studentsQuery.isLoading ? (
              <span>Loading authorized student count…</span>
            ) : null}
          </div>

          <div className="amb-dir-active-filters">
            {batchesQuery.isError ? (
              <span className="amb-dir-cell-sub">Batch filter list unavailable</span>
            ) : null}
            {hasActiveFilters ? (
              <Button variant="ghost" size="sm" onClick={handleResetFilters}>
                Reset filters
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      <div className="amb-dir-note">
        <span className="amb-dir-note-icon" aria-hidden="true">
          <InfoIcon size={16} />
        </span>
        <span>
          {isAdmin ? (
            <>
              <strong>Status rules:</strong> <em>Pending</em> choices are never counted as
              enrolled. Active membership depends on <code>startsAt</code> and <code>endsAt</code>,
              even when a choice has a <code>closedAt</code> timestamp.
            </>
          ) : (
            <>
              Teachers only view <strong>Active</strong> students enrolled in their assigned
              batches. Contact details and non-active statuses are restricted to administrators.
            </>
          )}
        </span>
      </div>

      <Card padding="none" className="amb-dir-card-flush">
        {studentsQuery.isError ? (
          isApiError(studentsQuery.error) && studentsQuery.error.isForbidden ? (
            <AccessDeniedState
              title="Batch access denied"
              description="You do not have permission to view students for the selected batch filter."
              action={
                <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : isApiError(studentsQuery.error) && studentsQuery.error.isNotFound ? (
            <EmptyState
              icon={<StudentsIcon size={22} />}
              title="Records not found"
              description="The requested directory filter did not match an available resource."
              action={
                <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <ErrorState
              title="Unable to load students"
              description={
                isApiError(studentsQuery.error)
                  ? studentsQuery.error.message
                  : 'Please check your connection and try again.'
              }
              onRetry={() => void studentsQuery.refetch()}
              retrying={studentsQuery.isFetching}
            />
          )
        ) : !initialized || studentsQuery.isLoading ? (
          <div className="amb-dir-loading-pad">
            <LoadingSkeleton lines={6} height={24} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<StudentsIcon size={22} />}
            title={hasActiveFilters ? 'No students match these filters' : 'No students found'}
            description={
              hasActiveFilters
                ? 'Try adjusting your search query, class level, batch, or enrollment status.'
                : isAdmin
                  ? 'Registered students will appear here once accounts are created.'
                  : 'No actively enrolled students are currently assigned to your batches.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="amb-dir-desktop-table">
              <Table aria-label="Student directory">
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Student</TableHeaderCell>
                    <TableHeaderCell>Batch</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell>Level</TableHeaderCell>
                    {isAdmin ? <TableHeaderCell>Email</TableHeaderCell> : null}
                    <TableHeaderCell>Registered</TableHeaderCell>
                    <TableHeaderCell align="right">Links</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map(student => {
                    const displayName = student.name?.trim() || 'Unnamed student'
                    const statusMeta = getEnrollmentStatusMeta(student.enrollmentStatus)
                    const profileHref = `/students/${encodeURIComponent(student.id)}`
                    const progressHref = student.batch
                      ? `/progress?studentId=${encodeURIComponent(student.id)}&batchId=${encodeURIComponent(student.batch.id)}`
                      : `/progress?studentId=${encodeURIComponent(student.id)}`
                    return (
                      <TableRow key={student.id} hoverable>
                        <TableCell>
                          <div className="amb-dir-student-cell">
                            <span className="amb-dir-avatar" aria-hidden="true">
                              {formatInitials(displayName, 'S')}
                            </span>
                            <div className="amb-dir-student-copy">
                              <Link href={profileHref} className="amb-dir-student-link">
                                {displayName}
                              </Link>
                              {student.enrollmentStatus === 'PENDING' ? (
                                <span className="amb-dir-cell-sub">Not counted as enrolled</span>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {student.batch ? (
                            <div className="amb-dir-student-copy">
                              <Link
                                href={`/batches/${encodeURIComponent(student.batch.id)}`}
                                className="amb-dir-batch-link"
                              >
                                {student.batch.name}
                              </Link>
                              <span className="amb-dir-cell-sub">
                                {formatMedium(student.batch.medium)}
                              </span>
                            </div>
                          ) : (
                            <span className="amb-dir-muted">No batch</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            tone={statusMeta.tone}
                            size="sm"
                            dot
                            title={statusMeta.description}
                          >
                            {statusMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell>{student.classLevel}</TableCell>
                        {isAdmin ? (
                          <TableCell>
                            <span className={student.email ? undefined : 'amb-dir-muted'}>
                              {student.email ?? '—'}
                            </span>
                          </TableCell>
                        ) : null}
                        <TableCell className="tabular-nums">
                          {formatDate(student.registeredAt)}
                        </TableCell>
                        <TableCell align="right">
                          <div className="amb-dir-quick-links">
                            <Link href={profileHref} className="amb-dir-action-link">
                              Profile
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

            <div className="amb-dir-mobile-list" aria-label="Student directory">
              {items.map(student => {
                const displayName = student.name?.trim() || 'Unnamed student'
                const statusMeta = getEnrollmentStatusMeta(student.enrollmentStatus)
                const profileHref = `/students/${encodeURIComponent(student.id)}`
                const progressHref = student.batch
                  ? `/progress?studentId=${encodeURIComponent(student.id)}&batchId=${encodeURIComponent(student.batch.id)}`
                  : `/progress?studentId=${encodeURIComponent(student.id)}`
                return (
                  <article key={student.id} className="amb-dir-mobile-card">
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
                      <Badge tone={statusMeta.tone} size="sm" dot title={statusMeta.description}>
                        {statusMeta.label}
                      </Badge>
                    </div>

                    <div className="amb-dir-mobile-meta">
                      <div className="amb-dir-mobile-meta-item">
                        <span className="amb-dir-mobile-meta-label">Batch</span>
                        <span className="amb-dir-mobile-meta-value">
                          {student.batch ? (
                            <Link
                              href={`/batches/${encodeURIComponent(student.batch.id)}`}
                              className="amb-dir-batch-link"
                            >
                              {student.batch.name}
                            </Link>
                          ) : (
                            <span className="amb-dir-muted">No batch</span>
                          )}
                        </span>
                      </div>
                      <div className="amb-dir-mobile-meta-item">
                        <span className="amb-dir-mobile-meta-label">Registered</span>
                        <span className="amb-dir-mobile-meta-value tabular-nums">
                          {formatDate(student.registeredAt)}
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
                      <Link href={`${profileHref}?tab=attendance`} className="amb-dir-action-link">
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
              loading={studentsQuery.isFetching}
              itemLabel={items.length === 1 ? 'student' : 'students'}
              onPrevious={handlePreviousPage}
              onNext={handleNextPage}
            />
          </>
        )}
      </Card>
    </div>
  )
}
