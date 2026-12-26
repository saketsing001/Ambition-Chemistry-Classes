export type Period = { from: Date; until: Date; asOf: Date; batchId?: string }
export type CountsSource<Actor, Counts> = {
  forStudent(actor: Actor, studentId: string, period: Period): Promise<Counts>
}

function percentage(count: number, eligible: number) {
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(eligible) || count < 0 || count > eligible) {
    throw new Error('Inconsistent progress counts')
  }
  return eligible === 0 ? null : Math.round(count / eligible * 10000) / 100
}

export async function studentProgress<Actor>(
  actor: Actor, studentId: string, period: Period,
  attendance: CountsSource<Actor, { eligible: number; present: number }>,
  coursework: CountsSource<Actor, { eligible: number; completed: number }>,
) {
  // Resolve the current viewer's scope before requesting any additional data.
  const { eligible, present } = await attendance.forStudent(actor, studentId, period)
  const work = await coursework.forStudent(actor, studentId, period)
  return {
    studentId,
    batchId: period.batchId ?? null,
    period: { from: period.from, until: period.until, asOf: period.asOf },
    attendance: { eligible, present, absent: eligible - present, percentage: percentage(present, eligible) },
    homework: {
      eligible: work.eligible, completed: work.completed, percentage: percentage(work.completed, work.eligible),
    },
  }
}
