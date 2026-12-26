import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, colors as c, Label } from './ui'
import { request } from './records'
import { StudentShell } from './StudentShell'
import { Guardian } from './Guardian'
import type { StudentSession } from './homeData'

const base = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'
type Session = StudentSession | { role: 'GUARDIAN'; token: string }

async function logout(token: string) {
  await fetch(base + '/auth/logout', { method: 'POST', credentials: 'omit',
    headers: { Authorization: 'Bearer ' + token } }).catch(() => undefined)
}

// Use existing OTP endpoints. Keep credentials in memory only.
export function SessionEntry({ development }: { development: () => void }) {
  const [session, setSession] = useState<Session>()
  const [role, choose] = useState<Session['role']>('STUDENT')
  const [phone, setPhone] = useState('')
  const [challenge, setChallenge] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const { mutate, isPending: busy } = useMutation({ mutationFn: submit, retry: false, gcTime: 0 })
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function exit() {
    if (session) void logout(session.token)
    setSession(undefined)
    setPhone('')
    setCode('')
    setChallenge('')
    setError('')
  }
  async function submit() {
    if (active.current) return
    const job = new AbortController()
    active.current = job
    setError('')
    let token = ''
    try {
      const response = await fetch(base + (challenge ? '/auth/verify' : '/auth/challenges'), {
        signal: job.signal, method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(challenge ? { challengeId: challenge, code } : { phone: phone.trim(), role }),
      })
      if (!response.ok) throw Error()
      const result = await response.json()
      if (!challenge) {
        setChallenge(result.challengeId)
        return
      }
      if (!result.token || result.role !== role) throw Error()
      token = result.token
      if (role === 'GUARDIAN') setSession({ role, token })
      else {
        const profile = await request<{ id: string; name: string }>(token, job.signal, '/me/student')
        if (!profile.id) throw Error()
        setSession({ role, studentId: profile.id, name: profile.name, token })
      }
      setPhone('')
      setChallenge('')
    } catch {
      if (token) {
        void logout(token)
        setChallenge('')
        setError('Could not open your registered student profile. Check registration and try again.')
      } else setError('Sign-in failed. Check your details and connection, then try again.')
    } finally {
      setCode('')
      active.current = null
    }
  }
  if (session?.role === 'GUARDIAN') return <Guardian token={session.token} exit={exit} />
  if (session) return <StudentShell session={session} exit={exit} screens={{ '/profile': () =>
    <View style={{ padding: 20, gap: 16 }}><Label size={24}>{session.name}</Label><Button label="Sign out" onPress={exit} /></View> }} />
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
      <Label color={c.royal} size={18} weight={700}>Ambition Chemistry Classes</Label>
      <Label size={28} weight={700}>{role === 'STUDENT' ? 'Student' : 'Guardian'} sign in</Label>
      <Label>{challenge ? 'Verification code' : 'Mobile number with country code'}</Label>
      <TextInput key={challenge} accessibilityLabel={challenge ? 'Verification code' : 'Mobile number'}
        value={challenge ? code : phone} editable={!busy} maxLength={challenge ? 6 : 16}
        keyboardType={challenge ? 'number-pad' : 'phone-pad'} secureTextEntry={!!challenge}
        onChangeText={challenge ? setCode : setPhone} placeholder={challenge ? 'Six digits' : '+91'}
        style={{ minHeight: 52, padding: 14, borderColor: c.line, borderWidth: 1, borderRadius: 12, color: c.ink, backgroundColor: c.surface }} />
      {!!error && <Label accessibilityRole="alert" color={c.redInk}>{error}</Label>}
      {busy ? <Label>Connecting…</Label> : <>
        <Button label={challenge ? 'Verify code' : 'Send code'} onPress={() => mutate()} />
        <Button inverse label={challenge ? 'Start again' : role === 'STUDENT' ? 'Sign in as guardian' : 'Sign in as student'}
          onPress={() => { if (!challenge) choose(role === 'STUDENT' ? 'GUARDIAN' : 'STUDENT'); exit() }} />
        {__DEV__ && !challenge && <Button inverse label="Development tools" onPress={development} />}
      </>}
    </ScrollView>
  </SafeAreaView>
}
