import { apiDownloadAsset } from '../../lib/api'
import { todayInTimeZone } from '../../lib/format'
import type { AllowedMediaType } from '../../lib/types'

// Matches backend/src/modules/files/storage.ts maxCourseworkBytes default (10 MB).
export const COURSEWORK_MAX_BYTES = 10 * 1024 * 1024

export const ALLOWED_COURSEWORK_ACCEPT =
  'application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp'

const ALLOWED_MEDIA_TYPES = new Set<AllowedMediaType>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])

const EXTENSION_TO_MEDIA_TYPE: Record<string, AllowedMediaType> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export function validateCourseworkFile(
  file: File,
): { ok: true; mediaType: AllowedMediaType } | { ok: false; error: string } {
  if (file.size <= 0) {
    return { ok: false, error: 'The selected file is empty. Choose another file.' }
  }
  if (file.size > COURSEWORK_MAX_BYTES) {
    return {
      ok: false,
      error: 'File exceeds the 10 MB coursework limit. Upload a smaller PDF or image.',
    }
  }

  const ext = file.name.split('.').pop()?.trim().toLowerCase() ?? ''
  const extMediaType = EXTENSION_TO_MEDIA_TYPE[ext]
  const declared = file.type.trim().toLowerCase() as AllowedMediaType

  if (declared && !ALLOWED_MEDIA_TYPES.has(declared)) {
    return {
      ok: false,
      error: 'Only PDF, JPEG, PNG, and WebP files are allowed.',
    }
  }

  if (!extMediaType) {
    return {
      ok: false,
      error: 'Unsupported file extension. Allowed formats: .pdf, .jpg, .jpeg, .png, .webp.',
    }
  }

  // If browser supplied both MIME and extension, require them to agree.
  if (declared && declared !== extMediaType) {
    return {
      ok: false,
      error: 'File extension does not match the detected file type. Choose a valid PDF or image.',
    }
  }

  return { ok: true, mediaType: declared || extMediaType }
}

// Authenticated private file download via same-origin BFF proxy.
// Never exposes raw storage keys or public URLs.
export async function downloadPrivateAsset(
  assetId: string,
  options?: { signal?: AbortSignal },
): Promise<string> {
  const downloaded = await apiDownloadAsset(assetId, options)
  const objectUrl = URL.createObjectURL(downloaded.blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = downloaded.filename
    anchor.rel = 'noopener'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
  return downloaded.filename
}

function resolveTimeZone(timeZone?: string | null): string {
  const candidate = timeZone?.trim() || 'Asia/Kolkata'
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone: candidate })
    return candidate
  } catch {
    return 'Asia/Kolkata'
  }
}

function wallClockPartsInZone(date: Date, timeZone: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0')
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
    second: read('second'),
  }
}

function zoneOffsetMs(utcDate: Date, timeZone: string): number {
  const p = wallClockPartsInZone(utcDate, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - utcDate.getTime()
}

// Converts a local YYYY-MM-DD date and HH:mm time in `timeZone` to an ISO UTC string.
// Iterates twice to handle DST boundaries accurately.
export function localDateTimeInTimeZoneToIso(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null,
): string | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim())
  if (!dateMatch || !timeMatch) return null

  const year = Number(dateMatch[1])
  const month = Number(dateMatch[2])
  const day = Number(dateMatch[3])
  const hour = Number(timeMatch[1])
  const minute = Number(timeMatch[2])

  const tz = resolveTimeZone(timeZone)
  const guessUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  const offset1 = zoneOffsetMs(new Date(guessUtcMs), tz)
  const candidate1 = guessUtcMs - offset1
  const offset2 = zoneOffsetMs(new Date(candidate1), tz)
  const finalDate = new Date(guessUtcMs - offset2)

  // Verify the local wall-clock parts round-trip (guards against nonexistent DST gap times).
  const check = wallClockPartsInZone(finalDate, tz)
  if (
    check.year !== year ||
    check.month !== month ||
    check.day !== day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    return null
  }
  return finalDate.toISOString()
}

export function defaultDeadlineInTimeZone(timeZone?: string | null): { date: string; time: string } {
  const tz = resolveTimeZone(timeZone)
  const today = todayInTimeZone(tz)
  const [y, m, d] = today.split('-').map(Number)
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0))
  const date = tomorrow.toISOString().slice(0, 10)
  return { date, time: '18:00' }
}

export function safeTimeZoneLabel(timeZone?: string | null): string {
  return resolveTimeZone(timeZone)
}
