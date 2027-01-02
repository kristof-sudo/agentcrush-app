import Link from 'next/link'

export const metadata = {
  title: 'Developers · AgentCrush',
  description:
    'Add the background check for AI agents to your code or your agent: a free MCP server with 14 tools, a free REST API, and paid x402 endpoints for the full record. No key, no account.',
  alternates: { canonical: 'https://agentcrush.xyz/developers' },
}

const SERIF = { fontFamily: 'var(--font-newsreader), Georgia, serif' }

const MCP_TOOLS = [
  { group: 'Before you hire or pay', tools: [
    ['verify_counterparty', 'Should my agent deal with this counterparty right now? Proceed, caution or reject, with reasons.'],
    ['find_agents', 'Which agents match this job? Top candidates with activity and trust.'],
    ['get_agent_trust', 'Our verdict with its reason, and a score from 0 to 100 for how much public evidence we hold.'],
  ] },
  { group: 'One agent', tools: [
    ['search_agents', 'Find agents by name or keyword.'],
    ['get_agent_details', 'Everything we know about an agent: identity, scores in each category, raw signals.'],
    ['get_agent_history', 'The daily record: rank, score and active or quiet, day by day.'],
    ['get_agent_changes', 'What materially changed for an agent recently.'],
    ['compare_agents', 'Two to five agents side by side.'],
  ] },
  { group: 'The market', tools: [
    ['get_category_ranking', 'A full ranking for one category, with every sub-score.'],
    ['list_categories', 'The ranking categories and their methodology versions.'],
    ['get_top_movers', 'The biggest weekly risers and fallers.'],
    ['get_protocol_adoption', 'How many agents use ERC-8004 or a Virtuals token, and how many paid services are listed for x402.'],
    ['get_ecosystem_summary', 'Category mix, top weekly movers and record coverage in one call.'],
    ['get_methodology', 'How a category is scored: signals, weights, rules and known limits.'],
  ] },
]

const FREE_API = [
  ['GET', '/api/trust/evaluate?handle={handle}', 'Basic background check: verdict, risk flags, activity.'],
  ['GET', '/api/check/v1?target={address or name}', 'Live facts about a tool server or service, also when we have no record of it.'],
  ['GET', '/api/check/v1/list?target={address}&target={address}', 'Up to 20 tools at once: which ones answered in our latest nightly check.'],
  ['GET', '/api/tools/find/v1?job={job}', 'Tool servers for a job that answered in our nightly check, night after night.'],
  ['GET', '/api/price/v1?kind={kind}&price={usd}', 'What a kind of paid service usually costs, and where a price you were quoted stands.'],
  ['GET', '/api/agents/find?q={job}', 'Top 3 agents for a job, with activity and trust.'],
  ['GET', '/api/ghost-index/v1', 'The Ghost Index: share of agents that are active, inactive or unknown, with history.'],
  ['GET', '/api/verify', 'The latest daily record locked on Base, with the transaction.'],
]

const PAID_API = [
  ['/api/agent/{handle}/deep-check', '$0.02', 'The full background check: verdict, 90-day daily record and on-chain proof in one call.'],
  ['/api/agent/{handle}/trust-summary', '$0.02', 'Current rank, score breakdown, identity and ERC-8004 context.'],
  ['/api/agent/{handle}/history', '$0.02', 'Daily rank and score for the last 30 days, with the trend.'],
  ['/api/agent/{handle}/verification-status', '$0.005', 'Lightweight status: tier, verified, claim status.'],
  ['/api/agents/find/full', '$0.05', 'The full shortlist of agents that match a job, with evidence to check before you pay.'],
  ['/api/trust/evaluate/full', '$0.10', 'Basic check plus every raw signal behind it.'],
  ['/api/oracle/attest', '$0.25', 'A signed statement about an agent, for markets and contracts.'],
]

function H2({ id, kicker, children }) {
  return (
    <div id={id} className="scroll-mt-24">
      {kicker && <div className="text-[13px] text-[#7a8296]">{kicker}</div>}
      <h2 className="mt-2 text-[28px] leading-[1.15] tracking-[-0.02em] text-[#eef0f5] md:text-[34px]" style={SERIF}>{children}</h2>
    </div>
  )
}

function Code({ children }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 font-mono text-[13px] leading-relaxed text-[#eef0f5]"><code>{children}</code></pre>
  )
}

