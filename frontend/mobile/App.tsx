import { SessionQueries } from './src/SessionQueries'
import { useState } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium'
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold'
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold'
import Development from './src/Development'
import { SessionEntry } from './src/SessionEntry'
import { Guardian } from './src/Guardian'
import { StudentShell, type Props as StudentProps } from './src/StudentShell'

export default function App() {
  return <AppRoot />
}

export function AppRoot({ student, guardian }: {
  student?: StudentProps & { session: NonNullable<StudentProps['session']> }
  guardian?: { token: string; exit: () => void }
} = {}) {
  const [tools, setTools] = useState(false)
  const [preview, setPreview] = useState(false)
  const [loaded, error] = useFonts({
    Manrope500: Manrope_500Medium, Manrope600: Manrope_600SemiBold, Manrope700: Manrope_700Bold,
  })
  if (!loaded && !error) return null
  return <SafeAreaProvider>
    {guardian ? <Guardian {...guardian} /> :
      student?.session.role === 'STUDENT' ? <StudentShell {...student} /> :
      __DEV__ && preview ? <StudentShell exit={() => setPreview(false)} /> :
      __DEV__ && tools ? <Development back={() => setTools(false)} preview={() => { setPreview(true); setTools(false) }} /> :
      <SessionQueries><SessionEntry development={() => setTools(true)} /></SessionQueries>}
  </SafeAreaProvider>
}
