import { useEffect, useState } from 'react'
import { AppState, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { loadHome, type HomeData, type StudentSession } from './homeData'
import type { Navigate } from './navigation'
import { ActivityRow, ProgressRing, Button, colors as c, Flask, Icon, Label, Message, space } from './ui'

const shortcuts = [
  ['Study materials', 'book', c.blue, '/materials'],
  ['Assignments', 'list', c.amber, '/assignments'],
  ['Online tests', 'chart', c.sage, null],
  ['Attendance', 'check', c.surface, '/attendance'],
] as const

export function lessonTime(lesson: HomeData['lessons'][number]) {
  const date = new Date(lesson.startsAt)
  const timeZone = lesson.timeZone
  const format = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' })
  return date.toLocaleDateString('en-IN', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }) +
    ' · ' + format.format(date) + ' – ' + format.format(new Date(lesson.endsAt))
}

function Section({ title, onPress, action = 'View all' }: { title: string; onPress?: () => void; action?: string }) {
  return <View style={[s.row, { marginTop: 10 }]}>
    <Label accessibilityRole="header" size={18} weight={700}>{title}</Label>
    {onPress && <Pressable accessibilityRole="button" accessibilityLabel={action + ', ' + title}
      style={s.control} onPress={onPress}><Label color={c.deep}>{action}</Label></Pressable>}
  </View>
}

export function StudentHeader({ session, go }: { session?: StudentSession; go: Navigate }) {
  return (
    <View style={s.row}>
      <Image source={require('../assets/ambition-mark.png')} accessible={false} style={{ width: 40, height: 38 }} />
      <View style={{ flex: 1 }}>
        <Label size={24} weight={700}>ambition.</Label>
        <Label size={10} color={c.muted}>CHEMISTRY CLASSES</Label>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={s.control} onPress={() => go('/notifications')}>
        <View style={s.bell}><Icon name="bell" /></View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Profile" style={s.control} onPress={() => go('/profile')}>
        <View style={s.avatar}>{session?.name?.trim() ? <Label color={c.deep} weight={700}>{session.name.trim()[0].toUpperCase()}</Label> : <Icon name="user" color={c.deep} />}</View>
      </Pressable>
    </View>
  )
}

