import type { FeePlanInput, PlanKind, StaffSession, Weekday } from '../../lib/types'
import { parseInrToPaise, sumPaise } from '../../lib/format'

export const WEEKDAY_ORDER: readonly Weekday[] = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
]

export const WEEKDAY_SHORT: Record<Weekday, string> = {
  MON: 'Mon',
  TUE: 'Tue',
  WED: 'Wed',
  THU: 'Thu',
  FRI: 'Fri',
  SAT: 'Sat',
  SUN: 'Sun',
}

export const WEEKDAY_LONG: Record<Weekday, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
}

const JS_DAY_TO_WEEKDAY: readonly Weekday[] = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
]

export const COMMON_TIME_ZONES: readonly string[] = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
]

export const MAX_BULK_DAYS = 366
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_PATTERN = /^([01][0-9]|2[0-3]):([0-5][0-9])$/
const POSITIVE_PAISE_PATTERN = /^[1-9][0-9]{0,15}$/

export function isValidDateStr(value: string): boolean {
  const match = DATE_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export function isValidTimeStr(value: string): boolean {
  return TIME_PATTERN.test(value)
}

export function isValidTimeZone(tz: string): boolean {
  const trimmed = tz.trim()
  if (!trimmed || trimmed.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed })
    return true
  } catch {
    return false
  }
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const match = DATE_PATTERN.exec(dateStr)
  if (!match) return dateStr
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function daysBetweenDateStr(fromStr: string, toStr: string): number {
  const f = DATE_PATTERN.exec(fromStr)
  const t = DATE_PATTERN.exec(toStr)
  if (!f || !t) return 0
  const fromMs = Date.UTC(Number(f[1]), Number(f[2]) - 1, Number(f[3]))
  const toMs = Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]))
  return Math.round((toMs - fromMs) / 86_400_000)
}

export function weekdayOfDateStr(dateStr: string): Weekday {
  const match = DATE_PATTERN.exec(dateStr)
  if (!match) return 'MON'
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return JS_DAY_TO_WEEKDAY[date.getUTCDay()]
}

export function formatWeekdaysSummary(days: readonly Weekday[]): string {
  const ordered = WEEKDAY_ORDER.filter(d => days.includes(d))
  if (ordered.length === 7) return 'Daily'
  if (ordered.length === 0) return '—'
  return ordered.map(d => WEEKDAY_SHORT[d]).join(', ')
}

