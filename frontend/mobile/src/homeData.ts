export type StudentSession = { role: 'STUDENT'; studentId: string; token: string; name?: string }
type Metric = { eligible: number; percentage: number | null }
export type Progress = { attendance: Metric & { present: number }; homework: Metric & { completed: number } }
export type Lesson = { id: string; batchName: string; classLevel: string; startsAt: string; endsAt: string; timeZone: string; cancelledAt: string | null }
type Notice = { id: string; title: string; summary: string; kind: string }
export type HomeData = { lessons: Lesson[]; notices: Notice[]; progress?: Progress }

const base = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'

export async function withTimeout<T>(signal: AbortSignal, run: (timed: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal.aborted) abort()
  signal.addEventListener('abort', abort)
  const timer = setTimeout(abort, 12000)
  try {
    return await run(controller.signal)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

function studentApi(session: StudentSession, signal: AbortSignal) {
  if (session.role !== 'STUDENT' || !session.token || !session.studentId) throw Error('Student session required')
  async function get<T>(path: string): Promise<T> {
    const response = await fetch(base + path, {
      signal, headers: { Authorization: 'Bearer ' + session.token }, credentials: 'omit',
    })
    if (!response.ok) throw Error(String(response.status))
    return response.json()
  }
  return get
}

export async function loadSchedule(session: StudentSession, signal: AbortSignal) {
  const get = studentApi(session, signal)
  const schedule = await get<{ items: Lesson[] }>('/me/sessions')
  const now = Date.now()
  return schedule.items.filter(item => !item.cancelledAt && Date.parse(item.startsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
}

export async function loadHome(session: StudentSession, signal: AbortSignal): Promise<HomeData> {
  const get = studentApi(session, signal)
  const [schedule, inbox, progress] = await Promise.all([
    loadSchedule(session, signal),
    get<{ items: Notice[] }>('/me/notices'),
    loadPeriod(session, signal, Date.now(), 30),
  ])
  return {
    lessons: schedule,
    notices: inbox.items.filter(item => item.kind === 'ANNOUNCEMENT_PUBLISHED'),
    progress,
  }
}

const day = 86400000

async function loadPeriod(session: StudentSession, signal: AbortSignal, until: number, days: number) {
  const get = studentApi(session, signal)
  const from = new Date(until - days * day).toISOString()
  const end = new Date(until).toISOString()
  const query = 'from=' + encodeURIComponent(from) + '&until=' + encodeURIComponent(end)
  const data = await get<Progress & { studentId: string; batchId: string | null; period: { from: string; until: string } }>(
    '/students/' + encodeURIComponent(session.studentId) + '/progress?' + query,
  )
  if (data?.studentId !== session.studentId || data.batchId !== null ||
      data.period?.from !== from || data.period.until !== end ||
      !validMetric(data.attendance, data.attendance?.present) ||
      !validMetric(data.homework, data.homework?.completed)) {
    throw Error('Invalid progress response')
  }
  return { attendance: data.attendance, homework: data.homework }
}

function validMetric(metric: Metric, count: number) {
  if (!metric || !Number.isSafeInteger(metric.eligible) || !Number.isSafeInteger(count) ||
      count < 0 || count > metric.eligible) return false
  const value = metric.percentage
  return metric.eligible === 0 ? value === null :
    typeof value === 'number' && value >= 0 && value <= 100
}

export type ProgressReport = {
  total: Progress
  history: { from: number; until: number; progress: Progress }[]
}

// Keep the server's weighted totals. Each history point covers a distinct ten-day interval.
export async function loadProgress(session: StudentSession, signal: AbortSignal): Promise<ProgressReport> {
  const end = Date.now()
  const total = await loadPeriod(session, signal, end, 30)
  const history = await Promise.all([20, 10, 0].map(async offset => {
    const until = end - offset * day
    const progress = await loadPeriod(session, signal, until, 10)
    return { from: until - 10 * day, until, progress }
  }))
  return { total, history }
}
