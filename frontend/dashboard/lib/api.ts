import type {
  AllowedMediaType,
  ApiErrorBody,
  AssetReference,
  ChallengeInput,
  ChallengeResponse,
  FilePurpose,
  SessionResponse,
  StaffVerifyResponse,
  VerifyInput,
} from './types'

export const API_BASE_PATH = '/api/v1'

export class ApiClientError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfterSeconds: number | null
  readonly isNetworkError: boolean

  constructor(params: {
    status: number
    code: string
    message: string
    retryAfterSeconds?: number | null
    isNetworkError?: boolean
  }) {
    super(params.message)
    this.name = 'ApiClientError'
    this.status = params.status
    this.code = params.code
    this.retryAfterSeconds = params.retryAfterSeconds ?? null
    this.isNetworkError = Boolean(params.isNetworkError)
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  get isForbidden(): boolean {
    return this.status === 403
  }

  get isNotFound(): boolean {
    return this.status === 404
  }

  get isConflict(): boolean {
    return this.status === 409
  }

  get isRateLimited(): boolean {
    return this.status === 429
  }

  get isValidationError(): boolean {
    return this.status === 400 || this.status === 422
  }
}

export function isApiError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError
}

type UnauthorizedHandler = () => void
let unauthorizedHandler: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null
  const trimmed = headerValue.trim()
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null
  }
  const parsedDate = Date.parse(trimmed)
  if (Number.isNaN(parsedDate)) return null
  return Math.max(0, Math.ceil((parsedDate - Date.now()) / 1000))
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Check the request fields and try again.'
    case 401:
      return 'Please sign in again.'
    case 403:
      return 'You do not have access to perform this action.'
    case 404:
      return 'The requested record could not be found.'
    case 409:
      return 'This action conflicts with the current record state.'
    case 413:
      return 'The uploaded file exceeds the allowed size limit.'
    case 429:
      return 'Too many requests. Please wait before trying again.'
    case 503:
      return 'Service is temporarily unavailable. Please try again.'
    default:
      return 'Something went wrong. Please try again.'
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'))
  const contentType = response.headers.get('content-type') || ''
  let code = `HTTP_${response.status}`
  let message = defaultMessageForStatus(response.status)

  if (contentType.includes('application/json')) {
    try {
      const payload = (await response.json()) as Partial<ApiErrorBody>
      if (payload?.error && typeof payload.error === 'object') {
        if (typeof payload.error.code === 'string' && payload.error.code.trim()) {
          code = payload.error.code.trim()
        }
        if (typeof payload.error.message === 'string' && payload.error.message.trim()) {
          message = payload.error.message.trim()
        }
      }
    } catch {
      // Keep safe status-derived message.
    }
  }

  return new ApiClientError({
    status: response.status,
    code,
    message,
    retryAfterSeconds,
  })
}

export type QueryValue = string | number | boolean | null | undefined

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, QueryValue>
  body?: unknown
  headers?: Record<string, string | undefined>
  signal?: AbortSignal
  idempotencyKey?: string
  skipAuthHandler?: boolean
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  const base = `${API_BASE_PATH}${normalized}`
  if (!query) return base
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

function notifyIfUnauthorized(error: ApiClientError, skipAuthHandler?: boolean): void {
  // Strictly only 401 triggers session clearing. 403/404 are scoped denials.
  if (error.status === 401 && !skipAuthHandler && unauthorizedHandler) {
    unauthorizedHandler()
  }
}

export async function apiRequest<T = void>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const url = buildUrl(path, options.query)
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (options.headers) {
    for (const [key, value] of Object.entries(options.headers)) {
      if (value !== undefined) headers[key] = value
    }
  }

  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }

  let body: BodyInit | undefined
  if (options.body !== undefined) {
    if (!headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }
    body = JSON.stringify(options.body)
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body,
      signal: options.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the server. Check your connection and try again.',
      isNetworkError: true,
    })
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response)
    notifyIfUnauthorized(error, options.skipAuthHandler)
    throw error
  }

  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined as T
  }

  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    return undefined as T
  }

  return (await response.json()) as T
}

