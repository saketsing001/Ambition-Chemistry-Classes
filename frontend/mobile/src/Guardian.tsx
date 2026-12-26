import { useQuery } from '@tanstack/react-query'
import { SessionQueries } from './SessionQueries'
import { useEffect, useState } from 'react'
import { AppState, BackHandler, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Attendance, card, Metric } from './Attendance'
import { day, progress, request } from './records'
import { Button, colors as c, Label } from './ui'

type Child = { studentId: string; name: string | null; classLevel: string }
type Page = 'overview' | 'attendance' | 'progress'

export function Guardian({ token, exit }: { token: string; exit: () => void }) {
  return <SessionQueries token={token}><GuardianRoutes token={token} exit={exit} /></SessionQueries>
}

function GuardianRoutes({ token, exit }: { token: string; exit: () => void }) {
  const [selected, select] = useState<string>()
  const [page, open] = useState<Page>('overview')
  const [revision, reload] = useState(0)
  const [active, setActive] = useState(true)
  const linked = useQuery({
    queryKey: ['linked-students', revision], enabled: active,
    queryFn: ({ signal }) => request<{ items: Child[] }>(token, signal, '/me/linked-students'),
  })
  const links = !active ? undefined : linked.isError ? null : linked.data?.items
  const child = links?.length === 1 ? links[0] : links?.find(x => x.studentId === selected)
  useEffect(() => { if (linked.error?.message === 'SESSION') exit() }, [linked.error])
  function reset() {
    select(undefined)
    open('overview')
    reload(v => v + 1)
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setActive(state === 'active')
      reset()
    })
    return () => sub.remove()
  }, [])
  useEffect(() => {
    const handle = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page !== 'overview') open('overview')
      else if (child && links && links.length > 1) reset()
      else return false
      return true
    })
    return () => handle.remove()
  }, [page, child, links])

  return <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 16 }}>
      {page !== 'overview' ? <Button inverse label="‹ Overview" onPress={() => open('overview')} /> :
        <Button inverse label={child && links && links.length > 1 ? 'Switch student' : 'Refresh'} onPress={reset} />}
      <Button inverse label="Sign out" onPress={exit} />
    </View>
    {child && active ? <Linked key={child.studentId} child={child} token={token} page={page} open={open} reset={reset} /> :
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        {links === undefined ? <Label>Checking access…</Label> : links === null ?
          <Button label="Unable to load students · Retry" onPress={reset} /> : !links.length ? <>
            <Label size={26} weight={700}>No linked student found</Label>
            <Label>This verified mobile number is not linked to a student account.</Label>
            <View style={{ ...card, backgroundColor: c.blue }}>
              <Label weight={700}>How to get access</Label>
              <Label>Ask the coaching centre to check the guardian number on the student’s record.</Label>
            </View>
            <Button label="Use another mobile number" onPress={exit} />
          </> : <>
            <Label size={26} weight={700}>Choose a student</Label>
            {links.map((link,i) => <Button key={link.studentId} label={(link.name || 'Student ' + (i+1)) + ' · ' + link.classLevel}
              onPress={() => select(link.studentId)} />)}
          </>}
      </ScrollView>}
  </SafeAreaView>
}

function Linked({ child, token, page, open, reset }: {
  child: Child; token: string; page: Page; open: (page: Page) => void; reset: () => void
}) {
  const viewer = { role: 'GUARDIAN' as const, studentId: child.studentId, token }
  const month = day(Date.now()).slice(0,7)
  const report = useQuery({
    queryKey: ['progress', viewer.role, viewer.studentId, month], enabled: page !== 'attendance',
    queryFn: ({ signal }) => progress(viewer, month, signal),
  })
  const summary = report.isError ? null : report.data
  useEffect(() => {
    if (report.error && ['SESSION','STUDENT_NOT_FOUND','FORBIDDEN'].includes(report.error.message)) reset()
  }, [report.error])
  const title = <View style={{ ...card, margin: 16, backgroundColor: c.royal }}>
    <Label color={c.surface} size={19} weight={700}>{child.name || 'Linked student'} · {child.classLevel}</Label>
    <Label color={c.surface}>GUARDIAN VIEW · Read only</Label>
  </View>
  if (page === 'attendance') return <View style={{ flex: 1 }}>{title}<Attendance session={viewer} onDenied={reset} /></View>
  return <ScrollView contentContainerStyle={{ paddingVertical: 16 }}>
    <Label size={26} style={{ paddingHorizontal: 16 }} weight={700}>{page === 'overview' ? 'Guardian overview' : 'Academic progress'}</Label>
    {title}
    <View style={{ paddingHorizontal: 16, gap: 16 }}>
      <Label color={c.muted}>This month · {month}</Label>
      {summary ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Metric title="Attendance" tint={c.sage} value={summary.attendance.percentage == null ? '—' : summary.attendance.percentage + '%'} />
        <Metric title="Homework" tint={c.amber} value={summary.homework.percentage == null ? '—' : summary.homework.percentage + '%'} />
      </View> : summary === null ? <Button label="Unable to load progress · Retry" onPress={reset} /> : <Label>Loading progress…</Label>}
      {page === 'overview' ? <>
        <Label size={19} weight={700}>Student records</Label>
        <Button inverse label="Attendance history  ›" onPress={() => open('attendance')} />
        <Button inverse label="Academic progress  ›" onPress={() => open('progress')} />
        <Label color={c.muted}>You can view records here. Only students can check in or submit work.</Label>
      </> : summary && <View style={card}>
        <Label>{summary.attendance.present} of {summary.attendance.eligible} closed classes attended</Label>
        <Label>{summary.homework.completed} of {summary.homework.eligible} assignments completed</Label>
        <Label color={c.muted}>A dash means there are no eligible records for this month.</Label>
      </View>}
    </View>
  </ScrollView>
}
