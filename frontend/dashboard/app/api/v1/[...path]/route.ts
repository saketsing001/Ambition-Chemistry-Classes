import { NextRequest, NextResponse } from 'next/server'

// Bounded same-origin BFF proxy route for the staff dashboard.
// - Preserves __Host-ambition HttpOnly; Secure; SameSite=Strict; Path=/ cookies verbatim
// - Enforces strict path traversal protection, route allowlisting, and CSRF Origin/Sec-Fetch-Site checks
// - Streams raw binary bytes for private asset upload/download without buffering or corrupting magic bytes
// - Never logs cookies, OTPs, tokens, or request/response bodies

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID_SEG = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ALLOWED_ROUTES: ReadonlyArray<{ pattern: RegExp; methods: ReadonlySet<string> }> = [
  { pattern: /^health$/, methods: new Set(['GET', 'HEAD']) },
  { pattern: /^auth\/challenges$/, methods: new Set(['POST']) },
  { pattern: /^auth\/verify$/, methods: new Set(['POST']) },
  { pattern: /^auth\/logout$/, methods: new Set(['POST']) },
  { pattern: /^me\/session$/, methods: new Set(['GET']) },
  { pattern: /^me\/notices$/, methods: new Set(['GET']) },
  { pattern: new RegExp(`^me/notices/${UUID_SEG}/read$`), methods: new Set(['PUT']) },
  { pattern: new RegExp(`^batches/${UUID_SEG}/materials$`), methods: new Set(['GET']) },
  { pattern: new RegExp(`^batches/${UUID_SEG}/assignments$`), methods: new Set(['GET']) },
  { pattern: new RegExp(`^assignments/${UUID_SEG}$`), methods: new Set(['GET']) },
  { pattern: /^staff\/overview$/, methods: new Set(['GET']) },
  { pattern: /^staff\/teachers$/, methods: new Set(['GET']) },
  { pattern: /^staff\/batches$/, methods: new Set(['GET', 'POST']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}$`), methods: new Set(['GET', 'PATCH']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/sessions$`), methods: new Set(['GET', 'POST']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/sessions/bulk$`), methods: new Set(['POST']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/sessions/cancel$`), methods: new Set(['POST']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/roster$`), methods: new Set(['GET']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/attendance$`), methods: new Set(['GET']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/materials$`), methods: new Set(['POST']) },
  { pattern: new RegExp(`^staff/batches/${UUID_SEG}/assignments$`), methods: new Set(['POST']) },
  { pattern: new RegExp(`^staff/sessions/${UUID_SEG}$`), methods: new Set(['PATCH']) },
  { pattern: new RegExp(`^staff/sessions/${UUID_SEG}/cancel$`), methods: new Set(['POST']) },
  { pattern: /^staff\/students$/, methods: new Set(['GET']) },
  { pattern: new RegExp(`^staff/students/${UUID_SEG}$`), methods: new Set(['GET']) },
  { pattern: /^staff\/announcements$/, methods: new Set(['GET', 'POST']) },
  { pattern: new RegExp(`^staff/assignments/${UUID_SEG}/submissions$`), methods: new Set(['GET']) },
  {
    pattern: new RegExp(`^staff/assignments/${UUID_SEG}/submissions/${UUID_SEG}/completion$`),
    methods: new Set(['PUT']),
  },
  { pattern: new RegExp(`^students/${UUID_SEG}/attendance$`), methods: new Set(['GET']) },
  { pattern: new RegExp(`^students/${UUID_SEG}/progress$`), methods: new Set(['GET']) },
  { pattern: /^assets$/, methods: new Set(['POST']) },
  { pattern: new RegExp(`^assets/${UUID_SEG}/content$`), methods: new Set(['GET']) },
]

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json(
    { error: { code, message } },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}

function getUpstreamBaseUrl(): URL | null {
  const raw = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/v1'
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    return parsed
  } catch {
    return null
  }
}

function validateSegments(segments: string[] | undefined): string | null {
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > 8) return null
  const safeSegments: string[] = []
  for (const raw of segments) {
    if (!raw || raw.length > 128) return null
    let decoded = raw
    try {
      decoded = decodeURIComponent(raw)
    } catch {
      return null
    }
    if (
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      decoded.includes('?') ||
      decoded.includes('#') ||
      /[\x00-\x1f\x7f]/.test(decoded)
    ) {
      return null
    }
    if (!/^[A-Za-z0-9._-]+$/.test(decoded)) return null
    safeSegments.push(decoded)
  }
  return safeSegments.join('/')
}

function matchAllowedRoute(path: string, method: string): 'ok' | 'not_found' | 'method_not_allowed' {
  for (const entry of ALLOWED_ROUTES) {
    if (entry.pattern.test(path)) {
      return entry.methods.has(method) ? 'ok' : 'method_not_allowed'
    }
  }
  return 'not_found'
}

function isSameHostOrigin(originHeader: string, hostHeader: string): boolean {
  try {
    const parsedOrigin = new URL(originHeader)
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') return false
    return parsedOrigin.host.toLowerCase() === hostHeader.trim().toLowerCase()
  } catch {
    return false
  }
}

function buildUpstreamHeaders(req: NextRequest, isAssetUpload: boolean): Headers {
  const headers = new Headers()
  // Forward only safe, explicitly needed headers.
  // Never forward Authorization on the staff BFF (AuthGuard enforces cookie-only staff sessions).
  const cookie = req.headers.get('cookie')
  if (cookie) headers.set('cookie', cookie)

  const accept = req.headers.get('accept')
  if (accept) headers.set('accept', accept)

  const contentType = req.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)

  const idempotencyKey = req.headers.get('idempotency-key')
  if (idempotencyKey) headers.set('idempotency-key', idempotencyKey)

  const secFetchSite = req.headers.get('sec-fetch-site')
  if (secFetchSite) headers.set('sec-fetch-site', secFetchSite)

  const origin = req.headers.get('origin')
  if (origin) headers.set('origin', origin)

  // Preserve Content-Length for raw binary asset uploads so server declared-length checks work.
  if (isAssetUpload) {
    const contentLength = req.headers.get('content-length')
    if (contentLength && /^\d+$/.test(contentLength.trim())) {
      headers.set('content-length', contentLength.trim())
    }
  }

  return headers
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const method = req.method.toUpperCase()

  // Defense-in-depth CSRF protection matching AuthGuard
  const secFetchSite = req.headers.get('sec-fetch-site')
  if (secFetchSite === 'cross-site') {
    return jsonError(403, 'FORBIDDEN', 'Access denied.')
  }

  if (STATE_CHANGING_METHODS.has(method)) {
    const origin = req.headers.get('origin')
    const host = req.headers.get('host')
    if (origin && host && !isSameHostOrigin(origin, host)) {
      return jsonError(403, 'FORBIDDEN', 'Access denied.')
    }
  }

  const { path: rawSegments } = await context.params
  const safePath = validateSegments(rawSegments)
  if (!safePath) {
    return jsonError(400, 'INVALID_PATH', 'Invalid API path.')
  }

  const routeMatch = matchAllowedRoute(safePath, method)
  if (routeMatch === 'not_found') {
    return jsonError(404, 'NOT_FOUND', 'Endpoint not found.')
  }
  if (routeMatch === 'method_not_allowed') {
    return jsonError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.')
  }

  const baseUrl = getUpstreamBaseUrl()
  if (!baseUrl) {
    return jsonError(503, 'API_UNAVAILABLE', 'API configuration is unavailable.')
  }

  const normalizedBasePath = baseUrl.pathname.replace(/\/+$/, '')
  const targetUrl = new URL(baseUrl.toString())
  targetUrl.pathname = `${normalizedBasePath}/${safePath}`
  targetUrl.search = req.nextUrl.search

  const isAssetUpload = method === 'POST' && safePath === 'assets'
  const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH'
  const headers = buildUpstreamHeaders(req, isAssetUpload)

  const init: RequestInit & { duplex?: 'half' } = {
    method,
    headers,
    redirect: 'manual',
    cache: 'no-store',
    signal: req.signal,
  }

  if (hasBody && req.body) {
    if (isAssetUpload) {
      // Stream raw binary bytes untouched so magic-byte sniffing & large files work reliably.
      init.body = req.body
      init.duplex = 'half'
    } else {
      init.body = await req.arrayBuffer()
    }
  }

  let upstream: Response
  try {
    upstream = await fetch(targetUrl, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return jsonError(499, 'REQUEST_CANCELLED', 'Request was cancelled.')
    }
    return jsonError(503, 'API_UNAVAILABLE', 'Service is temporarily unavailable.')
  }

  // Never follow unexpected upstream redirects automatically.
  if (upstream.status >= 300 && upstream.status < 400) {
    return jsonError(502, 'BAD_GATEWAY', 'Unexpected upstream response.')
  }

  const responseHeaders = new Headers()
  const passthroughHeaders = [
    'content-type',
    'content-length',
    'content-disposition',
    'content-security-policy',
    'retry-after',
  ]
  for (const name of passthroughHeaders) {
    const val = upstream.headers.get(name)
    if (val) responseHeaders.set(name, val)
  }

  // Always enforce no-store and nosniff on proxied staff responses.
  const upstreamCache = upstream.headers.get('cache-control')
  responseHeaders.set(
    'Cache-Control',
    upstreamCache && upstreamCache.includes('private') ? 'private, no-store' : 'no-store',
  )
  responseHeaders.set('X-Content-Type-Options', 'nosniff')

  // Forward every Set-Cookie header verbatim (keeps __Host-ambition, HttpOnly, Secure, SameSite=Strict, Path=/).
  const setCookies =
    typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : []
  for (const cookieHeader of setCookies) {
    responseHeaders.append('Set-Cookie', cookieHeader)
  }

  if (upstream.status === 204 || method === 'HEAD') {
    return new NextResponse(null, {
      status: upstream.status,
      headers: responseHeaders,
    })
  }

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}

export const GET = handleProxy
export const POST = handleProxy
export const PUT = handleProxy
export const PATCH = handleProxy
export const HEAD = handleProxy
