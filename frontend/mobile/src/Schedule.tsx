import { useQuery } from '@tanstack/react-query'
import { ScrollView } from 'react-native'
import { loadSchedule, withTimeout, type StudentSession } from './homeData'
import { lessonTime } from './Home'
import { ActivityRow, Label, Message, colors } from './ui'
import type { Navigate } from './navigation'

export function Schedule({ session, go }: { session: StudentSession; go: Navigate }) {
  const { data: lessons, isError: failed, refetch } = useQuery({
    queryKey: ['schedule', session.studentId],
    queryFn: ({ signal }) => withTimeout(signal, timed => loadSchedule(session, timed)),
  })
  return <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }}>
    <Label accessibilityRole="header" weight={700} size={24}>Coming up</Label>
    {failed ? <Message text="Could not load your classes." retry={() => void refetch()} /> :
      !lessons ? <Message text="Loading your classes…" /> :
        !lessons.length ? <Message text="No upcoming classes." /> :
          lessons.map(item => <ActivityRow key={item.id} title={item.batchName} subtitle={lessonTime(item)}
            icon="list" tint={colors.blue} onPress={() => go('/attendance')} />)}
  </ScrollView>
}
