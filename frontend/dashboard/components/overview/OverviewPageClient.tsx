'use client'

import './overview.css'
import Link from 'next/link'
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate, formatDateOnly, formatPercent, getLocalGreeting, todayInTimeZone } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type { StaffOverviewResponse } from '../../lib/types'
import {
  AccessDeniedState,
  AttendanceIcon,
  BatchesIcon,
  Card,
  ErrorState,
  KpiCard,
  PlusIcon,
  ProgressIcon,
  StudentsIcon,
} from '../ui'
import { LearningTrendsCard } from './LearningTrendsCard'
import { RecentAnnouncementsCard } from './RecentAnnouncementsCard'
import { StudentOverviewTableCard } from './StudentOverviewTableCard'
import { TodaysClassesCard } from './TodaysClassesCard'
import { UpNextHero } from './UpNextHero'

const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

function getFirstName(fullName: string | null | undefined): string | null {
  if (!fullName) return null
  const trimmed = fullName.trim()
  if (!trimmed) return null
  return trimmed.split(/\s+/)[0] || null
}

function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading overview metrics" className="amb-overview">
      <div className="amb-kpi-grid">
        <div className="amb-skeleton amb-overview-kpi-skel" />
        <div className="amb-skeleton amb-overview-kpi-skel" />
        <div className="amb-skeleton amb-overview-kpi-skel" />
        <div className="amb-skeleton amb-overview-kpi-skel" />
      </div>
      <div className="amb-overview-grid">
        <div className="amb-overview-col">
          <div className="amb-skeleton amb-overview-hero-skel" />
          <div className="amb-skeleton amb-overview-chart-skel" />
        </div>
        <div className="amb-overview-col">
          <div className="amb-skeleton amb-overview-rail-skel" />
          <div className="amb-skeleton amb-overview-rail-skel" />
        </div>
      </div>
    </div>
  )
}

export function OverviewPageClient() {
  const { sessionScope, isAdmin, setDisplayName } = useSession()

  const overviewQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.overview.detail(sessionScope)
      : (['staff', 'anonymous', 'overview', { date: null }] as const),
    enabled: Boolean(sessionScope),
    queryFn: ({ signal }) =>
      apiRequest<StaffOverviewResponse>('/staff/overview', {
        signal,
      }),
    staleTime: 30_000,
  })

  const overview = overviewQuery.data ?? null

  useEffect(() => {
    if (overview) {
      setDisplayName(overview.staffName)
    }
  }, [overview, setDisplayName])

  const timeZone = overview?.timeZone || DEFAULT_TIME_ZONE
  const now = new Date()
  const greetingBase = getLocalGreeting(timeZone, now)
  const firstName = getFirstName(overview?.staffName)
  const greetingTitle = firstName ? `${greetingBase}, ${firstName}.` : `${greetingBase}.`
  const formattedDate = overview
    ? formatDateOnly(overview.date, {
        weekday: 'long',
        month: 'long',
        includeYear: true,
      })
    : formatDate(now, timeZone, {
        weekday: 'long',
        month: 'long',
        includeYear: true,
      })
  const overviewDate = overview?.date ?? todayInTimeZone(timeZone, now)

  const attendanceHasData = Boolean(
    overview && overview.attendance.eligible > 0 && overview.attendance.percent !== null,
  )
  const attendanceValue = attendanceHasData
    ? formatPercent(overview?.attendance.percent, 0)
    : null
  const attendanceMeta =
    overview && overview.attendance.eligible > 0
      ? `${overview.attendance.present}/${overview.attendance.eligible} sessions`
      : 'No closed classes'

  const homeworkHasData = Boolean(
    overview && overview.homework.eligible > 0 && overview.homework.percent !== null,
  )
  const homeworkValue = homeworkHasData
    ? formatPercent(overview?.homework.percent, 0)
    : null
  const homeworkMeta =
    overview && overview.homework.eligible > 0
      ? `${overview.homework.completed}/${overview.homework.eligible} items`
      : 'No due homework'

  return (
    <div className="amb-overview">
      <header className="amb-overview-header">
        <div>
          <h1 className="amb-overview-greeting">{greetingTitle}</h1>
          <p className="amb-overview-date">{formattedDate}</p>
        </div>

        {isAdmin ? (
          <Link
            href="/announcements?compose=1"
            className="amb-btn amb-btn--primary amb-btn--md"
          >
            <PlusIcon size={16} />
            <span>New announcement</span>
          </Link>
        ) : null}
      </header>

      {overviewQuery.isLoading ? (
        <>
          <OverviewSkeleton />
          <div className="amb-overview-grid">
            <div className="amb-overview-col">
              <StudentOverviewTableCard timeZone={timeZone} />
            </div>
          </div>
        </>
      ) : overviewQuery.isError ? (
        <>
          <Card padding="none">
            {isApiError(overviewQuery.error) && overviewQuery.error.isForbidden ? (
              <AccessDeniedState
                title="Overview access denied"
                description="Your current role does not have permission to view this dashboard overview."
              />
            ) : (
              <ErrorState
                title="Unable to load overview"
                description={
                  isApiError(overviewQuery.error)
                    ? overviewQuery.error.message
                    : 'Please check your connection and try again.'
                }
                onRetry={() => void overviewQuery.refetch()}
                retrying={overviewQuery.isFetching}
              />
            )}
          </Card>

          <StudentOverviewTableCard timeZone={timeZone} />
        </>
      ) : overview ? (
        <>
          <section
            className="amb-kpi-grid amb-overview-kpi-row"
            aria-label="Key metrics"
          >
            <KpiCard
              label="Enrolled students"
              value={overview.counts.activeStudentCount}
              meta="Active enrollments"
              tone="blue"
              icon={<StudentsIcon size={20} />}
            />
            <KpiCard
              label="Active batches"
              value={overview.counts.activeBatchCount}
              meta="Currently running"
              tone="violet"
              icon={<BatchesIcon size={20} />}
            />
            <KpiCard
              label="Attendance"
              value={attendanceValue}
              unavailableLabel="—"
              meta={attendanceMeta}
              tone="sage"
              icon={<AttendanceIcon size={20} />}
            />
            <KpiCard
              label="Homework done"
              value={homeworkValue}
              unavailableLabel="—"
              meta={homeworkMeta}
              tone="amber"
              icon={<ProgressIcon size={20} />}
            />
          </section>

          <div className="amb-overview-grid">
            <div className="amb-overview-col">
              <UpNextHero upNext={overview.upNext} overviewDate={overviewDate} />
              <LearningTrendsCard weeklyTrends={overview.weeklyTrends} />
              <StudentOverviewTableCard timeZone={timeZone} />
            </div>

            <div className="amb-overview-col">
              <TodaysClassesCard
                classes={overview.todaysClasses}
                overviewDate={overviewDate}
              />
              <RecentAnnouncementsCard
                isAdmin={isAdmin}
                announcementsAvailable={overview.announcementsAvailable}
                announcements={overview.recentAnnouncements}
                timeZone={timeZone}
                overviewDate={overviewDate}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
