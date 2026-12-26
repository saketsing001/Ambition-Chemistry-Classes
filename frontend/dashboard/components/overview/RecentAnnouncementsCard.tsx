import Link from 'next/link'
import { formatDate, todayInTimeZone } from '../../lib/format'
import type { SentAnnouncementItem } from '../../lib/types'
import {
  AnnouncementsIcon,
  ArrowRightIcon,
  Card,
  CardHeader,
  EmptyState,
  IconTile,
  LockIcon,
} from '../ui'

export interface RecentAnnouncementsCardProps {
  isAdmin: boolean
  announcementsAvailable: boolean
  announcements: SentAnnouncementItem[]
  timeZone: string
  overviewDate: string
}

function formatCount(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function formatAnnouncementDate(iso: string, timeZone: string, overviewDate: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const localDate = todayInTimeZone(timeZone, date)
  if (localDate === overviewDate) return 'Today'
  return formatDate(date, timeZone, { month: 'short', includeYear: false })
}

export function RecentAnnouncementsCard({
  isAdmin,
  announcementsAvailable,
  announcements,
  timeZone,
  overviewDate,
}: RecentAnnouncementsCardProps) {
  const canViewAnnouncements = isAdmin && announcementsAvailable
  const visibleItems = announcements.slice(0, 5)

  return (
    <Card padding="md">
      <CardHeader
        title="Announcements"
        action={
          canViewAnnouncements ? (
            <Link href="/announcements" className="amb-card-action">
              <span>View all</span>
              <ArrowRightIcon size={14} />
            </Link>
          ) : undefined
        }
      />

      {!canViewAnnouncements ? (
        <div className="amb-overview-ann-managed">
          <IconTile tone="neutral" size="sm">
            <LockIcon size={16} />
          </IconTile>
          <div>
            <div className="amb-overview-ann-managed-title">
              Batch announcements are managed by admins.
            </div>
            <p className="amb-overview-ann-managed-desc">
              Published updates and audience history are restricted to institute administrators.
            </p>
          </div>
        </div>
      ) : visibleItems.length === 0 ? (
        <EmptyState
          compact
          icon={<AnnouncementsIcon size={20} />}
          title="No announcements yet"
          description="Sent batch and student updates will appear here."
          action={
            <Link href="/announcements?compose=1" className="amb-btn amb-btn--secondary amb-btn--sm">
              New announcement
            </Link>
          }
        />
      ) : (
        <div className="amb-overview-ann-list">
          {visibleItems.map((item) => {
            const dateLabel = formatAnnouncementDate(item.createdAt, timeZone, overviewDate)
            const targetSummary = `${formatCount(item.batchTargetCount, 'batch', 'batches')} · ${formatCount(item.studentTargetCount, 'student', 'students')}`

            return (
              <Link
                key={item.id}
                href="/announcements"
                className="amb-overview-ann-row"
              >
                <IconTile tone="blue" size="sm">
                  <AnnouncementsIcon size={16} />
                </IconTile>
                <div className="amb-overview-ann-copy">
                  <div className="amb-overview-ann-title">{item.title}</div>
                  <div className="amb-overview-ann-meta">
                    {dateLabel} · {targetSummary}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </Card>
  )
}
