import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, ScrollView, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { File } from 'expo-file-system'
import * as Location from 'expo-location'
import { request, submit, type Evidence, type Mark, type Viewer } from './records'
import { Button, colors as c, Label } from './ui'

const errors: Record<string, string> = {
  DENIED: 'Allow camera and location access in Settings, then try again.',
  POOR_ACCURACY: 'Move to a spot with better GPS reception and retry.',
  OUTSIDE_RADIUS: 'Please check in from the institute.',
  OUTSIDE_WINDOW: 'Check-in is not open for this class.',
  SESSION_CLOSED: 'This class has closed. Refresh attendance history.',
  SESSION_CANCELLED: 'This session was cancelled.',
  SESSION: 'Please sign in again.',
  ATTENDANCE_CONFLICT: 'Attendance already exists. Refresh your history.',
  INVALID_CAPTURE: 'Take a fresh selfie and try again.',
  CAMERA: 'Camera unavailable. Reopen the camera to try again.',
  NOT_ENROLLED: 'Active enrollment is required.',
}

export function CheckIn({ viewer, lesson, done, cancel }: {
  viewer: Viewer; lesson: Mark; done: () => void; cancel: () => void
}) {
  const camera = useRef<CameraView>(null)
  const [, askCamera] = useCameraPermissions()
  const active = useRef<AbortController | null>(null)
  const pending = useRef<Evidence | null>(null)
  const [show, setShow] = useState(false)
  const [ready, setReady] = useState(false)
  const { mutate, isPending: busy } = useMutation({ mutationFn: run })
  const [error, setError] = useState('')
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') {
        active.current?.abort()
        active.current = null
        setShow(false)
        setReady(false)
      }
    })
    return () => { listener.remove(); active.current?.abort(); pending.current = null }
  }, [])

  async function run() {
    if (active.current || viewer.role !== 'STUDENT') return
    const job = new AbortController()
    active.current = job
    const { signal } = job
    setError('')
    try {
      if (!pending.current) {
        if (!show) {
          if (!(await askCamera()).granted) throw Error('DENIED')
          if (signal.aborted) return
          if (!(await Location.requestForegroundPermissionsAsync()).granted) throw Error('DENIED')
          if (!signal.aborted) setShow(true)
          return
        }
        const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
        if (signal.aborted) return
        const { latitude, longitude, accuracy } = fix.coords
        if (fix.mocked || accuracy == null || accuracy <= 0 || accuracy > 30) throw Error('POOR_ACCURACY')
        const photo = await camera.current?.takePictureAsync({ quality: 0.45, exif: false })
        if (!photo) throw Error('CAMERA')
        const file = new File(photo.uri)
        try {
          if (signal.aborted) return
          const asset = await request<{ id: string; captureId: string }>(viewer.token, signal,
            '/assets?purpose=ATTENDANCE', await file.arrayBuffer(), 'image/jpeg')
          if (signal.aborted) return
          pending.current = { assetId: asset.id, captureId: asset.captureId, latitude, longitude, accuracyMeters: accuracy }
        } finally {
          if (file.exists) file.delete()
        }
      }
      await submit(viewer, signal, lesson.sessionId, pending.current)
      if (!signal.aborted) done()
    } catch (e) {
      if (signal.aborted) return
      const code = e instanceof Error ? e.message : ''
      if (errors[code]) pending.current = null
      setError(code || 'NETWORK')
      setShow(false)
      setReady(false)
    } finally {
      if (!signal.aborted) active.current = null
    }
  }

  return <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
    <Label size={26} weight={700}>Mark attendance</Label>
    <View style={{ backgroundColor: c.royal, padding: 20, borderRadius: 18, gap: 6 }}>
      <Label color={c.surface} size={19}>{lesson.batchName}</Label>
      <Label color={c.surface}>{new Date(lesson.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</Label>
    </View>
    <Label size={19} weight={700}>Verification steps</Label>
    <Label>1. Allow location access to verify you are at the institute.</Label>
    <Label>2. Centre your face in the camera. Confirm to send your selfie and location for attendance.</Label>
    {show && <CameraView ref={camera} facing="front" onCameraReady={() => setReady(true)}
      onMountError={() => { setShow(false); setError('CAMERA') }}
      style={{ height: 300, borderRadius: 18, overflow: 'hidden' }} />}
    {!!error && <Label accessibilityRole="alert" color={c.redInk}>{errors[error] ||
      'Attendance not confirmed. Check your connection and retry.'}</Label>}
    {error === 'DENIED' && <Button label="Open settings" onPress={() => void Linking.openSettings()} />}
    {busy || (show && !ready) ? <Label accessibilityLiveRegion="polite">Verifying…</Label> :
      <Button label={pending.current ? 'Retry confirmation' : show ? 'Take selfie & confirm' : 'Open camera'} onPress={() => mutate()} />}
    <Button inverse label="Back to attendance" onPress={cancel} />
  </ScrollView>
}
