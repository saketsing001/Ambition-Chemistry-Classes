const raw = process.env.DATABASE_URL
function allowed() {
  if (!raw || process.env.NODE_ENV === 'production') return false
  try {
    const url = new URL(raw)
    return url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' &&
      url.pathname === '/ambition_dev' && url.username === 'ambition' &&
      Boolean(url.port && url.password) && url.password !== 'YOUR_LOCAL_PASSWORD' &&
      !url.search && !url.hash
  } catch {
    return false
  }
}
if (!allowed()) throw new Error('Expected local ambition_dev configuration. See docs/DATABASE.md.')
