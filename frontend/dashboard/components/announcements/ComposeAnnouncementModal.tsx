'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey, isApiError } from '../../lib/api'
import { queryKeys } from '../../lib/query-keys'
import type {
  AnnouncementResult,
  DirectoryStudentItem,
  DirectoryStudentPage,
  SessionScope,
  StaffBatchListItem,
  StaffBatchListResponse,
} from '../../lib/types'
import {
  AlertCircleIcon,
  Badge,
  Button,
  CheckIcon,
  InfoIcon,
  Input,
  LoadingSkeleton,
  Modal,
  PlusIcon,
  SearchIcon,
  Textarea,
  useToast,
  XIcon,
} from '../ui'

const TITLE_MAX = 160
const BODY_MAX = 4000
const MAX_BATCH_TARGETS = 50
const MAX_STUDENT_TARGETS = 200

export interface ComposeAnnouncementModalProps {
  open: boolean
  sessionScope: SessionScope
  onClose: () => void
  onPublished: (result: AnnouncementResult) => void
}

function mediumLabel(medium: string): string {
  return medium === 'HINDI' ? 'Hindi' : 'English'
}

function statusBadgeTone(status: string) {
  switch (status) {
    case 'ACTIVE':
      return 'sage' as const
    case 'PENDING':
      return 'amber' as const
    case 'EXPIRED':
    case 'WITHDRAWN':
      return 'neutral' as const
    default:
      return 'blue' as const
  }
}

