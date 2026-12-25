import { HttpException } from '@nestjs/common'
import { FilePurpose } from '../../generated/prisma/client'

export type AllowedMediaType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'

const MEDIA_EXTENSIONS: Record<AllowedMediaType, 'pdf' | 'jpg' | 'png' | 'webp'> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const PURPOSE_MEDIA_TYPES: Record<FilePurpose, readonly AllowedMediaType[]> = {
  [FilePurpose.ATTENDANCE]: ['image/jpeg', 'image/png', 'image/webp'],
  [FilePurpose.MATERIAL]: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  [FilePurpose.ASSIGNMENT]: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  [FilePurpose.SUBMISSION]: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._-]{8,128}$/
export const STORAGE_KEY_PATTERN =
  /^(attendance|material|assignment|submission)\/\d{4}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/

export function failFile(status: number, code: string, message: string): never {
  throw new HttpException({ error: { code, message } }, status)
}

export function parsePurpose(raw: unknown): FilePurpose {
  if (typeof raw !== 'string' || !Object.values(FilePurpose).includes(raw as FilePurpose)) {
    failFile(400, 'INVALID_PURPOSE', 'Specify a valid file purpose.')
  }
  return raw as FilePurpose
}

export function parseMediaType(raw: unknown, purpose: FilePurpose): AllowedMediaType {
  if (typeof raw !== 'string') {
    failFile(400, 'INVALID_FILE_TYPE', 'Specify a supported Content-Type header.')
  }
  const normalized = raw.trim().toLowerCase()
  const allowed = PURPOSE_MEDIA_TYPES[purpose]
  if (!allowed.includes(normalized as AllowedMediaType)) {
    failFile(400, 'INVALID_FILE_TYPE', 'This file type is not allowed for the selected purpose.')
  }
  return normalized as AllowedMediaType
}

export function parseDeclaredLength(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    failFile(400, 'INVALID_FILE_SIZE', 'Content-Length must be a positive integer.')
  }
  const value = Number(raw.trim())
  if (!Number.isSafeInteger(value) || value <= 0) {
    failFile(400, 'INVALID_FILE_SIZE', 'File must not be empty.')
  }
  return value
}

export function parseIdempotencyKey(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    failFile(400, 'INVALID_INPUT', 'Check the Idempotency-Key header.')
  }
  return raw
}

export function parseAssetId(raw: unknown): string {
  if (typeof raw !== 'string' || !UUID_PATTERN.test(raw)) {
    failFile(400, 'INVALID_INPUT', 'Check the asset ID.')
  }
  return raw
}

export function extensionForMediaType(mediaType: AllowedMediaType): 'pdf' | 'jpg' | 'png' | 'webp' {
  return MEDIA_EXTENSIONS[mediaType]
}

export function sniffMediaType(header: Buffer): AllowedMediaType | null {
  if (header.length >= 5 &&
    header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 &&
    header[3] === 0x46 && header[4] === 0x2d) {
    return 'application/pdf'
  }
  if (header.length >= 3 &&
    header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg'
  }
  if (header.length >= 8 &&
    header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 &&
    header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a) {
    return 'image/png'
  }
  if (header.length >= 12 &&
    header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
    header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) {
    return 'image/webp'
  }
  return null
}

export function isValidStorageKey(key: string): boolean {
  return STORAGE_KEY_PATTERN.test(key)
}

export function buildStorageKey(purpose: FilePurpose, id: string, mediaType: AllowedMediaType, now: Date): string {
  const year = String(now.getUTCFullYear()).padStart(4, '0')
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const key = `${purpose.toLowerCase()}/${year}/${month}/${id}.${extensionForMediaType(mediaType)}`
  if (!isValidStorageKey(key)) {
    failFile(500, 'FILE_STORAGE_ERROR', 'Unable to allocate private file storage.')
  }
  return key
}

export const SNIFF_HEADER_BYTES = 12
