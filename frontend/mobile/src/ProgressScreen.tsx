import { useEffect, useState } from 'react'
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Circle, Path } from 'react-native-svg'
import { StudentHeader } from './Home'
import { loadProgress, type Progress, type ProgressReport, type StudentSession } from './homeData'
import type { Navigate } from './navigation'
import { colors as c, Label, Message, space } from './ui'

const names = { attendance: 'Attendance', homework: 'Homework' }
const metrics = ['attendance', 'homework'] as const
const percent = (value: number | null) => value === null ? '—' : value + '%'
const day = (time: number) => new Date(time).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })

function Trend({ values }: { values: (number | null)[] }) {
  const x = (i: number) => 50 + i * 100
  const y = (value: number) => 94 - value * 0.88
  return <Svg width="100%" height={100} viewBox="0 0 300 100" preserveAspectRatio="none" accessible={false}>
    {[0, 25, 50, 75, 100].map(v => <Path key={v} d={'M0 ' + y(v) + 'h300'} stroke="#CED8EE" />)}
    {values.map((v, i) => {
      const prev = values[i - 1]
      if (v == null || prev == null) return null
      return <Path key={i} d={`M${x(i-1)} ${y(prev)} L${x(i)} ${y(v)}`} stroke={c.royal} strokeWidth={2.5} />
    })}
    {values.map((v, i) => v === null ? null :
      <Circle key={i} cx={x(i)} cy={y(v)} r={4} fill={c.royal} />)}
  </Svg>
}

// Presentation only. Linked guardian screens can supply their own authorized report.
export function ProgressSummary({ report }: { report: ProgressReport }) {
  const [selected, select] = useState<keyof Progress>(report.total.attendance.eligible ? 'attendance' : 'homework')
  const { history, total } = report
  if (!total.attendance.eligible && !total.homework.eligible) {
    return <Message text="No closed classes or homework due in the last 30 days." />
  }
  const values = history.map(item => item.progress[selected].percentage)
  return <>
    <LinearGradient colors={[c.blue, '#F3F5FF']} style={styles.hero}>
      <Label color={c.muted}>{names[selected]} · Last 30 days</Label>
      <Label size={34} weight={700}>{percent(total[selected].percentage)}</Label>
      {values.every(v => v === null) ? <Label>No records for this period.</Label> : <>
        <Trend values={values} />
        <View style={styles.axis}>
          {history.map((item, i) => <View key={item.from} style={{ flex: 1, alignItems: 'center' }}>
            <Label size={12} color={c.muted}>{day(item.from)}</Label>
            <Label color={c.deep}>{percent(values[i])}</Label>
          </View>)}
        </View>
        <Label size={12} color={c.muted}>Each point covers 10 days from the date shown.</Label>
      </>}
    </LinearGradient>
    <View style={styles.cards}>
      {metrics.map(key => <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: selected === key }}
        accessibilityHint="Show this trend" onPress={() => select(key)}
        style={[styles.metric, { backgroundColor: key === 'attendance' ? c.sage : c.blue,
          borderColor: selected === key ? c.deep : 'transparent' }]}>
        <Label color={key === 'attendance' ? '#17583D' : c.deep}>{names[key]}</Label>
        <Label size={24} weight={700}>{percent(total[key].percentage)}</Label>
      </Pressable>)}
    </View>
    <Label accessibilityRole="header" size={20} weight={700}>Learning breakdown</Label>
    <View style={styles.panel}>
      {metrics.map(key => {
        const metric = total[key]
        const count = 'present' in metric ? metric.present : metric.completed
        return <View key={key} style={{ gap: 8 }}>
          <Label weight={700}>{names[key]} · {percent(metric.percentage)}</Label>
          <View style={styles.track}><View style={{ height: 7, borderRadius: 4, width: `${metric.percentage ?? 0}%`,
            backgroundColor: key === 'attendance' ? '#237452' : c.royal }} /></View>
          <Label color={c.muted} size={13}>{metric.eligible ? count + ' of ' + metric.eligible +
            (key === 'attendance' ? ' classes attended' : ' assignments completed') : 'No records'}</Label>
        </View>
      })}
    </View>
    <Label accessibilityRole="header" size={20} weight={700}>Recent progress</Label>
    <View style={styles.panel}>
      {history.slice().reverse().map(({ from, progress }) =>
        <View key={from} style={{ gap: 5 }}>
          <Label weight={700}>10 days from {day(from)}</Label>
          <Label color={c.muted} size={13}>Attendance {percent(progress.attendance.percentage)} · Homework {percent(progress.homework.percentage)}</Label>
        </View>)}
    </View>
  </>
}

type Result = { session: StudentSession; report?: ProgressReport; error?: string }

export function ProgressScreen({ session, go }: { session?: StudentSession; go: Navigate }) {
  const [result, setResult] = useState<Result>()
  const [attempt, setAttempt] = useState(0)
  const retry = () => setAttempt(n => n + 1)
  useEffect(() => {
    if (!session) return
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    function stop() {
      clearTimeout(timer)
      request?.abort()
      request = undefined
    }
    function refresh(active: boolean, user: StudentSession) {
      stop()
      setResult(undefined)
      if (!active) return
      const controller = new AbortController()
      request = controller
      timer = setTimeout(() => controller.abort(), 12000)
      loadProgress(user, controller.signal).then(report => {
        if (request === controller) setResult({ session: user, report })
      }).catch(error => {
        if (request !== controller) return
        controller.abort()
        setResult({ session: user, error: ['401','403','404'].includes(error.message)
          ? 'Progress unavailable. Check your student account.' : 'Could not load progress. Check your connection.' })
      }).finally(() => { if (request === controller) clearTimeout(timer) })
    }
    refresh(AppState.currentState !== 'background', session)
    const listener = AppState.addEventListener('change', state => refresh(state === 'active', session))
    return () => { listener.remove(); stop() }
  }, [session, attempt])
  const current = result?.session === session ? result : undefined
  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={session ? <RefreshControl refreshing={!current} onRefresh={retry} /> : undefined}>
    <StudentHeader session={session} go={go} />
    <Label accessibilityRole="header" size={28} weight={700}>Academic Progress</Label>
    {!session ? <Message text="Sign in to see your attendance and homework progress." /> :
      current?.error ? <Message text={current.error} retry={retry} /> :
        current?.report ? <ProgressSummary report={current.report} /> : <Message text="Loading progress…" />}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: space.inset, gap: 18, paddingBottom: 32 },
  hero: { padding: 16, borderWidth: 1, borderColor: '#CDDAFF', borderRadius: 20, gap: 10 },
  axis: { flexDirection: 'row', backgroundColor: '#FFFFFF88', borderRadius: 12, paddingVertical: 6 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  metric: { flexGrow: 1, flexBasis: 120, padding: 12, gap: 6, borderRadius: 14, borderWidth: 2 },
  panel: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, padding: 16, borderRadius: 16, gap: 20 },
  track: { height: 7, backgroundColor: '#E6EAF1', borderRadius: 4 },
})
