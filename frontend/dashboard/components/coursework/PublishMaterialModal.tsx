'use client'

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey, isApiError } from '../../lib/api'
import { queryKeys } from '../../lib/query-keys'
import type { AssetReference, MaterialItem, SessionScope } from '../../lib/types'
import { AlertCircleIcon, Button, Input, Modal, useToast } from '../ui'
import { FileUploadField } from './FileUploadField'

const TITLE_MAX = 200

export interface PublishMaterialModalProps {
  open: boolean
  batchId: string
  sessionScope: SessionScope
  onClose: () => void
  onPublished?: (material: MaterialItem) => void
}

export function PublishMaterialModal({
  open,
  batchId,
  sessionScope,
  onClose,
  onPublished,
}: PublishMaterialModalProps) {
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [title, setTitle] = useState('')
  const [uploadedAsset, setUploadedAsset] = useState<AssetReference | null>(null)
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null)

  const publishMutation = useMutation({
    mutationFn: (payload: { title: string; assetId: string; idempotencyKey: string }) =>
      apiRequest<MaterialItem>(`/staff/batches/${encodeURIComponent(batchId)}/materials`, {
        method: 'POST',
        body: {
          title: payload.title,
          assetId: payload.assetId,
        },
        idempotencyKey: payload.idempotencyKey,
      }),
    retry: false,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(sessionScope) })
      notify({
        tone: 'success',
        title: 'Study material published',
        description: `"${created.title}" is now available to enrolled students.`,
      })
      resetForm()
      onPublished?.(created)
      onClose()
    },
    onError: (err) => {
      const message = isApiError(err)
        ? err.message
        : 'Unable to publish this material. Your inputs have been preserved.'
      setError(message)
      notify({
        tone: 'error',
        title: 'Could not publish material',
        description: message,
      })
    },
  })

  function resetForm() {
    setTitle('')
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
    if (!trimmedTitle) {
      setError('Enter a title for this study material.')
      return
    }
    if (trimmedTitle.length > TITLE_MAX) {
      setError(`Title must be ${TITLE_MAX} characters or fewer.`)
      return
    }
    if (!uploadedAsset) {
      setError('Upload a PDF or image file before publishing.')
      return
    }

    setError(null)
    const signature = JSON.stringify({ batchId, title: trimmedTitle, assetId: uploadedAsset.id })
    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = {
        signature,
        key: createIdempotencyKey('mat'),
      }
    }

    publishMutation.mutate({
      title: trimmedTitle,
      assetId: uploadedAsset.id,
      idempotencyKey: idempotencyRef.current.key,
    })
  }

  return (
    <Modal
      open={open}
      onClose={handleSafeClose}
      closeOnBackdrop={!publishMutation.isPending && !isUploading}
      closeOnEscape={!publishMutation.isPending && !isUploading}
      size="md"
      title="Publish study material"
      description="Upload a private PDF or image resource and publish it immediately to this batch."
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
            form="publish-material-form"
            variant="primary"
            loading={publishMutation.isPending}
            disabled={isUploading}
          >
            Publish material
          </Button>
        </>
      }
    >
      <form id="publish-material-form" className="amb-cw-form" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="amb-cw-alert" role="alert">
            <AlertCircleIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        ) : null}

        <Input
          label="Material title"
          required
          maxLength={TITLE_MAX}
          placeholder="e.g., Chemical Kinetics — Lecture Notes"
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

        <FileUploadField
          purpose="MATERIAL"
          label="Resource file"
          required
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
      </form>
    </Modal>
  )
}
