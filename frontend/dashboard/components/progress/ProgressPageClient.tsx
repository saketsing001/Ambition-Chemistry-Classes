'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatInitials } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type {
  BatchRosterPage,
  DirectoryStudentPage,
  StaffBatchListResponse,
  StaffStudentProfile,
} from '../../lib/types'
import { isValidDateOnly, isValidUuid } from '../attendance/date-helpers'
import {
  ArrowRightIcon,
  Badge,
  Button,
  Card,
  CardHeader,
  ChevronRightIcon,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  ProgressIcon,
  SearchIcon,
  Select,
  StudentsIcon,
} from '../ui'
import { StudentProgressPanel } from './StudentProgressPanel'
import './progress.css'

interface SelectedStudentSummary {
  id: string
  name: string | null
  classLevel?: string
  batchName?: string | null
}

export function ProgressPageClient() {
  const { sessionScope, role } = useSession()
  const [urlReady, setUrlReady] = useState(false)
  const [selectedStudentId, setSelectedStudentId] = useState<string>('')
  const [selectedSummary, setSelectedSummary] = useState<SelectedStudentSummary | null>(null)
  const [initialBatchId, setInitialBatchId] = useState<string | undefined>(undefined)
  const [initialFrom, setInitialFrom] = useState<string | undefined>(undefined)
  const [initialUntil, setInitialUntil] = useState<string | undefined>(undefined)

  const [searchInput, setSearchInput] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')
  const [rosterBatchId, setRosterBatchId] = useState<string>('')
  const [invalidStudentParam, setInvalidStudentParam] = useState(false)

  // Read URL query params safely after mount without requiring useSearchParams Suspense boundary.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawStudentId = params.get('studentId')
    const rawBatchId = params.get('batchId')
    const rawFrom = params.get('from')
    const rawUntil = params.get('until')

    if (rawStudentId) {
      if (isValidUuid(rawStudentId)) {
        setSelectedStudentId(rawStudentId)
        setInvalidStudentParam(false)
      } else {
        setInvalidStudentParam(true)
      }
    }
    if (rawBatchId && isValidUuid(rawBatchId)) {
      setInitialBatchId(rawBatchId)
      setRosterBatchId(rawBatchId)
    }
    if (rawFrom && (isValidDateOnly(rawFrom) || !Number.isNaN(Date.parse(rawFrom)))) {
      setInitialFrom(rawFrom)
    }
    if (rawUntil && (isValidDateOnly(rawUntil) || !Number.isNaN(Date.parse(rawUntil)))) {
      setInitialUntil(rawUntil)
    }

    setUrlReady(true)
  }, [])

  // Debounce server-side student search.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  // Keep shareable studentId param in URL without polluting history.
  useEffect(() => {
    if (!urlReady || typeof window === 'undefined') return
    const nextParams = new URLSearchParams(window.location.search)
    if (selectedStudentId && isValidUuid(selectedStudentId)) {
      nextParams.set('studentId', selectedStudentId)
    } else if (!invalidStudentParam) {
      nextParams.delete('studentId')
      nextParams.delete('batchId')
    }
    const qs = nextParams.toString()
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    window.history.replaceState(null, '', nextUrl)
  }, [urlReady, selectedStudentId, invalidStudentParam])

  const effectiveScope = sessionScope ?? { accountId: 'pending', role: role ?? 'TEACHER' }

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

  // Default quick roster browser to first active batch when none selected.
  useEffect(() => {
    if (batchesQuery.isLoading || rosterBatchId || batches.length === 0) return
    const firstActive = batches.find(b => b.archivedAt === null) ?? batches[0]
    setRosterBatchId(firstActive.id)
  }, [batchesQuery.isLoading, batches, rosterBatchId])

  const searchQuery = useQuery({
    queryKey: queryKeys.students.list(effectiveScope, {
      search: debouncedSearch || undefined,
      limit: 25,
      cursor: null,
    }),
    enabled: Boolean(sessionScope && !selectedStudentId),
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<DirectoryStudentPage>('/staff/students', {
        query: {
          search: debouncedSearch || undefined,
          limit: 25,
        },
        signal,
      }),
  })

  const rosterQuery = useQuery({
    queryKey: queryKeys.batches.roster(effectiveScope, rosterBatchId || 'none', {
      limit: 25,
      cursor: null,
    }),
    enabled: Boolean(sessionScope && !selectedStudentId && isValidUuid(rosterBatchId)),
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<BatchRosterPage>(
        `/staff/batches/${encodeURIComponent(rosterBatchId)}/roster`,
        {
          query: { limit: 25 },
          signal,
        },
      ),
  })

  // Resolve deep-linked student name/level softly without blocking the progress panel.
  const selectedProfileQuery = useQuery({
    queryKey: queryKeys.students.detail(effectiveScope, selectedStudentId || 'none'),
    enabled: Boolean(
      sessionScope &&
        isValidUuid(selectedStudentId) &&
        selectedSummary?.id !== selectedStudentId,
    ),
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<StaffStudentProfile>(
        `/staff/students/${encodeURIComponent(selectedStudentId)}`,
        { signal },
      ),
  })

  const resolvedSummary: SelectedStudentSummary | null = useMemo(() => {
    if (!selectedStudentId) return null
    if (selectedSummary?.id === selectedStudentId) return selectedSummary
    if (selectedProfileQuery.data?.id === selectedStudentId) {
      return {
        id: selectedProfileQuery.data.id,
        name: selectedProfileQuery.data.name,
        classLevel: selectedProfileQuery.data.classLevel,
        batchName: selectedProfileQuery.data.currentBatch?.name ?? null,
      }
    }
    return { id: selectedStudentId, name: null }
  }, [selectedStudentId, selectedSummary, selectedProfileQuery.data])

  const batchOptions = useMemo(
    () =>
      batches.map(batch => ({
        value: batch.id,
        label: batch.archivedAt
          ? `${batch.name} · ${batch.classLevel} (Archived)`
          : `${batch.name} · ${batch.classLevel}`,
      })),
    [batches],
  )

  const handleSelectStudent = (summary: SelectedStudentSummary, presetBatchId?: string) => {
    setInvalidStudentParam(false)
    setSelectedStudentId(summary.id)
    setSelectedSummary(summary)
    if (presetBatchId && isValidUuid(presetBatchId)) {
      setInitialBatchId(presetBatchId)
    }
  }

  const handleChangeStudent = () => {
    setInvalidStudentParam(false)
    setSelectedStudentId('')
    setSelectedSummary(null)
    setInitialBatchId(undefined)
  }

  return (
    <div className="prg-page">
      <header className="prg-header">
        <div className="prg-header-copy">
          <h1 className="prg-title">Progress</h1>
          <p className="prg-subtitle">
            Review verified attendance and homework completion independently for each student.
          </p>
        </div>
      </header>

      {invalidStudentParam ? (
        <Card>
          <ErrorState
            compact
            title="Invalid student link"
            description="The student ID in the URL is invalid. Select an authorized student below."
          />
        </Card>
      ) : null}

      {selectedStudentId && isValidUuid(selectedStudentId) && role ? (
        <>
          <Card padding="md">
            <div className="prg-selected-bar">
              <div className="prg-selected-identity">
                <span className="prg-selected-avatar" aria-hidden="true">
                  {formatInitials(resolvedSummary?.name, 'ST')}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="prg-selected-name">
                    {resolvedSummary?.name?.trim()
                      ? resolvedSummary.name
                      : selectedProfileQuery.isLoading
                        ? 'Loading student…'
                        : 'Selected student'}
                  </div>
                  <div className="prg-selected-meta">
                    {[
                      resolvedSummary?.classLevel ? `Class ${resolvedSummary.classLevel}` : null,
                      resolvedSummary?.batchName ?? null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Viewing verified attendance & homework progress'}
                  </div>
                </div>
              </div>

              <div className="prg-selected-actions">
                <Link
                  href={`/students/${encodeURIComponent(selectedStudentId)}`}
                  className="amb-btn amb-btn--secondary amb-btn--sm"
                >
                  <span>Open student profile</span>
                  <ArrowRightIcon size={15} />
                </Link>
                <Button variant="ghost" size="sm" onClick={handleChangeStudent}>
                  Change student
                </Button>
              </div>
            </div>
          </Card>

          <StudentProgressPanel
            studentId={selectedStudentId}
            role={role}
            initialBatchId={initialBatchId}
            initialFrom={initialFrom}
            initialUntil={initialUntil}
          />
        </>
      ) : (
        <>
          <Card padding="md">
            <EmptyState
              compact
              icon={<ProgressIcon size={24} />}
              title="Select a student to view progress"
              description="Search your authorized student directory or pick someone from a batch roster below to inspect independent attendance and homework completion rates."
            />
          </Card>

          <div className="prg-picker-grid">
            {/* Searchable student selector */}
            <Card padding="md">
              <CardHeader
                title="Find student"
                subtitle={
                  role === 'ADMIN'
                    ? 'Search authorized directory (up to 25 results).'
                    : 'Search actively enrolled students in your batches.'
                }
              />

              <Input
                label="Search students"
                type="search"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder={
                  role === 'ADMIN' ? 'Search by name, email, or mobile…' : 'Search by student name…'
                }
                prefixIcon={<SearchIcon size={17} />}
              />

              {searchQuery.isLoading ? (
                <div style={{ marginTop: 14 }}>
                  <LoadingSkeleton lines={4} height={24} />
                </div>
              ) : searchQuery.isError ? (
                <div style={{ marginTop: 14 }}>
                  <ErrorState
                    compact
                    title="Unable to search students"
                    description={
                      isApiError(searchQuery.error)
                        ? searchQuery.error.message
                        : 'Check your connection and try again.'
                    }
                    onRetry={() => void searchQuery.refetch()}
                    retrying={searchQuery.isFetching}
                  />
                </div>
              ) : searchQuery.data && searchQuery.data.items.length === 0 ? (
                <div style={{ marginTop: 12 }}>
                  <EmptyState
                    compact
                    icon={<StudentsIcon size={20} />}
                    title="No matching students"
                    description={
                      debouncedSearch
                        ? `No authorized students matched "${debouncedSearch}".`
                        : 'No authorized students are available to display.'
                    }
                  />
                </div>
              ) : searchQuery.data ? (
                <>
                  <div className="prg-picker-results" role="list" aria-label="Student search results">
                    {searchQuery.data.items.map(student => (
                      <button
                        key={student.id}
                        type="button"
                        className="prg-picker-row"
                        onClick={() =>
                          handleSelectStudent({
                            id: student.id,
                            name: student.name,
                            classLevel: student.classLevel,
                            batchName: student.batch?.name ?? null,
                          })
                        }
                      >
                        <div className="prg-picker-row-copy">
                          <span className="prg-picker-row-name">
                            {student.name?.trim() ? student.name : 'Unnamed student'}
                          </span>
                          <span className="prg-picker-row-meta">
                            Class {student.classLevel}
                            {student.batch ? ` · ${student.batch.name}` : ' · No active batch'}
                          </span>
                        </div>
                        <span className="prg-picker-row-right">
                          <Badge
                            tone={student.enrollmentStatus === 'ACTIVE' ? 'sage' : 'neutral'}
                            size="sm"
                          >
                            {student.enrollmentStatus}
                          </Badge>
                          <ChevronRightIcon size={16} />
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="prg-picker-note">
                    Showing {searchQuery.data.items.length} of {searchQuery.data.total} authorized
                    students.{' '}
                    <Link href="/students">Browse full directory →</Link>
                  </p>
                </>
              ) : null}
            </Card>

            {/* Quick batch roster links */}
            <Card padding="md">
              <CardHeader
                title="Browse by batch roster"
                subtitle="Jump straight to an actively enrolled student."
              />

              {batchesQuery.isLoading ? (
                <LoadingSkeleton lines={3} height={24} />
              ) : batchesQuery.isError ? (
                <ErrorState
                  compact
                  title="Unable to load batches"
                  description="Try again to browse batch rosters."
                  onRetry={() => void batchesQuery.refetch()}
                  retrying={batchesQuery.isFetching}
                />
              ) : batches.length === 0 ? (
                <EmptyState
                  compact
                  title="No batches available"
                  description="No authorized batches were found."
                />
              ) : (
                <>
                  <Select
                    label="Batch"
                    value={rosterBatchId}
                    onChange={e => setRosterBatchId(e.target.value)}
                    options={batchOptions}
                  />

                  {rosterQuery.isLoading ? (
                    <div style={{ marginTop: 14 }}>
                      <LoadingSkeleton lines={4} height={24} />
                    </div>
                  ) : rosterQuery.isError ? (
                    <div style={{ marginTop: 14 }}>
                      <ErrorState
                        compact
                        title="Unable to load roster"
                        description={
                          isApiError(rosterQuery.error)
                            ? rosterQuery.error.message
                            : 'Check your connection and try again.'
                        }
                        onRetry={() => void rosterQuery.refetch()}
                        retrying={rosterQuery.isFetching}
                      />
                    </div>
                  ) : rosterQuery.data && rosterQuery.data.items.length === 0 ? (
                    <div style={{ marginTop: 12 }}>
                      <EmptyState
                        compact
                        title="No active students in this batch"
                        description="Only actively enrolled students appear in the batch roster."
                      />
                    </div>
                  ) : rosterQuery.data ? (
                    <>
                      <div
                        className="prg-picker-results"
                        role="list"
                        aria-label={`Roster for ${rosterQuery.data.batch.name}`}
                      >
                        {rosterQuery.data.items.map(member => (
                          <button
                            key={member.enrollmentId}
                            type="button"
                            className="prg-picker-row"
                            onClick={() =>
                              handleSelectStudent(
                                {
                                  id: member.studentId,
                                  name: member.name,
                                  classLevel: member.classLevel,
                                  batchName: rosterQuery.data.batch.name,
                                },
                                rosterQuery.data.batch.id,
                              )
                            }
                          >
                            <div className="prg-picker-row-copy">
                              <span className="prg-picker-row-name">
                                {member.name?.trim() ? member.name : 'Unnamed student'}
                              </span>
                              <span className="prg-picker-row-meta">
                                Class {member.classLevel} · {rosterQuery.data.batch.name}
                              </span>
                            </div>
                            <span className="prg-picker-row-right">
                              <ChevronRightIcon size={16} />
                            </span>
                          </button>
                        ))}
                      </div>
                      <p className="prg-picker-note">
                        Showing {rosterQuery.data.items.length} of {rosterQuery.data.total} active
                        students.{' '}
                        <Link href={`/batches/${encodeURIComponent(rosterQuery.data.batch.id)}?tab=roster`}>
                          Open batch roster →
                        </Link>
                      </p>
                    </>
                  ) : null}
                </>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
