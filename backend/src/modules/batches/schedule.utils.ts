import { Level, Medium, Weekday } from '../../generated/prisma/client'
import { fail } from '../identity/identity.service'

export type ClassLevel = '11th' | '12th' | 'Dropper'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_PATTERN = /^([01][0-9]|2[0-3]):([0-5][0-9])$/
const ISO_INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/

export const CLASS_TO_LEVEL: Record<ClassLevel, Level> = {
  '11th': Level.CLASS_11,
  '12th': Level.CLASS_12,
  Dropper: Level.DROPPER,
}

export const LEVEL_TO_CLASS: Record<Level, ClassLevel> = {
  [Level.CLASS_11]: '11th',
  [Level.CLASS_12]: '12th',
  [Level.DROPPER]: 'Dropper',
}

export const WEEKDAY_ORDER: readonly Weekday[] = [
  Weekday.MON,
  Weekday.TUE,
  Weekday.WED,
  Weekday.THU,
  Weekday.FRI,
  Weekday.SAT,
  Weekday.SUN,
]

const JS_DAY_TO_WEEKDAY: readonly Weekday[] = [
  Weekday.SUN,
  Weekday.MON,
  Weekday.TUE,
  Weekday.WED,
  Weekday.THU,
  Weekday.FRI,
  Weekday.SAT,
]

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function assertAllowedKeys(obj: Record<string, unknown>, allowed: string[]) {
  const allowedSet = new Set(allowed)
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) fail(400, 'INVALID_INPUT', 'Unexpected field in request.')
  }
}

export function parseTrimmedString(value: unknown, maxLength: number, label: string): string {
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > maxLength || trimmed.includes('\u0000')) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  }
  return trimmed
}

export function parseUuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  }
  return value.toLowerCase()
}

export function parseIdempotencyKey(raw: string | string[] | undefined): string | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string' || !IDEMPOTENCY_PATTERN.test(raw)) {
    fail(400, 'INVALID_INPUT', 'Invalid Idempotency-Key header.')
  }
  return raw
}

export function parseClassLevel(value: unknown): { classLevel: ClassLevel; level: Level } {
  if (typeof value !== 'string' || !(value in CLASS_TO_LEVEL)) {
    fail(400, 'INVALID_INPUT', 'Invalid classLevel. Use 11th, 12th, or Dropper.')
  }
  const classLevel = value as ClassLevel
  return { classLevel, level: CLASS_TO_LEVEL[classLevel] }
}

export function parseMedium(value: unknown): Medium {
  if (value !== Medium.HINDI && value !== Medium.ENGLISH) {
    fail(400, 'INVALID_INPUT', 'Invalid medium. Use HINDI or ENGLISH.')
  }
  return value
}

export function parseTimeZone(value: unknown): string {
  const tz = parseTrimmedString(value, 64, 'timeZone')
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
  } catch {
    fail(400, 'INVALID_INPUT', 'Invalid timeZone.')
  }
  return tz
}

export function parseDateOnly(value: unknown, label: string): { date: Date; str: string } {
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  const match = DATE_PATTERN.exec(value)
  if (!match) fail(400, 'INVALID_INPUT', `Invalid ${label}. Use YYYY-MM-DD.`)
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  }
  return { date, str: value }
}

export function parseTimeOfDay(value: unknown, label: string): { date: Date; str: string } {
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `Invalid ${label}. Use HH:MM.`)
  const match = TIME_PATTERN.exec(value)
  if (!match) fail(400, 'INVALID_INPUT', `Invalid ${label}. Use HH:MM (24-hour).`)
  const hour = Number(match[1])
  const minute = Number(match[2])
  return { date: new Date(Date.UTC(1970, 0, 1, hour, minute, 0, 0)), str: value }
}

