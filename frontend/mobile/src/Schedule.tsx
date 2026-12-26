import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { loadSchedule, type Lesson, type StudentSession } from './homeData'
import { lessonTime } from './Home'
import { ActivityRow, Label, Message, colors } from './ui'
import type { Navigate } from './navigation'

export function Schedule({ session, go }: { session: StudentSession; go: Navigate }) {
  const [lessons, setLessons] = useState<Lesson[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 12000)
    setLessons(undefined)
    setFailed(false)
    loadSchedule(session, controller.signal)
      .then(items => { if (active) setLessons(items) })
      .catch(() => { if (active) setFailed(true) })
      .finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [session, attempt])
  return <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }}>
    <Label accessibilityRole="header" weight={700} size={24}>Coming up</Label>
    {failed ? <Message text="Could not load your classes." retry={() => retry(n => n + 1)} /> :
      !lessons ? <Message text="Loading your classes…" /> :
        !lessons.length ? <Message text="No upcoming classes." /> :
          lessons.map(item => <ActivityRow key={item.id} title={item.batchName} subtitle={lessonTime(item)}
            icon="list" tint={colors.blue} onPress={() => go('/attendance')} />)}
  </ScrollView>
}