export function getZonedParts(instant: Date, timeZone: string) {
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

export function utcIsoToLocalDateStr(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const p = getZonedParts(date, timeZone)
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function utcIsoToLocalTimeStr(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const p = getZonedParts(date, timeZone)
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

/**
 * Converts a local wall-clock YYYY-MM-DD + HH:MM in an IANA time zone to a UTC ISO string.
 * Returns null if the local time does not exist (e.g., DST spring-forward gap).
 */
export function zonedLocalToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string | null {
  const dMatch = DATE_PATTERN.exec(dateStr)
  const tMatch = TIME_PATTERN.exec(timeStr)
  if (!dMatch || !tMatch || !isValidDateStr(dateStr) || !isValidTimeZone(timeZone)) {
    return null
  }
  const year = Number(dMatch[1])
  const month = Number(dMatch[2])
  const day = Number(dMatch[3])
  const hour = Number(tMatch[1])
  const minute = Number(tMatch[2])

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  let guess = targetAsUtc

  for (let i = 0; i < 3; i++) {
    const actual = getZonedParts(new Date(guess), timeZone)
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0,
    )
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
    return null
  }
  return result.toISOString()
}

export function getMonthKeyFromDate(dateStr: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr.slice(0, 7) : ''
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`
}

export function getMonthBounds(monthKey: string): { firstDay: string; lastDay: string } {
  const [y, m] = monthKey.split('-').map(Number)
  const firstDay = `${monthKey}-01`
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lastDay = `${monthKey}-${String(last).padStart(2, '0')}`
  return { firstDay, lastDay }
}

export function formatMonthHeading(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0))
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utc)
}

export interface CalendarCell {
  dateStr: string
  dayNumber: number
  inCurrentMonth: boolean
}

export function buildMonthGridCells(monthKey: string): CalendarCell[] {
  const { firstDay, lastDay } = getMonthBounds(monthKey)
  const firstWeekday = weekdayOfDateStr(firstDay)
  const leading = WEEKDAY_ORDER.indexOf(firstWeekday)
  const daysInMonth = Number(lastDay.slice(8, 10))
  const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7

  const startDate = addDaysToDateStr(firstDay, -leading)
  const cells: CalendarCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const dateStr = addDaysToDateStr(startDate, i)
    cells.push({
      dateStr,
      dayNumber: Number(dateStr.slice(8, 10)),
      inCurrentMonth: dateStr.slice(0, 7) === monthKey,
    })
  }
  return cells
}

export type SessionVisualStatus = 'cancelled' | 'closed' | 'rescheduled' | 'scheduled'

export function getSessionVisualStatus(session: StaffSession): SessionVisualStatus {
  if (session.cancelledAt !== null) return 'cancelled'
  if (session.closedAt !== null) return 'closed'
  if (session.rescheduledAt !== null) return 'rescheduled'
  return 'scheduled'
}

export interface BulkPreviewResult {
  validRange: boolean
  error: string | null
  scheduledDates: string[]
  skippedHolidayDates: string[]
  skippedOutOfRangeDates: string[]
}

export function computeBulkPreview(params: {
  from: string
  to: string
  weekdays: readonly Weekday[]
  excludeDates: readonly string[]
  batchStartsOn: string
  batchEndsOn: string | null
}): BulkPreviewResult {
  const { from, to, weekdays, excludeDates, batchStartsOn, batchEndsOn } = params
  if (!isValidDateStr(from) || !isValidDateStr(to)) {
    return {
      validRange: false,
      error: 'Enter valid start and end dates (YYYY-MM-DD).',
      scheduledDates: [],
      skippedHolidayDates: [],
      skippedOutOfRangeDates: [],
    }
  }
  if (to < from) {
    return {
      validRange: false,
      error: 'End date must be on or after start date.',
      scheduledDates: [],
      skippedHolidayDates: [],
      skippedOutOfRangeDates: [],
    }
  }
  const spanDays = daysBetweenDateStr(from, to) + 1
  if (spanDays > MAX_BULK_DAYS) {
    return {
      validRange: false,
      error: `Date range cannot exceed ${MAX_BULK_DAYS} days (currently ${spanDays} days).`,
      scheduledDates: [],
      skippedHolidayDates: [],
      skippedOutOfRangeDates: [],
    }
  }
  if (weekdays.length === 0) {
    return {
      validRange: false,
      error: 'Select at least one weekday.',
      scheduledDates: [],
      skippedHolidayDates: [],
      skippedOutOfRangeDates: [],
    }
  }

  const weekdaySet = new Set(weekdays)
  const holidaySet = new Set(excludeDates)
  const scheduledDates: string[] = []
  const skippedHolidayDates: string[] = []
  const skippedOutOfRangeDates: string[] = []

  for (let i = 0; i < spanDays; i++) {
    const dateStr = addDaysToDateStr(from, i)
    if (!weekdaySet.has(weekdayOfDateStr(dateStr))) continue
    if (dateStr < batchStartsOn || (batchEndsOn !== null && dateStr > batchEndsOn)) {
      skippedOutOfRangeDates.push(dateStr)
      continue
    }
    if (holidaySet.has(dateStr)) {
      skippedHolidayDates.push(dateStr)
      continue
    }
    scheduledDates.push(dateStr)
  }

  return {
    validRange: true,
    error: scheduledDates.length === 0 ? 'No class dates match these settings.' : null,
    scheduledDates,
    skippedHolidayDates,
    skippedOutOfRangeDates,
  }
}

export function paiseToInrInputValue(paise: string): string {
  if (!/^[0-9]+$/.test(paise)) return ''
  const value = BigInt(paise)
  const rupees = value / 100n
  const rem = value % 100n
  if (rem === 0n) return rupees.toString()
  return `${rupees.toString()}.${rem.toString().padStart(2, '0')}`
}

export interface PlanDraftPart {
  id: string
  amountInr: string
  dueOn: string
}

export interface PlanDraft {
  kind: PlanKind
  totalInr: string
  parts: PlanDraftPart[]
}

export interface PlanValidationResult {
  plan: FeePlanInput | null
  error: string | null
  totalPaise: string | null
  partsSumPaise: string | null
}

export function validatePlanDraft(draft: PlanDraft): PlanValidationResult {
  const totalPaise = parseInrToPaise(draft.totalInr)
  if (!totalPaise || !POSITIVE_PAISE_PATTERN.test(totalPaise)) {
    return {
      plan: null,
      error: 'Enter a valid positive total amount in INR (up to 2 decimal places).',
      totalPaise: null,
      partsSumPaise: null,
    }
  }

  if (draft.kind === 'ONE_TIME' && draft.parts.length !== 1) {
    return {
      plan: null,
      error: 'One-time plan must have exactly one payment date.',
      totalPaise,
      partsSumPaise: null,
    }
  }
  if (draft.kind === 'INSTALLMENT' && draft.parts.length < 2) {
    return {
      plan: null,
      error: 'Installment plan must have at least two installments.',
      totalPaise,
      partsSumPaise: null,
    }
  }

  const parsedParts: Array<{ sequence: number; amountPaise: string; dueOn: string }> = []
  for (let i = 0; i < draft.parts.length; i++) {
    const part = draft.parts[i]
    const amountPaise =
      draft.kind === 'ONE_TIME' ? totalPaise : parseInrToPaise(part.amountInr)
    if (!amountPaise || !POSITIVE_PAISE_PATTERN.test(amountPaise)) {
      return {
        plan: null,
        error: `Enter a valid positive amount for installment ${i + 1}.`,
        totalPaise,
        partsSumPaise: null,
      }
    }
    if (!isValidDateStr(part.dueOn)) {
      return {
        plan: null,
        error: `Enter a valid due date for ${draft.kind === 'ONE_TIME' ? 'payment' : `installment ${i + 1}`}.`,
        totalPaise,
        partsSumPaise: null,
      }
    }
    if (i > 0 && part.dueOn < parsedParts[i - 1].dueOn) {
      return {
        plan: null,
        error: `Due dates must be in chronological order (check installment ${i + 1}).`,
        totalPaise,
        partsSumPaise: null,
      }
    }
    parsedParts.push({
      sequence: i + 1,
      amountPaise,
      dueOn: part.dueOn,
    })
  }

  const partsSumPaise = sumPaise(parsedParts.map(p => p.amountPaise))
  if (BigInt(partsSumPaise) !== BigInt(totalPaise)) {
    return {
      plan: null,
      error: 'Installment amounts must add up exactly to the total plan amount.',
      totalPaise,
      partsSumPaise,
    }
  }

  return {
    plan: {
      kind: draft.kind,
      totalPaise,
      parts: parsedParts,
    },
    error: null,
    totalPaise,
    partsSumPaise,
  }
}

export function sortSessionsChronologically(sessions: readonly StaffSession[]): StaffSession[] {
  return [...sessions].sort((a, b) => {
    const diff = Date.parse(a.startsAt) - Date.parse(b.startsAt)
    if (diff !== 0) return diff
    return a.id.localeCompare(b.id)
  })
}

export function getStaffBatchErrorText(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message.trim()
  }
  return fallback
}