export function parseWeekdays(value: unknown, label = 'defaultWeekdays'): Weekday[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 7) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Provide 1 to 7 weekdays.`)
  }
  const seen = new Set<Weekday>()
  for (const item of value) {
    if (typeof item !== 'string' || !WEEKDAY_ORDER.includes(item as Weekday)) {
      fail(400, 'INVALID_INPUT', `Invalid weekday in ${label}. Use MON through SUN.`)
    }
    const day = item as Weekday
    if (seen.has(day)) fail(400, 'INVALID_INPUT', `Duplicate weekday in ${label}.`)
    seen.add(day)
  }
  return WEEKDAY_ORDER.filter(day => seen.has(day))
}

export function parseIsoInstant(value: unknown, label: string): Date {
  if (typeof value !== 'string') {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Use ISO 8601 UTC timestamp with timezone offset.`)
  }
  const match = ISO_INSTANT_PATTERN.exec(value)
  if (!match) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Use ISO 8601 UTC timestamp with timezone offset.`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] === undefined ? 0 : Number(match[6])
  const millisecond = match[7] === undefined ? 0 : Number(match[7].padEnd(3, '0'))

  const dateCheck = new Date(Date.UTC(year, month - 1, day))
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Calendar date does not exist.`)
  }

  if (hour > 23 || minute > 59 || second > 59) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}. Time component is out of range.`)
  }

  let offsetMs = 0
  if (match[8] !== 'Z') {
    const sign = match[9] === '+' ? 1 : -1
    const tzHour = Number(match[10])
    const tzMinute = Number(match[11])
    if (tzHour > 14 || tzMinute > 59 || (tzHour === 14 && tzMinute > 0)) {
      fail(400, 'INVALID_INPUT', `Invalid ${label}. Timezone offset is out of range.`)
    }
    offsetMs = sign * (tzHour * 60 + tzMinute) * 60_000
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, millisecond) - offsetMs
  const parsed = new Date(utcMs)
  if (Number.isNaN(parsed.getTime())) {
    fail(400, 'INVALID_INPUT', `Invalid ${label}.`)
  }
  return parsed
}

export function parseBooleanQuery(value: unknown, defaultValue: boolean, label: string): boolean {
  if (value === undefined) return defaultValue
  if (value === 'true') return true
  if (value === 'false') return false
  fail(400, 'INVALID_INPUT', `Invalid ${label}. Use true or false.`)
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function formatTimeOfDay(date: Date): string {
  return date.toISOString().slice(11, 16)
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const { date } = parseDateOnly(dateStr, 'date')
  date.setUTCDate(date.getUTCDate() + days)
  return formatDateOnly(date)
}

export function daysBetweenDateStr(fromStr: string, toStr: string): number {
  const from = parseDateOnly(fromStr, 'from').date.getTime()
  const to = parseDateOnly(toStr, 'to').date.getTime()
  return Math.round((to - from) / 86_400_000)
}

export function weekdayOfDateStr(dateStr: string): Weekday {
  const { date } = parseDateOnly(dateStr, 'date')
  return JS_DAY_TO_WEEKDAY[date.getUTCDay()]
}

function getZonedParts(instant: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(instant)
  const map: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value)
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  }
}

export function utcDateToLocalDateStr(instant: Date, timeZone: string): string {
  const p = getZonedParts(instant, timeZone)
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/**
 * Returns the earliest UTC instant whose local calendar date in `timeZone`
 * equals (or, if skipped entirely, follows) `dateStr`. Unlike zonedLocalToUtc,
 * this handles DST spring-forward transitions where 00:00 does not exist and
 * DST fall-back transitions where 00:00 occurs twice.
 */
export function startOfLocalDayUtc(dateStr: string, timeZone: string): Date {
  const dMatch = DATE_PATTERN.exec(dateStr)!
  const year = Number(dMatch[1])
  const month = Number(dMatch[2])
  const day = Number(dMatch[3])
  const targetSec = Math.floor(Date.UTC(year, month - 1, day, 0, 0, 0, 0) / 1000)
  let lo = targetSec - 18 * 3600
  let hi = targetSec + 18 * 3600

  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (utcDateToLocalDateStr(new Date(mid * 1000), timeZone) >= dateStr) {
      hi = mid
    } else {
      lo = mid + 1
    }
  }
  return new Date(lo * 1000)
}

/**
 * Converts a wall-clock date + time in an IANA time zone into a UTC Date.
 * Rejects nonexistent local times caused by DST spring-forward transitions.
 */
export function zonedLocalToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const dMatch = DATE_PATTERN.exec(dateStr)!
  const tMatch = TIME_PATTERN.exec(timeStr)!
  const year = Number(dMatch[1])
  const month = Number(dMatch[2])
  const day = Number(dMatch[3])
  const hour = Number(tMatch[1])
  const minute = Number(tMatch[2])

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  let guess = targetAsUtc

  // Two passes converge for all standard IANA DST offset changes.
  for (let i = 0; i < 3; i++) {
    const actual = getZonedParts(new Date(guess), timeZone)
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second, 0)
    const diff = targetAsUtc - actualAsUtc
    if (diff === 0) break
    guess += diff
  }

  const result = new Date(guess)
  const verified = getZonedParts(result, timeZone)
  if (
    verified.year !== year ||
    verified.month !== month ||
    verified.day !== day ||
    verified.hour !== hour ||
    verified.minute !== minute
  ) {
    fail(400, 'INVALID_SCHEDULE_TIME', `Local time ${dateStr} ${timeStr} does not exist in ${timeZone}.`)
  }
  return result
}
