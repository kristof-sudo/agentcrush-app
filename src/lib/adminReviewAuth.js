import { timingSafeEqual } from 'node:crypto'

// Shared check for admin submission-review API routes.
// The key comes from ADMIN_REVIEW_KEY; callers send it as
// `x-admin-review-key: <key>` or `Authorization: Bearer <key>`.
export function isAdminReviewAuthorized(req) {
  const expected = String(process.env.ADMIN_REVIEW_KEY || '').trim()
  if (!expected) return false

  const header = req?.headers?.get?.('x-admin-review-key') || ''
  const auth = req?.headers?.get?.('authorization') || ''
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7) : ''
  const supplied = String(header || bearer).trim()
  if (!supplied) return false

  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
