// Local DST-safe date/time and ratio helpers for Attendance & Progress views.
// Matches backend/src/modules/batches/schedule.utils.ts and backend/src/modules/progress/progress.ts semantics.

import { todayInTimeZone } from '../../lib/format'

export const DEFAULT_TZ = 'Asia/Kolkata'

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function resolveSafeTimeZone(timeZone?: string | null): string {
  if (!timeZone) return DEFAULT_TZ
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone })
    return timeZone
  } catch {
    return DEFAULT_TZ
  }
}

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim())
}

export function isValidDateOnly(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false
  const match = DATE_ONLY_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const match = DATE_ONLY_PATTERN.exec(dateStr)
  if (!match) return dateStr
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

export function firstDayOfMonthStr(dateStr: string): string {
  const match = DATE_ONLY_PATTERN.exec(dateStr)
  if (!match) return dateStr
  return `${match[1]}-${match[2]}-01`
}

function utcInstantToLocalDateStr(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)
  const year = parts.find(p => p.type === 'year')?.value ?? '1970'
  const month = parts.find(p => p.type === 'month')?.value ?? '01'
  const day = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

/**
 * Earliest UTC instant whose local calendar date in `timeZone` is >= `dateStr`.
 * Handles DST spring-forward/fall-back transitions safely.
 */
export function startOfLocalDayIso(dateStr: string, timeZone: string): string {
  const tz = resolveSafeTimeZone(timeZone)
  const match = DATE_ONLY_PATTERN.exec(dateStr)
  if (!match) {
    throw new Error('Invalid local date string.')
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const targetSec = Math.floor(Date.UTC(year, month - 1, day, 0, 0, 0, 0) / 1000)
  let lo = targetSec - 18 * 3600
  let hi = targetSec + 18 * 3600

  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (utcInstantToLocalDateStr(new Date(mid * 1000), tz) >= dateStr) {
      hi = mid
    } else {
      lo = mid + 1
    }
  }
  return new Date(lo * 1000).toISOString()
}

/**
 * Converts inclusive calendar date inputs [fromDate, untilDate] in `timeZone`
 * into a half-open UTC ISO instant range [fromIso, untilIso).
 */
export function localDateRangeToIsoBounds(
  fromDate: string,
  untilDate: string,
  timeZone: string,
): { fromIso: string; untilIso: string } | null {
  if (!isValidDateOnly(fromDate) || !isValidDateOnly(untilDate)) return null
  if (fromDate > untilDate) return null
  const tz = resolveSafeTimeZone(timeZone)
  const fromIso = startOfLocalDayIso(fromDate, tz)
  const untilIso = startOfLocalDayIso(addDaysToDateStr(untilDate, 1), tz)
  if (Date.parse(fromIso) >= Date.parse(untilIso)) return null
  return { fromIso, untilIso }
}

export function parseQueryDateToDateOnly(raw: string | null | undefined, timeZone: string): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (isValidDateOnly(trimmed)) return trimmed
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return null
  return utcInstantToLocalDateStr(parsed, resolveSafeTimeZone(timeZone))
}

export function defaultPeriodRange(timeZone: string, days = 30): { from: string; until: string } {
  const until = todayInTimeZone(resolveSafeTimeZone(timeZone))
  const from = addDaysToDateStr(until, -(Math.max(1, days) - 1))
  return { from, until }
}

export function formatTimeRange(
  startsAt: string | Date | null | undefined,
  endsAt: string | Date | null | undefined,
  timeZone: string = DEFAULT_TZ,
): string {
  if (!startsAt || !endsAt) return '—'
  const start = startsAt instanceof Date ? startsAt : new Date(startsAt)
  const end = endsAt instanceof Date ? endsAt : new Date(endsAt)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '—'
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: resolveSafeTimeZone(timeZone),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
  return `${formatter.format(start)} – ${formatter.format(end)}`
}

/**
 * Computes percentage strictly from server integer counts.
 * Returns null when eligible === 0 so unavailable stays strictly distinct from real 0%.
 */
export function computeRatioPercent(numerator: number, eligible: number): number | null {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(eligible) || eligible <= 0) {
    return null
  }
  const safeNum = Math.max(0, Math.min(eligible, numerator))
  return Math.round((safeNum / eligible) * 10000) / 100
}

/**
 * Formats a server/ratio percentage cleanly:
 * - null/undefined → '—'
 * - 0 → '0%'
 * - 50 → '50%'
 * - 33.33 → '33.33%' (up to 2 decimal places, trailing zeros stripped)
 */
export function formatExactPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 100) / 100
  if (Number.isInteger(rounded)) return `${rounded}%`
  return `${Number(rounded.toFixed(2))}%`
}
