import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'

// ── Mission Control basic auth ────────────────────────────────────────────────
// Migrated from deprecated src/middleware.js — logic unchanged.

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function missionControlGuard(request) {
  const authHeader = request.headers.get('authorization')
  const username = process.env.MISSION_CONTROL_USERNAME
  const password = process.env.MISSION_CONTROL_PASSWORD

  if (authHeader) {
    const base64 = authHeader.split(' ')[1]
    const decoded = Buffer.from(base64 || '', 'base64').toString()
    const idx = decoded.indexOf(':')
    const user = idx === -1 ? decoded : decoded.slice(0, idx)
    const pass = idx === -1 ? '' : decoded.slice(idx + 1)
    if (safeEqual(user, username) && safeEqual(pass, password)) return null // authenticated
  }

  return new NextResponse('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Mission Control"' },
  })
}

// Internal/operator API surfaces that must never be reachable without the
// Mission Control credential. The /mission-control PAGE already sits behind
// missionControlGuard; its client-side fetches carry the basic-auth header
// automatically for same-origin requests, so guarding these API paths does not
// break the authenticated UI — it only closes anonymous access.
const GUARDED_API_PREFIXES = [
  '/api/mission-control',
  '/api/claim-requests',
  '/api/admin',
  '/api/build-approvals',
]

function isGuardedApi(pathname) {
  return GUARDED_API_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/'),
  )
}

// The x402 payment gate lives in src/lib/x402Gate.js and wraps each paid route.

// ── Proxy ────────────────────────────────────────────────────────────

export async function proxy(request) {
  const { pathname } = request.nextUrl

  if (pathname.startsWith('/mission-control') || isGuardedApi(pathname)) {
    const denied = missionControlGuard(request)
    if (denied) return denied
    return NextResponse.next()
  }

  // Next.js answers anything but a read of a plain file with 500. A file can only be read, so say that.
  const allow = { Allow: 'GET, HEAD, OPTIONS' }
  if (request.method === 'OPTIONS') return new NextResponse(null, { status: 204, headers: allow })
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new NextResponse('This is a file. Read it with GET.\n', { status: 405, headers: allow })
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/mission-control/:path*',
    '/api/mission-control/:path*',
    '/api/claim-requests/:path*',
    '/api/admin/:path*',
    '/api/build-approvals/:path*',
    // Files in public/ that agents read
    '/llms.txt',
    '/llms-full.txt',
    '/robots.txt',
    '/.well-known/agent.json',
    '/.well-known/agent-card.json',
    '/.well-known/ai-agents.json',
    '/.well-known/mcp.json',
  ],
}