export function ComposeAnnouncementModal({
  open,
  sessionScope,
  onClose,
  onPublished,
}: ComposeAnnouncementModalProps) {
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [step, setStep] = useState<'compose' | 'review'>('compose')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [selectedBatchMap, setSelectedBatchMap] = useState<Record<string, StaffBatchListItem>>({})
  const [selectedStudentMap, setSelectedStudentMap] = useState<Record<string, DirectoryStudentItem>>({})
  const [studentSearchInput, setStudentSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // Stable idempotency key per draft signature — reused on retries of the exact same payload.
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(studentSearchInput.trim())
    }, 250)
    return () => window.clearTimeout(timer)
  }, [studentSearchInput])

  const selectedBatches = useMemo(() => Object.values(selectedBatchMap), [selectedBatchMap])
  const selectedStudents = useMemo(() => Object.values(selectedStudentMap), [selectedStudentMap])

  const batchesQuery = useQuery({
    queryKey: queryKeys.batches.list(sessionScope, { includeArchived: false }),
    queryFn: ({ signal }) =>
      apiRequest<StaffBatchListResponse>('/staff/batches', {
        query: { includeArchived: false },
        signal,
      }),
    enabled: open,
  })

  const studentsQuery = useQuery({
    queryKey: queryKeys.students.list(sessionScope, {
      search: debouncedSearch,
      limit: 25,
    }),
    queryFn: ({ signal }) =>
      apiRequest<DirectoryStudentPage>('/staff/students', {
        query: {
          search: debouncedSearch || undefined,
          limit: 25,
        },
        signal,
      }),
    enabled: open,
  })

  const publishMutation = useMutation({
    mutationFn: async (payload: {
      title: string
      body: string
      batchIds: string[]
      studentIds: string[]
      idempotencyKey: string
    }) => {
      const requestBody: {
        title: string
        body: string
        batchIds?: string[]
        studentIds?: string[]
      } = {
        title: payload.title,
        body: payload.body,
      }
      if (payload.batchIds.length > 0) requestBody.batchIds = payload.batchIds
      if (payload.studentIds.length > 0) requestBody.studentIds = payload.studentIds

      return apiRequest<AnnouncementResult>('/staff/announcements', {
        method: 'POST',
        body: requestBody,
        idempotencyKey: payload.idempotencyKey,
      })
    },
    retry: false,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.announcements.all(sessionScope) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(sessionScope) })
      notify({
        tone: 'success',
        title: 'Announcement accepted for publishing',
        description: `Distinct active audience: ${result.distinctActiveAudienceCount} student${result.distinctActiveAudienceCount === 1 ? '' : 's'}. Delivery runs asynchronously.`,
      })
      resetDraft()
      onPublished(result)
    },
    onError: (err) => {
      const message = isApiError(err)
        ? err.message
        : 'Unable to publish the announcement right now. Your draft is preserved.'
      setSubmitError(message)
      notify({
        tone: 'error',
        title: 'Announcement not published',
        description: message,
      })
    },
  })

  function resetDraft() {
    setStep('compose')
    setTitle('')
    setBody('')
    setSelectedBatchMap({})
    setSelectedStudentMap({})
    setStudentSearchInput('')
    setDebouncedSearch('')
    setValidationError(null)
    setSubmitError(null)
    idempotencyRef.current = null
  }

  function handleSafeClose() {
    if (publishMutation.isPending) return
    setValidationError(null)
    setSubmitError(null)
    onClose()
  }

  function toggleBatch(batch: StaffBatchListItem) {
    setValidationError(null)
    setSubmitError(null)
    setSelectedBatchMap((prev) => {
      if (prev[batch.id]) {
        const next = { ...prev }
        delete next[batch.id]
        return next
      }
      if (Object.keys(prev).length >= MAX_BATCH_TARGETS) {
        setValidationError(`You can target up to ${MAX_BATCH_TARGETS} batches per announcement.`)
        return prev
      }
      return { ...prev, [batch.id]: batch }
    })
  }

  function toggleStudent(student: DirectoryStudentItem) {
    setValidationError(null)
    setSubmitError(null)
    setSelectedStudentMap((prev) => {
      if (prev[student.id]) {
        const next = { ...prev }
        delete next[student.id]
        return next
      }
      if (Object.keys(prev).length >= MAX_STUDENT_TARGETS) {
        setValidationError(`You can target up to ${MAX_STUDENT_TARGETS} individual students per announcement.`)
        return prev
      }
      return { ...prev, [student.id]: student }
    })
  }

  function removeBatch(batchId: string) {
    setSelectedBatchMap((prev) => {
      const next = { ...prev }
      delete next[batchId]
      return next
    })
  }

  function removeStudent(studentId: string) {
    setSelectedStudentMap((prev) => {
      const next = { ...prev }
      delete next[studentId]
      return next
    })
  }

  function handleProceedToReview() {
    const trimmedTitle = title.trim()
    const trimmedBody = body.trim()
    setSubmitError(null)

    if (!trimmedTitle) {
      setValidationError('Enter an announcement title.')
      return
    }
    if (trimmedTitle.length > TITLE_MAX) {
      setValidationError(`Title must be ${TITLE_MAX} characters or fewer.`)
      return
    }
    if (!trimmedBody) {
      setValidationError('Enter the announcement message.')
      return
    }
    if (trimmedBody.length > BODY_MAX) {
      setValidationError(`Message must be ${BODY_MAX} characters or fewer.`)
      return
    }
    if (selectedBatches.length === 0 && selectedStudents.length === 0) {
      setValidationError('Select at least one active batch or individual student.')
      return
    }

    setValidationError(null)
    setStep('review')
  }

  function handlePublish() {
    if (publishMutation.isPending) return
    setSubmitError(null)
    const trimmedTitle = title.trim()
    const trimmedBody = body.trim()
    const batchIds = selectedBatches.map((b) => b.id).sort()
    const studentIds = selectedStudents.map((s) => s.id).sort()
    const signature = JSON.stringify({ title: trimmedTitle, body: trimmedBody, batchIds, studentIds })

    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = {
        signature,
        key: createIdempotencyKey('ann'),
      }
    }

    publishMutation.mutate({
      title: trimmedTitle,
      body: trimmedBody,
      batchIds,
      studentIds,
      idempotencyKey: idempotencyRef.current.key,
    })
  }

  const batchItems = batchesQuery.data?.items ?? []
  const studentItems = studentsQuery.data?.items ?? []

  return (
    <Modal
      open={open}
      onClose={handleSafeClose}
      closeOnBackdrop={!publishMutation.isPending}
      closeOnEscape={!publishMutation.isPending}
      size="lg"
      title={step === 'compose' ? 'New announcement' : 'Review & publish announcement'}
      description={
        step === 'compose'
          ? 'Target active batches and/or individual students. Overlapping students are deduplicated on the server.'
          : 'Confirm the message and target audience before queuing it for publishing.'
      }
      footer={
        step === 'compose' ? (
          <>
            <Button variant="secondary" onClick={handleSafeClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleProceedToReview}>
              Review audience
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (!publishMutation.isPending) {
                  setSubmitError(null)
                  setStep('compose')
                }
              }}
              disabled={publishMutation.isPending}
            >
              Back to edit
            </Button>
            <Button
              variant="primary"
              onClick={handlePublish}
              loading={publishMutation.isPending}
            >
              Publish announcement
            </Button>
          </>
        )
      }
    >
      <div className="amb-ann-form">
        {validationError ? (
          <div className="amb-ann-alert" role="alert">
            <AlertCircleIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{validationError}</span>
          </div>
        ) : null}

        {submitError ? (
          <div className="amb-ann-alert" role="alert">
            <AlertCircleIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>Could not publish.</strong> {submitError} Retrying submits safely with the
              same duplicate-protection key.
            </div>
          </div>
        ) : null}

        {step === 'compose' ? (
          <>
            <Input
              label="Title"
              required
              maxLength={TITLE_MAX}
              placeholder="e.g., Sunday revision test timing update"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setValidationError(null)
                setSubmitError(null)
              }}
            />
            <div
              className={`amb-ann-counter-row ${title.length >= TITLE_MAX ? 'amb-ann-counter-row--limit' : ''}`}
            >
              {title.length}/{TITLE_MAX}
            </div>

            <Textarea
              label="Message"
              required
              rows={4}
              maxLength={BODY_MAX}
              placeholder="Write a clear update for students and linked guardians…"
              value={body}
              onChange={(e) => {
                setBody(e.target.value)
                setValidationError(null)
                setSubmitError(null)
              }}
            />
            <div
              className={`amb-ann-counter-row ${body.length >= BODY_MAX ? 'amb-ann-counter-row--limit' : ''}`}
            >
              {body.length}/{BODY_MAX}
            </div>

            {/* Target batches (unarchived only) */}
            <div className="amb-ann-section">
              <div className="amb-ann-section-head">
                <div>
                  <div className="amb-ann-section-title">
                    Active batches ({selectedBatches.length}/{MAX_BATCH_TARGETS})
                  </div>
                  <div className="amb-ann-section-hint">
                    Only unarchived batches can receive announcements.
                  </div>
                </div>
              </div>

              {selectedBatches.length > 0 ? (
                <div className="amb-ann-chips" aria-label="Selected batches">
                  {selectedBatches.map((batch) => (
                    <span key={batch.id} className="amb-ann-chip">
                      <span className="amb-ann-chip-label">{batch.name}</span>
                      <button
                        type="button"
                        className="amb-ann-chip-remove"
                        onClick={() => removeBatch(batch.id)}
                        aria-label={`Remove batch ${batch.name}`}
                      >
                        <XIcon size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              {batchesQuery.isLoading ? (
                <LoadingSkeleton lines={2} height={42} />
              ) : batchesQuery.isError ? (
                <div className="amb-ann-alert" role="alert">
                  <AlertCircleIcon size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div style={{ flex: 1 }}>
                    Unable to load active batches.{' '}
                    <button
                      type="button"
                      className="amb-btn amb-btn--link"
                      onClick={() => void batchesQuery.refetch()}
                    >
                      Retry
                    </button>
                  </div>
                </div>
              ) : batchItems.length === 0 ? (
                <div className="amb-ann-section-hint">No active batches available.</div>
              ) : (
                <div className="amb-ann-batch-grid" role="group" aria-label="Active batch targets">
                  {batchItems.map((batch) => {
                    const checked = Boolean(selectedBatchMap[batch.id])
                    return (
                      <label
                        key={batch.id}
                        className={`amb-ann-batch-option ${checked ? 'amb-ann-batch-option--selected' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="amb-ann-batch-checkbox"
                          checked={checked}
                          onChange={() => toggleBatch(batch)}
                        />
                        <span className="amb-ann-batch-copy">
                          <span className="amb-ann-batch-name">{batch.name}</span>
                          <span className="amb-ann-batch-meta">
                            {batch.classLevel} · {mediumLabel(batch.medium)} ·{' '}
                            {batch.activeStudentCount} active
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Individual student targets */}
            <div className="amb-ann-section">
              <div className="amb-ann-section-head">
                <div>
                  <div className="amb-ann-section-title">
                    Individual students ({selectedStudents.length}/{MAX_STUDENT_TARGETS})
                  </div>
                  <div className="amb-ann-section-hint">
                    Search the directory to add specific students.
                  </div>
                </div>
              </div>

              {selectedStudents.length > 0 ? (
                <div className="amb-ann-chips" aria-label="Selected individual students">
                  {selectedStudents.map((student) => {
                    const label = student.name?.trim() || `Student (${student.classLevel})`
                    return (
                      <span key={student.id} className="amb-ann-chip">
                        <span className="amb-ann-chip-label">{label}</span>
                        <button
                          type="button"
                          className="amb-ann-chip-remove"
                          onClick={() => removeStudent(student.id)}
                          aria-label={`Remove ${label}`}
                        >
                          <XIcon size={12} />
                        </button>
                      </span>
                    )
                  })}
                </div>
              ) : null}

              <Input
                aria-label="Search students to target"
                placeholder="Search by student name…"
                prefixIcon={<SearchIcon size={16} />}
                value={studentSearchInput}
                onChange={(e) => setStudentSearchInput(e.target.value)}
              />

              {studentsQuery.isLoading ? (
                <LoadingSkeleton lines={2} height={36} />
              ) : studentsQuery.isError ? (
                <div className="amb-ann-alert" role="alert">
                  <AlertCircleIcon size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div style={{ flex: 1 }}>
                    Unable to load student search results.{' '}
                    <button
                      type="button"
                      className="amb-btn amb-btn--link"
                      onClick={() => void studentsQuery.refetch()}
                    >
                      Retry
                    </button>
                  </div>
                </div>
              ) : studentItems.length === 0 ? (
                <div className="amb-ann-section-hint">
                  No students matched your search.
                </div>
              ) : (
                <div className="amb-ann-student-results" role="list" aria-label="Matching students">
                  {studentItems.map((student) => {
                    const selected = Boolean(selectedStudentMap[student.id])
                    const displayName = student.name?.trim() || 'Unnamed student'
                    return (
                      <div key={student.id} className="amb-ann-student-row" role="listitem">
                        <div className="amb-ann-student-copy">
                          <div className="amb-ann-student-name">{displayName}</div>
                          <div className="amb-ann-student-meta">
                            {student.classLevel}
                            {student.batch ? ` · ${student.batch.name}` : ' · No active batch'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <Badge tone={statusBadgeTone(student.enrollmentStatus)} size="sm">
                            {student.enrollmentStatus}
                          </Badge>
                          <Button
                            variant={selected ? 'secondary' : 'ghost'}
                            size="sm"
                            onClick={() => toggleStudent(student)}
                            leftIcon={selected ? <CheckIcon size={14} /> : <PlusIcon size={14} />}
                          >
                            {selected ? 'Selected' : 'Add'}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Live audience review summary */}
            <div className="amb-ann-audience-box" aria-live="polite">
              <div className="amb-ann-audience-counts">
                <span>
                  {selectedBatches.length} batch{selectedBatches.length === 1 ? '' : 'es'} selected
                </span>
                <span>·</span>
                <span>
                  {selectedStudents.length} individual student
                  {selectedStudents.length === 1 ? '' : 's'} selected
                </span>
              </div>
              <p className="amb-ann-audience-note">
                Overlapping students who are enrolled in a selected batch and also chosen
                individually are deduplicated by the server. After publishing, the confirmed{' '}
                <strong>distinct active audience count</strong> will be shown.
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="amb-ann-review-card">
              <div>
                <div className="amb-ann-review-label">Title</div>
                <div className="amb-ann-review-title">{title.trim()}</div>
              </div>
              <div>
                <div className="amb-ann-review-label">Message</div>
                <div className="amb-ann-review-body">{body.trim()}</div>
              </div>
              <div>
                <div className="amb-ann-review-label">Target audience</div>
                <div className="amb-ann-audience-counts" style={{ marginTop: 6 }}>
                  <span>
                    {selectedBatches.length} batch{selectedBatches.length === 1 ? '' : 'es'}
                  </span>
                  <span>·</span>
                  <span>
                    {selectedStudents.length} individual student
                    {selectedStudents.length === 1 ? '' : 's'}
                  </span>
                </div>
                {selectedBatches.length > 0 ? (
                  <div className="amb-ann-chips" style={{ marginTop: 8 }}>
                    {selectedBatches.map((batch) => (
                      <span key={batch.id} className="amb-ann-chip">
                        <span className="amb-ann-chip-label">{batch.name}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {selectedStudents.length > 0 ? (
                  <div className="amb-ann-chips" style={{ marginTop: 8 }}>
                    {selectedStudents.map((student) => (
                      <span key={student.id} className="amb-ann-chip">
                        <span className="amb-ann-chip-label">
                          {student.name?.trim() || `Student (${student.classLevel})`}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="amb-ann-note">
              <InfoIcon size={17} className="amb-ann-note-icon" />
              <div>
                Publishing records this announcement and queues notice delivery asynchronously.
                The server deduplicates overlapping batch and individual targets and returns the
                exact distinct active audience count. External SMS or push delivery is not
                confirmed from this screen.
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
