'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey, isApiError } from '../../lib/api'
import { queryKeys } from '../../lib/query-keys'
import type { AssetReference, AssignmentItem, SessionScope } from '../../lib/types'
import { AlertCircleIcon, Button, Input, Modal, Textarea, useToast } from '../ui'
import {
  defaultDeadlineInTimeZone,
  localDateTimeInTimeZoneToIso,
  safeTimeZoneLabel,
} from './coursework-utils'
import { FileUploadField } from './FileUploadField'

const TITLE_MAX = 200
const INSTRUCTIONS_MAX = 4000

export interface PublishAssignmentModalProps {
  open: boolean
  batchId: string
  batchTimeZone?: string
  sessionScope: SessionScope
  onClose: () => void
  onPublished?: (assignment: AssignmentItem) => void
}

export function PublishAssignmentModal({
  open,
  batchId,
  batchTimeZone,
  sessionScope,
  onClose,
  onPublished,
}: PublishAssignmentModalProps) {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const resolvedTz = safeTimeZoneLabel(batchTimeZone)

  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [dueDate, setDueDate] = useState(() => defaultDeadlineInTimeZone(resolvedTz).date)
  const [dueTime, setDueTime] = useState(() => defaultDeadlineInTimeZone(resolvedTz).time)
  const [uploadedAsset, setUploadedAsset] = useState<AssetReference | null>(null)
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null)

  useEffect(() => {
    if (open && !dueDate) {
      const defaults = defaultDeadlineInTimeZone(resolvedTz)
      setDueDate(defaults.date)
      setDueTime(defaults.time)
    }
  }, [open, dueDate, resolvedTz])

  const publishMutation = useMutation({
    mutationFn: (payload: {
      title: string
      instructions: string
      dueAt: string
      assetId: string | null
      idempotencyKey: string
    }) => {
      const body: {
        title: string
        instructions: string
        dueAt: string
        assetId?: string | null
      } = {
        title: payload.title,
        instructions: payload.instructions,
        dueAt: payload.dueAt,
      }
      if (payload.assetId) {
        body.assetId = payload.assetId
      }
      return apiRequest<AssignmentItem>(
        `/staff/batches/${encodeURIComponent(batchId)}/assignments`,
        {
          method: 'POST',
          body,
          idempotencyKey: payload.idempotencyKey,
        },
      )
    },
    retry: false,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(sessionScope) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(sessionScope) })
      notify({
        tone: 'success',
        title: 'Assignment published',
        description: `"${created.title}" is published and queued for active batch members.`,
      })
      resetForm()
      onPublished?.(created)
      onClose()
    },
    onError: (err) => {
      const message = isApiError(err)
        ? err.message
        : 'Unable to publish this assignment. Your inputs have been preserved.'
      setError(message)
      notify({
        tone: 'error',
        title: 'Could not publish assignment',
        description: message,
      })
    },
  })

  function resetForm() {
    const defaults = defaultDeadlineInTimeZone(resolvedTz)
    setTitle('')
    setInstructions('')
    setDueDate(defaults.date)
    setDueTime(defaults.time)
    setUploadedAsset(null)
    setUploadedFileName(null)
    setError(null)
    idempotencyRef.current = null
  }

  function handleSafeClose() {
    if (publishMutation.isPending || isUploading) return
    setError(null)
    onClose()
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (publishMutation.isPending || isUploading) return

    const trimmedTitle = title.trim()
    const trimmedInstructions = instructions.trim()

    if (!trimmedTitle) {
      setError('Enter an assignment title.')
      return
    }
    if (trimmedTitle.length > TITLE_MAX) {
      setError(`Title must be ${TITLE_MAX} characters or fewer.`)
      return
    }
    if (!trimmedInstructions) {
      setError('Enter instructions for the students.')
      return
    }
    if (trimmedInstructions.length > INSTRUCTIONS_MAX) {
      setError(`Instructions must be ${INSTRUCTIONS_MAX} characters or fewer.`)
      return
    }

    const dueAtIso = localDateTimeInTimeZoneToIso(dueDate, dueTime, resolvedTz)
    if (!dueAtIso) {
      setError(`Enter a valid deadline date and time in ${resolvedTz}.`)
      return
    }
    if (Date.parse(dueAtIso) <= Date.now()) {
      setError('The assignment deadline must be in the future.')
      return
    }

    setError(null)
    const assetId = uploadedAsset?.id ?? null
    const signature = JSON.stringify({
      batchId,
      title: trimmedTitle,
      instructions: trimmedInstructions,
      dueAt: dueAtIso,
      assetId,
    })

    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = {
        signature,
        key: createIdempotencyKey('asg'),
      }
    }

    publishMutation.mutate({
      title: trimmedTitle,
      instructions: trimmedInstructions,
      dueAt: dueAtIso,
      assetId,
      idempotencyKey: idempotencyRef.current.key,
    })
  }

  return (
    <Modal
      open={open}
      onClose={handleSafeClose}
      closeOnBackdrop={!publishMutation.isPending && !isUploading}
      closeOnEscape={!publishMutation.isPending && !isUploading}
      size="lg"
      title="Publish assignment"
      description={`Deadlines are converted from ${resolvedTz} local time to UTC before saving.`}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={handleSafeClose}
            disabled={publishMutation.isPending || isUploading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="publish-assignment-form"
            variant="primary"
            loading={publishMutation.isPending}
            disabled={isUploading}
          >
            Publish assignment
          </Button>
        </>
      }
    >
      <form id="publish-assignment-form" className="amb-cw-form" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="amb-cw-alert" role="alert">
            <AlertCircleIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        ) : null}

        <Input
          label="Assignment title"
          required
          maxLength={TITLE_MAX}
          placeholder="e.g., Practice Sheet 04 — Equilibrium"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setError(null)
          }}
          disabled={publishMutation.isPending}
        />
        <div
          className={`amb-cw-counter-row ${title.length >= TITLE_MAX ? 'amb-cw-counter-row--limit' : ''}`}
        >
          {title.length}/{TITLE_MAX}
        </div>

        <Textarea
          label="Instructions"
          required
          rows={4}
          maxLength={INSTRUCTIONS_MAX}
          placeholder="Explain which questions to solve and how students should upload their work."
          value={instructions}
          onChange={(e) => {
            setInstructions(e.target.value)
            setError(null)
          }}
          disabled={publishMutation.isPending}
        />
        <div
          className={`amb-cw-counter-row ${instructions.length >= INSTRUCTIONS_MAX ? 'amb-cw-counter-row--limit' : ''}`}
        >
          {instructions.length}/{INSTRUCTIONS_MAX}
        </div>

        <div className="amb-cw-deadline-grid">
          <Input
            label={`Due date (${resolvedTz})`}
            type="date"
            required
            value={dueDate}
            onChange={(e) => {
              setDueDate(e.target.value)
              setError(null)
            }}
            disabled={publishMutation.isPending}
          />
          <Input
            label={`Due time (${resolvedTz})`}
            type="time"
            required
            value={dueTime}
            onChange={(e) => {
              setDueTime(e.target.value)
              setError(null)
            }}
            disabled={publishMutation.isPending}
          />
        </div>

        <FileUploadField
          purpose="ASSIGNMENT"
          label="Attachment (optional)"
          disabled={publishMutation.isPending}
          uploadedAsset={uploadedAsset}
          uploadedFileName={uploadedFileName}
          onUploaded={(asset, fileName) => {
            setUploadedAsset(asset)
            setUploadedFileName(fileName)
            setError(null)
          }}
          onRemoved={() => {
            setUploadedAsset(null)
            setUploadedFileName(null)
          }}
          onUploadingChange={setIsUploading}
        />

        <div className="amb-cw-note">
          <span>
            Publishing notifies active members of this batch via the in-app notice queue. Grading
            and exam marks are not part of assignments.
          </span>
        </div>
      </form>
    </Modal>
  )
}
