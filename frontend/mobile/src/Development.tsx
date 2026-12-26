import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

const base = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'

export default function Development({ preview, back }: { preview: () => void; back: () => void }) {
  const [status, setStatus] = useState('Checking connection…')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    let active = true
    setStatus('Checking connection…')
    fetch(base + '/health', { signal: controller.signal })
      .then(async response => {
        if (!response.ok || (await response.json()).status !== 'ok') throw Error()
        if (active) setStatus('API connected')
      })
      .catch(() => { if (active) setStatus('API unavailable. Check the development address.') })
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])

  return (
    <View style={styles.screen}>
      <Text style={styles.label}>DEVELOPMENT</Text>
      <Text accessibilityRole="header" style={styles.title}>Ambition Chemistry Classes</Text>
      <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => setAttempt(n => n + 1)}>
        <Text style={styles.action}>Check again</Text>
      </Pressable>
      {__DEV__ && <Pressable accessibilityRole="button" style={styles.button} onPress={preview}><Text style={styles.action}>Preview student Home</Text></Pressable>}
      <Pressable accessibilityRole="button" style={styles.button} onPress={back}><Text style={styles.action}>Back to sign in</Text></Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: 28, gap: 16, backgroundColor: '#FAF9F6' },
  title: { color: '#19243D', fontSize: 30, fontWeight: '700' },
  label: { color: '#3457D5', fontWeight: '700', letterSpacing: 1 },
  status: { color: '#475467', fontSize: 16 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: '#3457D5', borderRadius: 16 },
  action: { color: '#FFFFFF', fontWeight: '600', fontSize: 16 },
})
