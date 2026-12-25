export const dynamic = 'force-dynamic'

async function connected() {
  const base = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'
  try {
    const response = await fetch(base + '/health', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    return response.ok && (await response.json()).status === 'ok'
  } catch {
    return false
  }
}

export default async function StaffHome() {
  return (
    <main style={{ maxWidth: 560, margin: '18vh auto', padding: 28 }}>
      <strong style={{ color: '#3457D5' }}>STAFF · DEVELOPMENT</strong>
      <h1>Ambition Chemistry Classes</h1>
      <p role="status">{await connected() ? 'API connected' : 'API unavailable. Check the development address.'}</p>
      <a href="/" style={{ color: '#3457D5', display: 'inline-block', paddingBlock: 16 }}>Check again</a>
    </main>
  )
}
