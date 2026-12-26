import { Injectable } from '@nestjs/common'
import { assertAllowedKeys, isPlainObject, parseUuid } from '../batches/schedule.utils'
import { fail } from '../identity/identity.service'

type Point = { latitude: number; longitude: number }
type Policy = Point & { openOffsetMinutes: number; closeOffsetMinutes: number }
type WindowSource = { startsAt: Date; closesAt: Date; locationPolicyVersion: string }

function validPoint(value: Record<string, unknown>): value is Record<string, unknown> & Point {
  const { latitude, longitude } = value
  return typeof latitude === 'number' && Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' && Math.abs(longitude) <= 180
}

export function parseEvidence(body: unknown) {
  if (!isPlainObject(body)) fail(400, 'INVALID_INPUT', 'Expected attendance evidence.')
  assertAllowedKeys(body, ['assetId', 'captureId', 'latitude', 'longitude', 'accuracyMeters'])
  const accuracy = body.accuracyMeters
  if (!validPoint(body) || typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) {
    fail(400, 'INVALID_INPUT', 'A valid location and accuracy are required.')
  }
  return {
    assetId: parseUuid(body.assetId, 'asset ID'),
    captureId: parseUuid(body.captureId, 'capture ID'),
    latitude: body.latitude, longitude: body.longitude, accuracyMeters: accuracy,
  }
}

export function distanceMeters(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h = Math.sin((a.latitude - b.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) *
    Math.sin((a.longitude - b.longitude) * rad / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)))
}

@Injectable()
export class AttendancePolicy {
  private readonly policies = new Map<string, Policy>()

  constructor() {
    const raw = process.env.ATTENDANCE_POLICIES_JSON
    if (!raw) return
    try {
      const entries: unknown = JSON.parse(raw)
      if (!isPlainObject(entries)) throw Error()
      for (const [version, value] of Object.entries(entries)) {
        if (!version.trim() || version === 'unconfigured' || !isPlainObject(value) || !validPoint(value)) throw Error()
        const { openOffsetMinutes, closeOffsetMinutes } = value
        if (typeof openOffsetMinutes !== 'number' || !Number.isSafeInteger(openOffsetMinutes) ||
          typeof closeOffsetMinutes !== 'number' || !Number.isSafeInteger(closeOffsetMinutes) ||
          closeOffsetMinutes <= openOffsetMinutes) throw Error()
        this.policies.set(version, { latitude: value.latitude, longitude: value.longitude, openOffsetMinutes, closeOffsetMinutes })
      }
    } catch {
      // Never include the raw configuration or JSON parser error in logs.
      throw Error('Invalid attendance policy configuration')
    }
  }

  resolve(session: WindowSource) {
    const policy = this.policies.get(session.locationPolicyVersion)
    if (!policy) fail(503, 'POLICY_UNAVAILABLE', 'Attendance is not configured for this session.')
    const start = session.startsAt.getTime()
    const opensAt = new Date(start + policy.openOffsetMinutes * 60000)
    const cutoff = new Date(Math.min(session.closesAt.getTime(), start + policy.closeOffsetMinutes * 60000))
    if (!(opensAt < cutoff) || cutoff < session.startsAt) {
      fail(503, 'POLICY_UNAVAILABLE', 'Invalid attendance window.')
    }
    return { policy, opensAt, cutoff }
  }

  verifyLocation(point: Point & { accuracyMeters: number }, policy: Point) {
    if (point.accuracyMeters > 30) fail(400, 'POOR_ACCURACY', 'Wait for a more accurate location.')
    if (distanceMeters(point, policy) > 100) fail(403, 'OUTSIDE_RADIUS', 'Check in at the institute.')
  }
}
