'use client'

import { useId, useRef, useState } from 'react'
import { apiUploadAsset, createIdempotencyKey, isApiError } from '../../lib/api'
import { formatBytes } from '../../lib/format'
import type { AllowedMediaType, AssetReference, FilePurpose } from '../../lib/types'
import {
  AlertCircleIcon,
  Button,
  CheckCircleIcon,
  FileIcon,
  IconTile,
  RefreshIcon,
  TrashIcon,
  UploadIcon,
} from '../ui'
import { ALLOWED_COURSEWORK_ACCEPT, validateCourseworkFile } from './coursework-utils'

export interface FileUploadFieldProps {
  purpose: Extract<FilePurpose, 'MATERIAL' | 'ASSIGNMENT'>
  label: string
  required?: boolean
  disabled?: boolean
  uploadedAsset: AssetReference | null
  uploadedFileName: string | null
  onUploaded: (asset: AssetReference, fileName: string) => void
  onRemoved: () => void
  onUploadingChange?: (uploading: boolean) => void
}

interface PendingFileState {
  file: File
  mediaType: AllowedMediaType
  idempotencyKey: string
}

export function FileUploadField({
  purpose,
  label,
  required = false,
  disabled = false,
  uploadedAsset,
  uploadedFileName,
  onUploaded,
  onRemoved,
  onUploadingChange,
}: FileUploadFieldProps) {
  const inputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [pendingFile, setPendingFile] = useState<PendingFileState | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function setUploading(next: boolean) {
    setIsUploading(next)
    onUploadingChange?.(next)
  }

  async function performUpload(target: PendingFileState) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setError(null)
    setUploading(true)

    try {
      const asset = await apiUploadAsset(purpose, target.file, {
        mediaType: target.mediaType,
        idempotencyKey: target.idempotencyKey,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setPendingFile(null)
      onUploaded(asset, target.file.name)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      const message = isApiError(err)
        ? err.message
        : 'Upload interrupted. Check your connection and retry.'
      setError(message)
      setPendingFile(target)
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setUploading(false)
      }
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const validation = validateCourseworkFile(file)
    if (!validation.ok) {
      setPendingFile(null)
      setError(validation.error)
      return
    }

    const nextPending: PendingFileState = {
      file,
      mediaType: validation.mediaType,
      idempotencyKey: createIdempotencyKey(purpose.toLowerCase()),
    }
    setPendingFile(nextPending)
    void performUpload(nextPending)
  }

  function handleRetry() {
    if (!pendingFile || isUploading) return
    void performUpload(pendingFile)
  }

  function handleRemove() {
    abortRef.current?.abort()
    abortRef.current = null
    setUploading(false)
    setPendingFile(null)
    setError(null)
    onRemoved()
  }

  function triggerBrowse() {
    if (disabled || isUploading) return
    fileInputRef.current?.click()
  }

  const boxClass = uploadedAsset
    ? 'amb-cw-upload-box amb-cw-upload-box--uploaded'
    : error
      ? 'amb-cw-upload-box amb-cw-upload-box--error'
      : 'amb-cw-upload-box'

  return (
    <div className="amb-field">
      <div className="amb-field-label">
        <span>{label}</span>
        {required ? (
          <span className="amb-field-required" aria-hidden="true">
            *
          </span>
        ) : null}
      </div>

      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        accept={ALLOWED_COURSEWORK_ACCEPT}
        className="amb-cw-file-input"
        disabled={disabled || isUploading}
        onChange={handleFileChange}
        aria-label={label}
      />

      <div className={boxClass}>
        {uploadedAsset ? (
          <div className="amb-cw-upload-row">
            <div className="amb-cw-upload-info">
              <IconTile tone="sage" size="sm">
                <CheckCircleIcon size={18} />
              </IconTile>
              <div>
                <div className="amb-cw-upload-title">
                  {uploadedFileName || 'Uploaded file ready'}
                </div>
                <div className="amb-cw-upload-sub tabular-nums">
                  Private file validated · {uploadedAsset.mediaType} ·{' '}
                  {formatBytes(uploadedAsset.bytes)}
                </div>
              </div>
            </div>
            <div className="amb-cw-upload-actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={triggerBrowse}
                disabled={disabled || isUploading}
              >
                Replace
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleRemove}
                disabled={disabled || isUploading}
                leftIcon={<TrashIcon size={14} />}
              >
                Remove
              </Button>
            </div>
          </div>
        ) : isUploading ? (
          <div className="amb-cw-upload-row" role="status" aria-live="polite">
            <div className="amb-cw-upload-info">
              <IconTile tone="blue" size="sm">
                <UploadIcon size={18} />
              </IconTile>
              <div>
                <div className="amb-cw-upload-title">
                  Uploading {pendingFile?.file.name ?? 'file'}…
                </div>
                <div className="amb-cw-upload-sub tabular-nums">
                  {pendingFile ? formatBytes(pendingFile.file.size) : ''} · Stored privately after
                  server type validation
                </div>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={handleRemove}>
              Cancel upload
            </Button>
          </div>
        ) : (
          <div className="amb-cw-upload-row">
            <div className="amb-cw-upload-info">
              <IconTile tone={error ? 'error' : 'blue'} size="sm">
                {error ? <AlertCircleIcon size={18} /> : <FileIcon size={18} />}
              </IconTile>
              <div>
                <div className="amb-cw-upload-title">
                  {pendingFile ? pendingFile.file.name : 'Choose a PDF or image file'}
                </div>
                <div className="amb-cw-upload-sub">
                  PDF, JPEG, PNG, or WebP · Max 10 MB · Stored in private batch storage
                </div>
              </div>
            </div>
            <div className="amb-cw-upload-actions">
              {pendingFile && error ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleRetry}
                  disabled={disabled}
                  leftIcon={<RefreshIcon size={14} />}
                >
                  Retry upload
                </Button>
              ) : null}
              <Button
                variant={pendingFile && error ? 'secondary' : 'primary'}
                size="sm"
                onClick={triggerBrowse}
                disabled={disabled}
                leftIcon={<UploadIcon size={14} />}
              >
                {pendingFile && error ? 'Choose another' : 'Select file'}
              </Button>
              {pendingFile ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleRemove}
                  disabled={disabled}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </div>
        )}

        {error ? (
          <p className="amb-cw-upload-error-text" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
