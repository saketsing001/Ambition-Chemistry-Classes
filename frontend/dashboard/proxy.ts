import { NextResponse, type NextRequest } from 'next/server'

// A signed-out visit to / should reach login before the client-side shell hydrates.
// Cookie presence alone never grants access. The API still verifies every session.
export function proxy(request: NextRequest) {
  if (request.cookies.get('__Host-ambition')?.value) return NextResponse.next()

  const response = NextResponse.redirect(new URL('/login', request.url))
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = { matcher: '/' }
