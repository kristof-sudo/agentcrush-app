/**
 * /rankings/x402-merchants — the x402 merchant directory, ranked by real demand.
 *
 * Built entirely from the bazaar_resources mirror (Coinbase CDP Bazaar) and its
 * self-published 30-day quality metrics. Evidence tier: marketplace-reported —
 * labeled prominently; chain-verified demand lands with B19 phase 1.
 *
 * The honest differentiator vs every other x402 list: ranked by PAID CALLS,
 * not listing count — the spam problem (one lister = 90% of listings, ~0% of
 * payers) is exactly why a demand-ranked view matters.
 */

import RankingShell from '@/components/rankings/RankingShell'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-client'
import { currentOffersSince } from '@/lib/bazaar-current'

export const dynamic = 'force-dynamic'
export const revalidate = 3600

export const metadata = {
  title: 'x402 Merchant Directory · AgentCrush',
  description:
    'Machine-payable x402 endpoints ranked by real 30-day demand (paid calls, unique payers) — not by listing count. Marketplace-reported metrics from the Coinbase Bazaar, labeled and caveated.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/x402-merchants' },
  openGraph: {
    title: 'x402 Merchant Directory — ranked by real demand',
    description: 'Which machine-payable endpoints do agents actually pay? 30-day paid calls and unique payers per merchant.',
    url: 'https://agentcrush.xyz/rankings/x402-merchants',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/rankings-x402-merchants.png', width: 1200, height: 630, alt: 'x402 Merchant Directory — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'x402 Merchant Directory',
    description: 'Which machine-payable endpoints do agents actually pay? 30-day paid calls and unique payers per merchant.',
    images: ['https://agentcrush.xyz/og/rankings-x402-merchants.png'],
  },
}

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

function hostOf(u) {
  try { return new URL(u).hostname } catch { return u }
}

function priceOf(accepts) {
  const amounts = (accepts || [])
    .map((a) => Number(a?.amount))
    .filter((n) => Number.isFinite(n) && n > 0)
  if (!amounts.length) return null
  const min = Math.min(...amounts)
  // Bazaar amounts are in USDC base units (6 decimals)
  const usd = min / 1e6
  return usd >= 0.01 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(4)}`
}

const CHAIN_NAMES = {
  'eip155:8453': 'Base', base: 'Base', 'eip155:84532': 'Base testnet', 'base-sepolia': 'Base testnet',
  'eip155:1': 'Ethereum', 'eip155:137': 'Polygon', 'eip155:80002': 'Polygon testnet', 'eip155:42161': 'Arbitrum',
  'eip155:196': 'X Layer', 'eip155:143': 'Monad', 'eip155:480': 'World Chain', 'eip155:43114': 'Avalanche',
  'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp': 'Solana', solana: 'Solana', 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1': 'Solana devnet',
  'stellar:pubnet': 'Stellar', 'stellar:testnet': 'Stellar testnet', 'lightning:mainnet': 'Lightning', 'keeta:main': 'Keeta',
}
function networksOf(accepts) {
  const nets = [...new Set((accepts || []).map((a) => a?.network).filter(Boolean))]
  const named = nets.map((n) => CHAIN_NAMES[n] || (n.startsWith('algorand:') ? 'Algorand' : n.startsWith('eip155:') ? `EVM ${n.slice(7)}` : n))
  return [...new Set(named)].slice(0, 3)
}

export default async function X402MerchantsPage() {
  let rows = []
  try {
    const supabase = db()
    const { data } = await supabase
      .from('bazaar_resources')
      .select('resource_url, description, accepts, quality')
      .is('removed_at', null)
      .gte('last_seen_at', await currentOffersSince(supabase))
      .gt('quality->l30DaysTotalCalls', 0)
      .order('quality->l30DaysTotalCalls', { ascending: false })
      .limit(400)
    rows = data || []
  } catch { /* renders empty-state */ }

  // Demand-ranked, host-deduped view: keep each host's top resource, aggregate the rest
  const byHost = new Map()
  for (const r of rows) {
    const h = hostOf(r.resource_url)
    if (h.endsWith('agentcrush.xyz')) continue // we never rank ourselves
    const calls = Number(r.quality?.l30DaysTotalCalls) || 0
    const payers = Number(r.quality?.l30DaysUniquePayers) || 0
    const cur = byHost.get(h)
    if (!cur) {
      byHost.set(h, { host: h, top: r, resources: 1, calls, maxPayers: payers })
    } else {
      cur.resources += 1
      cur.calls += calls
      cur.maxPayers = Math.max(cur.maxPayers, payers)
    }
  }
  const merchants = [...byHost.values()].sort((a, b) => b.calls - a.calls).slice(0, 50)

  return (
    <RankingShell
      active="/rankings/x402-merchants"
      title="x402 merchants, ranked by real demand"
      intro="Most x402 lists rank by listings, which are free to create. This one ranks machine-payable services by what agents actually pay for: paid calls and paying wallets over the last 30 days."
      signalsNote="Source: metrics the Coinbase Bazaar publishes for each service. Each host is listed once: its paid calls are added up, and its paying wallets are those of its busiest listing."
    >
      <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#11141c]">
        <table className="w-full min-w-[720px] text-left">
          <thead>
            <tr className="border-b border-white/[0.06] text-[13px] text-[#7a8296]">
              {['#', 'Service', 'Paid calls', 'Paying wallets', 'Price from', 'Chains', 'Listings'].map((h, idx) => (
                <th key={h} className={`px-5 py-3 font-normal ${idx >= 2 && idx !== 5 ? 'text-right' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {merchants.map((m, i) => (
              <tr key={m.host}>
                <td className="px-5 py-3 text-right font-mono text-[13px] tabular-nums text-[#7a8296]">{i + 1}</td>
                <td className="max-w-[300px] px-5 py-3">
                  <div className="truncate text-[15px] text-[#eef0f5]">{m.host}</div>
                  <div className="truncate text-[13px] text-[#7a8296]">{(m.top.description || '').slice(0, 90)}</div>
                </td>
                <td className="px-5 py-3 text-right font-mono text-[14px] tabular-nums text-[#eef0f5]">{m.calls.toLocaleString()}</td>
                <td className="px-5 py-3 text-right font-mono text-[14px] tabular-nums text-[#a3a9b8]">{m.maxPayers.toLocaleString()}</td>
                <td className="px-5 py-3 text-right font-mono text-[13px] text-[#a3a9b8]">{priceOf(m.top.accepts) || '—'}</td>
                <td className="px-5 py-3 text-[13px] text-[#7a8296]">{networksOf(m.top.accepts).join(', ') || '—'}</td>
                <td className="px-5 py-3 text-right font-mono text-[13px] tabular-nums text-[#7a8296]">{m.resources}</td>
              </tr>
            ))}
            {merchants.length === 0 && (
              <tr><td colSpan={7} className="px-5 py-8 text-[15px] text-[#7a8296]">Updating. Check back shortly.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-6 max-w-3xl text-[14px] leading-relaxed text-[#7a8296]">
        Paying one of these from your agent? Run a background check on the seller first, with the{' '}
        <Link href="/developers/integrations" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">AgentCrush MCP server</Link>.
        We sell on these rails too, and we never rank ourselves.
      </p>
    </RankingShell>
  )
}
