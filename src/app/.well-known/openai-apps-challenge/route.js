// Proves to OpenAI that agentcrush.xyz is ours (ChatGPT plugin submission).
// The code is public by design. Keep it: OpenAI can check it again later.
export const dynamic = 'force-static'

const TOKEN = 'IjF6czK7H8Vddh_uM-Hvq3s1preMaBr4OUZ5PHjesWM'

export function GET() {
  return new Response(TOKEN, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