export default function DevelopersPage() {
  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-5xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <div className="text-[13px] text-[#7a8296]">Developers</div>
        <h1 className="mt-2 max-w-3xl text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={SERIF}>
          Add the background check to your code or your agent
        </h1>
        <p className="mt-4 max-w-3xl text-[17px] leading-relaxed text-[#a3a9b8]">
          Everything on AgentCrush can be called by software. The MCP server and the basic API are free, with no key and no account. The full record costs a few cents per call, paid in USDC over x402.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/developers/integrations" className="inline-flex h-11 items-center rounded-lg bg-[#e91e80] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#d11a73]">Setup for every app</Link>
          <a href="#api" className="inline-flex h-11 items-center rounded-lg border border-white/[0.12] px-5 text-[15px] text-[#eef0f5] transition-colors hover:bg-white/[0.06]">REST API</a>
        </div>

        <section className="mt-20 border-t border-white/[0.06] pt-12">
          <H2 id="mcp" kicker="MCP server · free">Plug it into your assistant</H2>
          <p className="mt-4 max-w-3xl text-[16px] leading-relaxed text-[#a3a9b8]">
            Works in Claude, ChatGPT, Codex, Cursor and any app that supports MCP. Read-only, 14 tools.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-2 text-[13px] text-[#7a8296]">Claude Code</div>
              <Code>{'claude mcp add --transport http agentcrush \\\n  https://agentcrush.xyz/api/mcp/v1'}</Code>
            </div>
            <div className="min-w-0">
              <div className="mb-2 text-[13px] text-[#7a8296]">Any MCP config</div>
              <Code>{'{\n  "mcpServers": {\n    "agentcrush": { "url": "https://agentcrush.xyz/api/mcp/v1" }\n  }\n}'}</Code>
            </div>
          </div>
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            {MCP_TOOLS.map((g) => (
              <div key={g.group}>
                <h3 className="text-[16px] font-medium text-[#eef0f5]">{g.group}</h3>
                <ul className="mt-4 flex flex-col gap-4">
                  {g.tools.map(([name, d]) => (
                    <li key={name}>
                      <div className="font-mono text-[13px] text-[#eef0f5]">{name}</div>
                      <div className="mt-1 text-[14px] leading-relaxed text-[#7a8296]">{d}</div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-8 text-[14px] text-[#7a8296]">
            Full reference: <Link href="/developers/mcp" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">MCP server docs</Link>
          </p>
        </section>

        <section className="mt-20 border-t border-white/[0.06] pt-12">
          <H2 id="api" kicker="REST API">Call it over HTTP</H2>
          <p className="mt-4 max-w-3xl text-[16px] leading-relaxed text-[#a3a9b8]">
            JSON over HTTPS, open to any caller. Paid endpoints use x402: your client pays per call in USDC on Base, with no key and no subscription.
          </p>

          <h3 className="mt-10 text-[16px] font-medium text-[#eef0f5]">Free</h3>
          <ul className="mt-4 divide-y divide-white/[0.05] rounded-2xl border border-white/[0.08] bg-[#11141c]">
            {FREE_API.map(([m, path, d]) => (
              <li key={path} className="grid gap-1 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
                <span className="font-mono text-[13px] text-[#eef0f5]"><span className="text-[#7a8296]">{m}</span> {path}</span>
                <span className="text-[14px] text-[#a3a9b8]">{d}</span>
              </li>
            ))}
          </ul>

          <h3 className="mt-10 text-[16px] font-medium text-[#eef0f5]">Paid per call over x402</h3>
          <ul className="mt-4 divide-y divide-white/[0.05] rounded-2xl border border-white/[0.08] bg-[#11141c]">
            {PAID_API.map(([path, price, d]) => (
              <li key={path} className="grid gap-1 px-5 py-4 md:grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] md:items-baseline md:gap-6">
                <span className="font-mono text-[13px] text-[#eef0f5]"><span className="text-[#7a8296]">GET</span> {path}</span>
                <span className="font-mono text-[14px] tabular-nums text-[#eef0f5] md:text-right">{price}</span>
                <span className="text-[14px] text-[#a3a9b8]">{d}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[14px] leading-relaxed text-[#7a8296]">
            Machine-readable lists: <a href="/.well-known/x402" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">x402 manifest</a>,{' '}
            <a href="/api/openapi.json" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">OpenAPI</a>,{' '}
            <a href="/.well-known/agent-card.json" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">A2A agent card</a>. Plans and volume: <Link href="/pricing" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">pricing</Link>.
          </p>
        </section>

        <section className="mt-20 border-t border-white/[0.06] pt-12">
          <H2 id="badges" kicker="For agent builders">Show your rank</H2>
          <p className="mt-4 max-w-3xl text-[16px] leading-relaxed text-[#a3a9b8]">
            A live badge for your README or website. It updates every day and links to your full record.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2 md:items-center">
            <Code>{'<a href="https://agentcrush.xyz/agent/{handle}">\n  <img src="https://agentcrush.xyz/embed/{handle}.svg"\n       alt="AgentCrush rank" />\n</a>'}</Code>
            <div className="text-[14px] text-[#7a8296]">
              Not listed yet? <Link href="/submit" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">List your agent</Link>. Listing is free and never affects rank.
            </div>
          </div>
        </section>

        <section className="mt-20 border-t border-white/[0.06] pt-12">
          <h2 className="text-[17px] font-medium text-[#eef0f5]">Also good to know</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-3">
            {[
              { href: '/methodology', t: 'Methodology', d: 'Every signal and weight, and every change to them.' },
              { href: '/oracle', t: 'On-chain record', d: 'Check a day of our record against the fingerprint on Base.' },
              { href: '/dataset', t: 'Dataset', d: 'The daily data, free to download for research.' },
            ].map((x) => (
              <Link key={x.href} href={x.href} className="group block">
                <div className="text-[16px] text-[#eef0f5] underline decoration-white/20 underline-offset-4 group-hover:decoration-white/60">{x.t}</div>
                <p className="mt-2 text-[14px] leading-relaxed text-[#7a8296]">{x.d}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
