'use client'

import type { OverviewWeeklyTrend } from '../../lib/types'
import { Card, PairedBarChart, type PairedBarDatum } from '../ui'

export interface LearningTrendsCardProps {
  weeklyTrends: OverviewWeeklyTrend[]
}

export function LearningTrendsCard({ weeklyTrends }: LearningTrendsCardProps) {
  const data: PairedBarDatum[] = weeklyTrends.map((week) => ({
    key: week.weekStart,
    label: week.label,
    primary: week.attendance.eligible > 0 ? week.attendance.percent : null,
    secondary: week.homework.eligible > 0 ? week.homework.percent : null,
    primaryDetail:
      week.attendance.eligible > 0
        ? `${week.attendance.present}/${week.attendance.eligible} present`
        : 'No closed classes',
    secondaryDetail:
      week.homework.eligible > 0
        ? `${week.homework.completed}/${week.homework.eligible} done`
        : 'No due homework',
  }))

  return (
    <Card padding="md">
      <PairedBarChart
        title="Learning trends"
        subtitle="Last 6 weeks"
        primaryLabel="Attendance"
        secondaryLabel="Homework"
        data={data}
        unit="%"
        maxValue={100}
        emptyMessage="No trend data is available for the last 6 weeks yet."
        allowTableToggle
      />
    </Card>
  )
}
