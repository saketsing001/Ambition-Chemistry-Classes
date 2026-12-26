import Link from 'next/link'

export const dynamic = 'force-dynamic'

async function connected() {
  const base = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'
  try {
    const response = await fetch(base + '/health', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    return response.ok && (await response.json()).status === 'ok'
  } catch {
    return false
  }
}

export default async function StaffHealth() {
  const ok = await connected()
  return (
    <main style={{ maxWidth: 560, margin: '18vh auto', padding: 28 }}>
      <strong style={{ color: '#3457D5', fontSize: 12, letterSpacing: '0.06em' }}>STAFF · DEVELOPMENT HEALTH</strong>
      <h1 style={{ margin: '8px 0 12px', fontSize: 28 }}>Ambition Chemistry Classes</h1>
      <p role="status" style={{ color: ok ? '#185B42' : '#963737', fontWeight: 600 }}>
        {ok ? 'API connected' : 'API unavailable. Check the backend server address.'}
      </p>
      <div style={{ display: 'flex', gap: 16, marginTop: 16 }}>
        <a href="/health" style={{ color: '#3457D5', fontWeight: 600 }}>Check again</a>
        <Link href="/login" style={{ color: '#475467' }}>Go to sign in</Link>
      </div>
    </main>
  )
}