export function Home({ session, go }: { session?: StudentSession; go: Navigate }) {
  const [result, setResult] = useState<{ session: StudentSession; data: HomeData }>()
  const data = result?.session === session ? result?.data : undefined
  const [activeApp, setActiveApp] = useState(true)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') setResult(undefined)
      setActiveApp(state === 'active')
    })
    return () => subscription.remove()
  }, [])
  const [attempt, refresh] = useState(0)
  const [error, setError] = useState('')
  const retry = () => refresh(n => n + 1)
  useEffect(() => {
    if (!session || !activeApp) return
    let active = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)
    setError('')
    setResult(undefined)
    loadHome(session, controller.signal).then(value => { if (active) setResult({ session, data: value }) })
      .catch(reason => {
        if (active) setError(['401', '403', '404'].includes(reason.message)
          ? 'Access unavailable. Check your student account.' : 'Could not load your classes. Check your connection.')
      }).finally(() => clearTimeout(timeout))
    return () => { active = false; clearTimeout(timeout); controller.abort() }
  }, [session, attempt, activeApp])
  const lesson = data?.lessons[0]
  const progress = data?.progress
  const now = new Date()
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening'
  return <ScrollView contentContainerStyle={{ padding: space.inset, paddingBottom: 32 }}
    refreshControl={session ? <RefreshControl refreshing={!data && !error} onRefresh={retry} /> : undefined}>
    <StudentHeader session={session} go={go} />
    <Label size={12} color={c.muted} style={{ marginTop: 24 }}>
      {now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()}
    </Label>
    <Label accessibilityRole="header" size={28} weight={700} style={{ marginVertical: 8 }}>
      {greeting}{session?.name ? ', ' + session.name : ''}.
    </Label>
    <Label color={c.muted}>{lesson ? lesson.batchName + ' · ' : ''}Keep your momentum going.</Label>
    {error ? <Message text={error} retry={retry} /> : session && !data ? <Message text="Loading your classes…" /> : <>
      <LinearGradient colors={['#1E38A1', c.royal, '#4D61CB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.hero}>
        <Label size={12} color={c.surface}>NEXT CLASS{lesson ? ' · ' + lesson.classLevel.toUpperCase() : ''}</Label>
        <View style={s.row}>
          <View style={{ flex: 1, gap: 6 }}>
            <Label color={c.surface} size={22} weight={700}>{lesson?.batchName ?? (session ? 'No upcoming class' : 'Your class schedule')}</Label>
            <Label color={c.surface}>{lesson ? lessonTime(lesson) : session ? 'Pull down to refresh.' : 'Sign in to see your next class.'}</Label>
          </View>
          <Flask />
        </View>
        <Button inverse label={lesson ? 'Mark Attendance' : 'View attendance'} onPress={() => go('/attendance')} />
      </LinearGradient>
      <Section title="Your learning" action="View progress" onPress={() => go('/progress')} />
      <Label color={c.muted} size={12} style={{ marginBottom: 10 }}>Last 30 days</Label>
      <View style={s.row}>
        {(['attendance', 'homework'] as const).map(key => {
          const metric = progress?.[key]
          const count = metric && ('present' in metric ? metric.present : metric.completed)
          return <View key={key} style={[s.tile, { flex: 1, backgroundColor: key === 'attendance' ? c.violet : c.amber }]}>
            <View style={s.metricTitle}>
              <Label size={13}>{key === 'attendance' ? 'Attendance' : 'Homework'}</Label>
              <ProgressRing value={metric?.percentage ?? null} color={key === 'attendance' ? '#237452' : '#163C62'} />
            </View>
            <Label weight={700} size={28}>{metric?.percentage == null ? '—' : metric.percentage + '%'}</Label>
            <Label size={12} color={c.muted}>{metric?.eligible ? count + ' of ' + metric.eligible +
              (key === 'attendance' ? ' attended' : ' completed') : session ? 'No records yet' : 'Sign in to view'}</Label>
          </View>
        })}
      </View>
    </>}
    <Section title="Quick access" />
    <View style={s.grid}>
      {shortcuts.map(([title, icon, backgroundColor, route]) =>
        <Pressable key={title} accessibilityRole="button" disabled={!route} accessibilityState={{ disabled: !route }}
          onPress={() => route && go(route)} style={({ pressed }) => [s.tile, { backgroundColor, opacity: pressed ? 0.65 : 1 }]}>
          <Icon name={icon} /><Label weight={700}>{title}</Label>
          <Label size={12} color={route === '/assignments' ? '#805512' : route === '/attendance' ? '#237452' : c.deep}>
            {route === '/materials' ? 'Chapter notes' : route === '/assignments' ? 'View coursework' :
              route === '/attendance' ? 'Check in & history' : 'Unavailable'}
          </Label>
        </Pressable>)}
    </View>
    {!error && (data || !session) && <>
      <Section title="Coming up" onPress={() => go('/schedule')} />
      {(!data || data.lessons.length < 2) && <Message text={session ? 'No additional classes scheduled.' : 'Sign in to view upcoming classes.'} />}
      {data?.lessons.slice(1, 4).map(item => <ActivityRow key={item.id} title={item.batchName}
        subtitle={lessonTime(item)} icon="list" tint={c.blue} onPress={() => go('/schedule')} />)}
      <Section title="Announcements" onPress={() => go('/notifications')} />
      {!data?.notices.length && <Message text={session ? "No announcements in recent notifications." : "Sign in to view announcements."} />}
      {data?.notices.slice(0, 3).map(item => <ActivityRow key={item.id} title={item.title}
        subtitle={item.summary} icon="bell" tint={c.violet} onPress={() => go('/notifications')} />)}
    </>}
  </ScrollView>
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, flexWrap: 'wrap' },
  metricTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  bell: { borderWidth: 1, borderColor: c.line, borderRadius: 22, backgroundColor: c.surface, padding: 9 },
  avatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: c.blue, padding: 9, borderRadius: 20 },
  control: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  hero: { borderRadius: 20, gap: 14, padding: 16, marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '46%', flexGrow: 1, minWidth: 120, gap: 8, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: c.line },
})
