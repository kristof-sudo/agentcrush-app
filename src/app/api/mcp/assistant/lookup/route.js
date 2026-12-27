/** /api/mcp/assistant/lookup: see src/lib/mcp/assistant-server.js. */
import { assistantServer } from '@/lib/mcp/assistant-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const { GET, POST, OPTIONS } = assistantServer({ path: '/api/mcp/assistant/lookup', indexOnly: true })
