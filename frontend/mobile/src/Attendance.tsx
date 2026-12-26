import { useQuery, useQueryClient } from '@tanstack/react-query'
import { refreshAttendance } from './queryClient'
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { CheckIn } from './CheckIn'
import { day, monthStart, progress, records, type Mark, type Summary, type Viewer } from './records'
import { Button, colors as c, Label } from './ui'

export const card = { backgroundColor: c.surface, borderRadius: 18, padding: 16, gap: 12 }
export function Metric({ title, value, tint }: { title: string; value: number | string; tint: string }) {
  return <View style={{ ...card, flexGrow: 1, backgroundColor: tint, padding: 12 }}>
    <Label size={13}>{title}</Label><Label size={21} weight={700}>{value}</Label>
  </View>
}

function Calendar({ month, items, move }: { month: string; items: Mark[]; move: (n: number) => void }) {
  const [year, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, m - 1, 1))
  const offset = (first.getUTCDay() + 6) % 7
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const today = day(Date.now())
  return <View style={{ ...card, paddingHorizontal: 6 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Button inverse label="‹" onPress={() => move(-1)} />
      <Label weight={700}>{first.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Label>
      <Button inverse label="›" onPress={() => move(1)} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {['M','T','W','T','F','S','S'].map((d,i) =>
        <Label key={i} style={{ width: '14.285%', textAlign: 'center' }}>{d}</Label>)}
      {Array.from({ length: offset + length }, (_, i) => {
        const n = i - offset + 1
        const key = month + '-' + String(n).padStart(2,'0')
        const marks = items.filter(item => day(item.startsAt) === key).map(item => item.status)
        const absent = marks.includes('ABSENT')
        const present = marks.includes('PRESENT')
        return <View key={i} style={{ width: '14.285%', alignItems: 'center', paddingVertical: 4 }}>
          {n > 0 && <View accessible accessibilityLabel={key + ' ' + marks.join(', ')} style={{
            borderRadius: 10, width: '94%', maxWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center',
            borderWidth: 2, borderColor: today === key ? c.royal : 'transparent',
            backgroundColor: absent ? c.red : present ? c.sage : c.canvas,
          }}><Label size={13}>{n}</Label><Label size={10}>{[present && 'P', absent && 'A', marks.includes('UNMARKED') && '–'].filter(Boolean).join('/')}</Label></View>}
        </View>
      })}
    </View>
    <Label size={12} color={c.muted}>P  Present     A  Absent     –  Unmarked     Outline  Today</Label>
  </View>
}

export function Attendance({ session, onDenied }: { session: Viewer; onDenied?: () => void }) {
  const [month, setMonth] = useState(() => day(Date.now()).slice(0,7))
  const [lesson, setLesson] = useState<Mark>()
  const [success, setSuccess] = useState(false)
  const client = useQueryClient()
  const scope = [session.role, session.studentId, month]
  const history = useQuery({ queryKey: ['attendance', ...scope], queryFn: ({ signal }) => records(session, month, signal) })
  const report = useQuery({ queryKey: ['progress', ...scope], queryFn: ({ signal }) => progress(session, month, signal) })
  const error = history.error ?? report.error
  useEffect(() => {
    if (error && ['SESSION','STUDENT_NOT_FOUND','FORBIDDEN','404'].includes(error.message)) onDenied?.()
  }, [error])
  const data = error ? null : history.data && report.data ? { items: history.data, summary: report.data } : undefined
  function reload() {
    void refreshAttendance(client)
  }
  const student = session.role === 'STUDENT'
  if (lesson && student) return <CheckIn viewer={session} lesson={lesson} cancel={() => setLesson(undefined)}
    done={() => { setLesson(undefined); setSuccess(true); reload() }} />
  const stats = data?.summary.attendance
  const today = day(Date.now())
  const eligible = data?.items.filter(row => !row.closedAt && row.status === 'UNMARKED' && day(row.startsAt) === today) ?? []
  function move(n: number) {
    setSuccess(false)
    setMonth(day(monthStart(month,n).getTime()).slice(0,7))
  }
  return <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}>
    <Label size={26} weight={700}>{student ? 'Attendance' : 'Attendance history'}</Label>
    {success && <Label accessibilityRole="alert" color={c.greenInk}>Attendance confirmed · Present</Label>}
    {!data || !stats ? data === null ? <Button label="Could not load attendance · Retry" onPress={() => reload()} /> :
      <Label>Loading attendance…</Label> : <>
      <View style={{ ...card, backgroundColor: student ? c.surface : c.royal }}>
        <Label color={student ? c.muted : c.surface}>MONTHLY ATTENDANCE · {month}</Label>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Label size={32} weight={700} color={student ? c.ink : c.surface}>{stats.percentage == null ? '—' : stats.percentage + '%'}</Label>
            <Label color={student ? c.muted : c.surface}>{stats.present} of {stats.eligible} closed classes attended</Label>
          </View>
          <Svg width={80} height={80}>
            <Circle cx={40} cy={40} r={34} stroke={c.line} strokeWidth={8} fill="none" />
            <Circle cx={40} cy={40} r={34} stroke={student ? c.greenInk : c.amber} strokeWidth={8} fill="none"
              strokeDasharray={[2 * Math.PI * 34 * (stats.percentage ?? 0) / 100, 215]} transform="rotate(-90 40 40)" />
          </Svg>
        </View>
        {student && eligible.map(row => <Button key={row.sessionId} label={'Mark attendance · ' + row.batchName + ' · ' +
          new Date(row.startsAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}
          onPress={() => { setSuccess(false); setLesson(row) }} />)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Metric title="Present" value={stats.present} tint={c.sage} />
        <Metric title="Absent" value={stats.absent} tint={c.red} />
        <Metric title="Eligible" value={stats.eligible} tint={c.blue} />
      </View>
      <Calendar month={month} items={data.items} move={move} />
      <Label weight={700} size={19}>Sessions</Label>
      {!data.items.length && <Label>No sessions this month.</Label>}
      {data.items.map(row => <View style={card} key={row.sessionId}>
        <Label weight={700}>{row.batchName}</Label>
        <Label color={c.muted}>{new Date(row.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</Label>
        <Label color={row.status === 'ABSENT' ? c.redInk : row.status === 'PRESENT' ? c.greenInk : c.deep}>{row.status}</Label>
      </View>)}
      <Button inverse label="Refresh" onPress={() => reload()} />
    </>}
  </ScrollView>
}
