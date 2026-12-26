import Link from 'next/link'
import { formatTime } from '../../lib/format'
import type { ClassLevel, Medium, OverviewClassSession, OverviewSessionState } from '../../lib/types'
import {
  ArrowRightIcon,
  Badge,
  CalendarIcon,
  Card,
  CardHeader,
  ChevronRightIcon,
  EmptyState,
  type BadgeTone,
} from '../ui'

export interface TodaysClassesCardProps {
  classes: OverviewClassSession[]
  overviewDate: string
}

function formatTimeUpper(iso: string, timeZone: string): string {
  return formatTime(iso, timeZone).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase())
}

function formatMediumShort(medium: Medium): string {
  return medium === 'HINDI' ? 'Hindi' : 'English'
}

function accentToneForClass(state: OverviewSessionState, classLevel: ClassLevel): string {
  if (state === 'CANCELLED') return 'neutral'
  if (state === 'CLOSED') return 'sage'
  if (state === 'IN_PROGRESS') return 'blue'
  if (classLevel === '12th') return 'amber'
  if (classLevel === 'Dropper') return 'violet'
  return 'blue'
}

function badgeForState(state: OverviewSessionState): { label: string; tone: BadgeTone } | null {
  if (state === 'CANCELLED') return { label: 'Cancelled', tone: 'error' }
  if (state === 'CLOSED') return { label: 'Closed', tone: 'sage' }
  if (state === 'IN_PROGRESS') return { label: 'In progress', tone: 'blue' }
  return null
}

export function TodaysClassesCard({ classes, overviewDate }: TodaysClassesCardProps) {
  return (
    <Card padding="md">
      <CardHeader
        title="Today's classes"
        action={
          <Link href="/batches" className="amb-card-action">
            <span>Batches</span>
            <ArrowRightIcon size={14} />
          </Link>
        }
      />

      {classes.length === 0 ? (
        <EmptyState
          compact
          icon={<CalendarIcon size={20} />}
          title="No classes today"
          description="There are no sessions scheduled across your batches for this date."
        />
      ) : (
        <div className="amb-overview-classes-list">
          {classes.map((session) => {
            const stateBadge = badgeForState(session.state)
            const accent = accentToneForClass(session.state, session.classLevel)
            const startLabel = formatTimeUpper(session.startsAt, session.timeZone)
            const endLabel = formatTimeUpper(session.endsAt, session.timeZone)
            const meta = `${formatMediumShort(session.medium)} · ${session.classLevel}`
            const attendanceHref = `/attendance?batchId=${encodeURIComponent(session.batchId)}&date=${encodeURIComponent(overviewDate)}`
            const canManage = session.state !== 'CANCELLED' && session.state !== 'CLOSED'
            const manageHref = `/batches/${encodeURIComponent(session.batchId)}?tab=timetable&sessionId=${encodeURIComponent(session.sessionId)}`

            return (
              <div
                key={session.sessionId}
                className={
                  session.state === 'CANCELLED'
                    ? 'amb-overview-class-row amb-overview-class-row--cancelled'
                    : 'amb-overview-class-row'
                }
              >
                <Link
                  href={attendanceHref}
                  className="amb-overview-class-main"
                  aria-label={`${session.batchName}, ${startLabel} to ${endLabel}, ${meta}${stateBadge ? `, ${stateBadge.label}` : ''}. Open attendance`}
                >
                  <div className="amb-overview-class-time">
                    <div className="amb-overview-class-time-primary">{startLabel}</div>
                    <div className="amb-overview-class-time-secondary">{endLabel}</div>
                  </div>
                  <span
                    className={`amb-class-accent amb-class-accent--${accent}`}
                    aria-hidden="true"
                  />
                  <div className="amb-class-body">
                    <div className="amb-overview-class-top">
                      <span className="amb-class-title truncate">{session.batchName}</span>
                      {stateBadge ? (
                        <Badge tone={stateBadge.tone} size="sm">
                          {stateBadge.label}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="amb-class-meta">{meta}</div>
                  </div>
                  {!canManage ? (
                    <span className="amb-overview-class-chevron" aria-hidden="true">
                      <ChevronRightIcon size={16} />
                    </span>
                  ) : null}
                </Link>
                {canManage ? (
                  <Link
                    href={manageHref}
                    className="amb-overview-class-manage"
                    aria-label={`Manage ${session.batchName} session at ${startLabel}`}
                  >
                    Manage
                  </Link>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