const ALLOWED_MEDIA_TYPES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])

export interface UploadAssetOptions {
  signal?: AbortSignal
  idempotencyKey?: string
  mediaType?: AllowedMediaType
  skipAuthHandler?: boolean
}

// Uploads raw binary bytes to POST /v1/assets?purpose=... (matching FilesController).
export async function apiUploadAsset(
  purpose: FilePurpose,
  file: Blob | File,
  options: UploadAssetOptions = {},
): Promise<AssetReference> {
  const mediaType = (options.mediaType ?? file.type ?? '').trim().toLowerCase()
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) {
    throw new ApiClientError({
      status: 400,
      code: 'INVALID_FILE_TYPE',
      message: 'Upload a PDF, JPEG, PNG, or WebP file.',
    })
  }
  if (file.size <= 0) {
    throw new ApiClientError({
      status: 400,
      code: 'INVALID_FILE_SIZE',
      message: 'The selected file is empty.',
    })
  }

  const url = buildUrl('/assets', { purpose })
  const headers: Record<string, string> = {
    'Content-Type': mediaType,
    Accept: 'application/json',
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: file,
      signal: options.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Upload interrupted. Check your connection and retry.',
      isNetworkError: true,
    })
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response)
    notifyIfUnauthorized(error, options.skipAuthHandler)
    throw error
  }

  return (await response.json()) as AssetReference
}

export interface DownloadedAsset {
  blob: Blob
  contentType: string
  filename: string
}

function safeDownloadFilename(disposition: string | null, assetId: string): string {
  const match = disposition?.match(/filename="([A-Za-z0-9._-]{1,120})"/)
  return match?.[1] ?? `asset-${assetId}`
}

export async function apiDownloadAsset(
  assetId: string,
  options: { signal?: AbortSignal; skipAuthHandler?: boolean } = {},
): Promise<DownloadedAsset> {
  const url = buildUrl(`/assets/${encodeURIComponent(assetId)}/content`)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to download file. Please try again.',
      isNetworkError: true,
    })
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response)
    notifyIfUnauthorized(error, options.skipAuthHandler)
    throw error
  }

  const blob = await response.blob()
  return {
    blob,
    contentType: response.headers.get('content-type') || 'application/octet-stream',
    filename: safeDownloadFilename(response.headers.get('content-disposition'), assetId),
  }
}

export function createIdempotencyKey(prefix = 'amb'): string {
  const safePrefix = prefix.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24) || 'amb'
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  return `${safePrefix}-${random}`
}

// Identity API helpers (always same-origin via /api/v1 BFF proxy)
export function requestOtpChallenge(
  input: ChallengeInput,
  options?: { signal?: AbortSignal },
): Promise<ChallengeResponse> {
  return apiRequest<ChallengeResponse>('/auth/challenges', {
    method: 'POST',
    body: input,
    signal: options?.signal,
    skipAuthHandler: true,
  })
}

export function verifyOtpChallenge(
  input: VerifyInput,
  options?: { signal?: AbortSignal },
): Promise<StaffVerifyResponse> {
  return apiRequest<StaffVerifyResponse>('/auth/verify', {
    method: 'POST',
    body: input,
    signal: options?.signal,
    skipAuthHandler: true,
  })
}

export function getCurrentSession(options?: {
  signal?: AbortSignal
}): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/me/session', {
    method: 'GET',
    signal: options?.signal,
    skipAuthHandler: true,
  })
}

export function logoutSession(options?: { signal?: AbortSignal }): Promise<void> {
  return apiRequest<void>('/auth/logout', {
    method: 'POST',
    signal: options?.signal,
    skipAuthHandler: true,
  })
}
