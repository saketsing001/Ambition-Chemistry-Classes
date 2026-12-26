import { ProgressScreen } from './ProgressScreen'
import { SessionQueries } from './SessionQueries'
import { Schedule } from './Schedule'
import { useEffect, useState, type ComponentType } from 'react'
import { BackHandler, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Home } from './Home'
import { Academics } from './Academics'
import { Attendance } from './Attendance'
import { Assignments } from './Assignments'
import { Materials } from './Materials'
import { Notifications } from './Notifications'
import type { StudentSession } from './homeData'
import { navigate, previous, tabs, titles, type Route, type Navigate } from './navigation'
import { Button, colors as c, Icon, Label, Message } from './ui'

export type ScreenProps = { session: StudentSession; go: Navigate; back: () => void }
export type Props = {
  session?: StudentSession
  screens?: Partial<Record<Exclude<Route, '/home'>, ComponentType<ScreenProps>>>
  exit: () => void
}

export function StudentShell(props: Props) {
  return <SessionQueries token={props.session?.token}><Navigator key={props.session?.studentId} {...props} /></SessionQueries>
}

function Navigator({ session, screens, exit }: Props) {
  const [stack, setStack] = useState<Route[]>(['/home'])
  const route = stack[stack.length - 1]
  const go: Navigate = next => setStack(history => navigate(history, next))
  const parent = titles[stack[stack.length - 2] ?? '/home']
  const { width, fontScale } = useWindowDimensions()
  const detail = !tabs.some(([path]) => path === route)
  const back = () => route === '/home' ? exit() : setStack(previous)
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route === '/home' && session) return false
      back()
      return true
    })
    return () => handler.remove()
  }, [route, session, exit])
  const Screen = route !== '/home' && (screens?.[route] ?? (
    route === '/schedule' ? Schedule :
    route === '/attendance' ? Attendance :
    route === '/notifications' ? Notifications :
    route === '/academics' ? Academics :
    route === '/materials' ? Materials :
    route === '/assignments' ? Assignments :
    undefined
  ))
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
    {!session && <Pressable accessibilityRole="button" onPress={exit}
      style={{ minHeight: 48, backgroundColor: c.blue, justifyContent: 'center', alignItems: 'center' }}>
      <Label color={c.deep}>Student preview · Exit</Label>
    </Pressable>}
    <View style={{ flex: 1 }}>
      {route === '/home' ? <Home session={session} go={go} /> : <>
        {detail && <Pressable accessibilityRole="button" accessibilityLabel={'Back to ' + parent} onPress={back}
          style={{ minHeight: 48, paddingHorizontal: 20, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Icon name="back" /><Label>{parent}</Label>
        </Pressable>}
        {Screen && session ? <Screen session={session} go={go} back={back} /> :
          route === '/progress' ? <ProgressScreen session={session} go={go} /> :
          <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
            <Label accessibilityRole="header" size={26} weight={700}>{titles[route]}</Label>
            <Message text={session ? 'This screen is not available yet.' : 'This screen is unavailable in the student preview.'} />
            <Button label="Return to Home" onPress={() => go('/home')} />
          </ScrollView>}
      </>}
    </View>
    {!detail && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, backgroundColor: c.surface }}
      contentContainerStyle={{ flexGrow: 1, borderTopWidth: 1, borderColor: c.line }}>
      {tabs.map(([path, title, icon]) => {
        const selected = route === path
        const color = selected ? c.deep : c.muted
        return <Pressable key={path} accessibilityRole="tab" accessibilityState={{ selected, disabled: path === '/fees' }}
          disabled={path === '/fees'} onPress={() => path !== '/fees' && go(path)}
          style={{ flex: 1, minWidth: Math.max(52, Math.min(72, width / 5) * fontScale), paddingVertical: 10, alignItems: 'center', gap: 4 }}>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: selected ? c.blue : c.surface }}>
            <Icon name={icon} color={color} />
          </View>
          <Label size={11} weight={selected ? 700 : 500} color={color}>{title}</Label>
        </Pressable>
      })}
    </ScrollView>}
  </SafeAreaView>
}
