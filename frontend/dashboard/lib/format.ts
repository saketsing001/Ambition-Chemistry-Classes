// Pure formatting & parsing utilities.
// Money math strictly uses BigInt on decimal paise strings — zero floating-point math.

const PAISE_PATTERN = /^[0-9]+$/
const POSITIVE_PAISE_PATTERN = /^[1-9][0-9]{0,15}$/
const INR_INPUT_PATTERN = /^\d+(?:\.\d{1,2})?$/
const TIME_OF_DAY_PATTERN = /^([01][0-9]|2[0-3]):([0-5][0-9])$/
const E164_PATTERN = /^\+[1-9]\d{7,14}$/
const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits
  const lastThree = digits.slice(-3)
  const rest = digits.slice(0, -3)
  const grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${grouped},${lastThree}`
}

export function formatPaiseToInr(
  paise: string | null | undefined,
  options?: { showDecimals?: boolean },
): string {
  if (paise === null || paise === undefined || paise === '') return '—'
  const trimmed = paise.trim()
  const negative = trimmed.startsWith('-')
  const unsigned = negative ? trimmed.slice(1) : trimmed
  if (!PAISE_PATTERN.test(unsigned)) return '—'

  const value = BigInt(unsigned)
  const rupees = value / 100n
  const rem = value % 100n
  const rupeeText = groupIndianDigits(rupees.toString())
  const showDecimals = options?.showDecimals ?? rem !== 0n
  const fraction = showDecimals ? `.${rem.toString().padStart(2, '0')}` : ''
  return `${negative ? '-' : ''}₹${rupeeText}${fraction}`
}

export function parseInrToPaise(input: string): string | null {
  const cleaned = input.replace(/[₹,\s]/g, '').trim()
  if (!cleaned || !INR_INPUT_PATTERN.test(cleaned)) return null
  const [rupeePart, fracPart = ''] = cleaned.split('.')
  const paise = BigInt(rupeePart) * 100n + BigInt(fracPart.padEnd(2, '0'))
  if (paise <= 0n) return null
  const result = paise.toString()
  return POSITIVE_PAISE_PATTERN.test(result) ? result : null
}

export function sumPaise(values: readonly string[]): string {
  let total = 0n
  for (const raw of values) {
    const trimmed = raw.trim()
    if (!PAISE_PATTERN.test(trimmed)) {
      throw new Error('Invalid paise decimal string.')
    }
    total += BigInt(trimmed)
  }
  return total.toString()
}

export function subtractPaise(left: string, right: string): string {
  if (!PAISE_PATTERN.test(left.trim()) || !PAISE_PATTERN.test(right.trim())) {
    throw new Error('Invalid paise decimal string.')
  }
  return (BigInt(left.trim()) - BigInt(right.trim())).toString()
}

export function comparePaise(left: string, right: string): number {
  if (!PAISE_PATTERN.test(left.trim()) || !PAISE_PATTERN.test(right.trim())) {
    throw new Error('Invalid paise decimal string.')
  }
  const a = BigInt(left.trim())
  const b = BigInt(right.trim())
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function toValidDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function resolveTimeZone(timeZone?: string | null): string {
  if (!timeZone) return DEFAULT_TIME_ZONE
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone })
    return timeZone
  } catch {
    return DEFAULT_TIME_ZONE
  }
}

export function formatDate(
  value: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE,
  options?: { weekday?: 'short' | 'long'; month?: 'short' | 'long'; includeYear?: boolean },
): string {
  const date = toValidDate(value)
  if (!date) return '—'
  const tz = resolveTimeZone(timeZone)
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    day: 'numeric',
    month: options?.month ?? 'short',
    ...(options?.weekday ? { weekday: options.weekday } : {}),
    ...(options?.includeYear !== false ? { year: 'numeric' } : {}),
  }).format(date)
}

export function formatDateOnly(
  isoDate: string | null | undefined,
  options?: { weekday?: 'short' | 'long'; month?: 'short' | 'long'; includeYear?: boolean },
): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—'
  const [y, m, d] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: options?.month ?? 'short',
    ...(options?.weekday ? { weekday: options.weekday } : {}),
    ...(options?.includeYear !== false ? { year: 'numeric' } : {}),
  }).format(utc)
}

export function formatTime(
  value: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const date = toValidDate(value)
  if (!date) return '—'
  const tz = resolveTimeZone(timeZone)
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

export function formatDateTime(
  value: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const date = toValidDate(value)
  if (!date) return '—'
  const tz = resolveTimeZone(timeZone)
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

export function formatTimeOfDay(hhmm: string | null | undefined): string {
  if (!hhmm) return '—'
  const match = TIME_OF_DAY_PATTERN.exec(hhmm.trim())
  if (!match) return '—'
  const hour24 = Number(match[1])
  const minute = match[2]
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return `${hour12}:${minute} ${period}`
}

export function todayInTimeZone(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): string {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const year = parts.find(p => p.type === 'year')?.value ?? '1970'
  const month = parts.find(p => p.type === 'month')?.value ?? '01'
  const day = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

export function getLocalGreeting(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): string {
  const tz = resolveTimeZone(timeZone)
  const hourPart = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    hour12: false,
  }).format(now)
  const hour = Number(hourPart) % 24
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function formatPercent(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value.toFixed(decimals)}%`
}

export function formatInitials(name: string | null | undefined, fallback = 'S'): string {
  if (!name) return fallback.slice(0, 2).toUpperCase()
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return fallback.slice(0, 2).toUpperCase()
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

// Accepts either:
// - 10-digit Indian mobile number (normalized to +91XXXXXXXXXX)
// - Full E.164 number (+91..., or reserved test ranges like +120255501XX)
export function normalizePhoneToE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim()
  if (!cleaned) return null
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`
  }
  if (/^91\d{10}$/.test(cleaned)) {
    return `+${cleaned}`
  }
  if (E164_PATTERN.test(cleaned)) {
    return cleaned
  }
  return null
}

export function formatPhoneDisplay(e164: string | null | undefined): string {
  if (!e164) return '—'
  if (/^\+91\d{10}$/.test(e164)) {
    return `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`
  }
  return e164
}

export function maskPhone(e164: string | null | undefined): string {
  if (!e164) return '—'
  const digits = e164.replace(/\D/g, '')
  if (digits.length < 4) return '••••'
  return `••••••${digits.slice(-4)}`
}

// Strict relative-path validator to prevent open redirects via ?next=
export function safeNextPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/')) return fallback
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) return fallback
  if (/^\/(login)(?:[/?#]|$)/i.test(trimmed)) return fallback
  try {
    const parsed = new URL(trimmed, 'http://localhost')
    if (parsed.origin !== 'http://localhost') return fallback
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
