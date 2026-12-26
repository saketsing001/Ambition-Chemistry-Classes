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
  const now = new Date()
  const from = new Date(now.getTime() - 30 * 86400000)
  const query = 'from=' + encodeURIComponent(from.toISOString()) + '&until=' + encodeURIComponent(now.toISOString())
  const [schedule, inbox, progress] = await Promise.all([
    loadSchedule(session, signal),
    get<{ items: Notice[] }>('/me/notices'),
    get<Progress>('/students/' + encodeURIComponent(session.studentId) + '/progress?' + query),
  ])
  return {
    lessons: schedule,
    notices: inbox.items.filter(item => item.kind === 'ANNOUNCEMENT_PUBLISHED'),
    progress,
  }
}
