import Link from 'next/link'
import { Fragment } from 'react'
import { formatDate, formatTime, todayInTimeZone } from '../../lib/format'
import type { Medium, OverviewClassSession } from '../../lib/types'
import { ArrowRightIcon, ChemistryHeroArt } from '../ui'

export interface UpNextHeroProps {
  upNext: OverviewClassSession | null
  overviewDate: string
}

function formatMediumLabel(medium: Medium): string {
  return medium === 'HINDI' ? 'Hindi medium' : 'English medium'
}

function formatTimeUpper(iso: string, timeZone: string): string {
  return formatTime(iso, timeZone).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase())
}

export function UpNextHero({ upNext, overviewDate }: UpNextHeroProps) {
  if (!upNext) {
    return (
      <section className="amb-overview-hero" aria-label="Next upcoming class">
        <div className="amb-overview-hero-copy">
          <div className="amb-overview-hero-eyebrow-row">
            <span className="amb-overview-hero-eyebrow">Up next</span>
          </div>
          <h2 className="amb-overview-hero-title">No upcoming classes</h2>
          <p className="amb-overview-hero-meta">
            Scheduled classes across your batches will appear here once added.
          </p>
          <div className="amb-overview-hero-actions">
            <Link href="/batches" className="amb-overview-hero-btn-ghost">
              <span>View batches</span>
              <ArrowRightIcon size={16} />
            </Link>
          </div>
        </div>
        <ChemistryHeroArt />
      </section>
    )
  }

  const sessionDate = todayInTimeZone(upNext.timeZone, new Date(upNext.startsAt))
  const isToday = sessionDate === overviewDate
  const timeRange = `${formatTimeUpper(upNext.startsAt, upNext.timeZone)} – ${formatTimeUpper(upNext.endsAt, upNext.timeZone)}`
  const datePrefix = isToday
    ? null
    : formatDate(upNext.startsAt, upNext.timeZone, {
        weekday: 'short',
        month: 'short',
        includeYear: false,
      })

  const metaParts: string[] = [formatMediumLabel(upNext.medium)]
  if (datePrefix) {
    metaParts.push(datePrefix)
  }
  metaParts.push(timeRange)
  if (upNext.teacherName) {
    metaParts.push(upNext.teacherName)
  }

  return (
    <section className="amb-overview-hero" aria-label="Next upcoming class">
      <div className="amb-overview-hero-copy">
        <div className="amb-overview-hero-eyebrow-row">
          <span className="amb-overview-hero-eyebrow">
            Up next · {upNext.classLevel}
          </span>
          {upNext.state === 'IN_PROGRESS' ? (
            <span className="amb-overview-hero-live">
              <span className="amb-overview-hero-live-dot" aria-hidden="true" />
              In progress
            </span>
          ) : null}
        </div>
        <h2 className="amb-overview-hero-title">{upNext.batchName}</h2>
        <p className="amb-overview-hero-meta">
          {metaParts.map((part, idx) => (
            <Fragment key={`${idx}-${part}`}>
              {idx > 0 ? (
                <span className="amb-overview-hero-meta-dot" aria-hidden="true">
                  ·
                </span>
              ) : null}
              <span className="amb-overview-hero-meta-seg">{part}</span>
            </Fragment>
          ))}
        </p>
        <div className="amb-overview-hero-actions">
          <Link
            href={`/batches/${encodeURIComponent(upNext.batchId)}?tab=roster`}
            className="amb-btn amb-btn--inverse amb-btn--md"
          >
            <span>Open class roster</span>
            <ArrowRightIcon size={16} />
          </Link>
        </div>
      </div>
      <ChemistryHeroArt />
    </section>
  )
}
