/**
 * /x402-demand — x402 Demand Leaderboard
 *
 * The demand side of the agent economy: operators already taking x402 payments,
 * ranked by unique paying wallets (live from Coinbase CDP Bazaar). Intelligence
 * nobody else publishes — who actually spends and earns money via x402.
 *
 * Mobile-first, 390px primary.
 */

import Link from 'next/link'
import { demandLeaderboard, DEMAND_METHODOLOGY } from '@/lib/x402demand'

export const revalidate = 3600

export const metadata = {
  title: 'x402 Demand Leaderboard · AgentCrush',
  description:
    'Who actually spends and earns money via x402? Live ranking of the operators taking the most x402 payments across the agent economy, by unique paying wallets. Updated hourly from Coinbase CDP Bazaar.',
  alternates: { canonical: 'https://agentcrush.xyz/x402-demand' },
  openGraph: {
    title: 'x402 Demand Leaderboard · AgentCrush',
    description: 'The operators already taking the most x402 payments, ranked by unique paying wallets. The demand side of the agent economy.',
    url: 'https://agentcrush.xyz/x402-demand',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/x402-demand.png', width: 1200, height: 630, alt: 'x402 Demand Leaderboard — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'x402 Demand Leaderboard',
    description: 'Who actually spends and earns money via x402? Live, by unique paying wallets.',
    images: ['https://agentcrush.xyz/og/x402-demand.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Dataset',
  name: 'AgentCrush x402 Demand Leaderboard',
  description: 'Operators taking x402 payments ranked by unique paying wallets, from the Coinbase CDP Bazaar discovery index. Updated hourly.',
  url: 'https://agentcrush.xyz/x402-demand',
  creator: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  license: 'https://creativecommons.org/licenses/by/4.0/',
  isAccessibleForFree: true,
  keywords: ['x402', 'agent payments', 'AI agents', 'agent economy', 'CDP Bazaar', 'stablecoin payments'],
  isBasedOn: 'https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources',
  distribution: {
    '@type': 'DataDownload',
    encodingFormat: 'application/json',
    contentUrl: 'https://agentcrush.xyz/api/x402/demand/v1',
  },
}

const METHOD_ROWS = [
  ['Coverage', 'coverage'],
  ['Which services are included', 'sample'],
  ['Payers', 'unique_payers'],
  ['30d calls', 'calls_30d'],
  ['Missing is not the same as inactive', 'disappearance_vs_inactivity'],
  ['What the Base anchor covers', 'base_anchor'],
]

const nf = (n) => Number(n).toLocaleString('en-US')

export default async function X402DemandPage() {
  let data = null
  try {
    data = await demandLeaderboard({ days: 14, top: 40 })
  } catch (_) {
    data = null
  }

  const operators = data?.operators ?? []

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">
        <div className="mb-2 text-[13px] font-medium text-[#7a8296]">AgentCrush · Market Data</div>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>x402 Demand Leaderboard</h1>
        <p className="text-[#a3a9b8] leading-relaxed mb-8">
          The demand side of the agent economy — operators already taking x402 payments, ranked by
          unique paying wallets. Most rankings show who&apos;s loud; this shows who actually gets paid.
          Multi-chain (Base, Solana, Polygon and more), live from Coinbase&apos;s CDP Bazaar, updated hourly.
        </p>

        {operators.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#11141c] px-6 py-10 text-center text-[#a3a9b8]">
            Demand data is temporarily unavailable. Try again shortly, or query{' '}
            <Link href="/api/x402/demand/v1" className="underline">the API</Link>.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
              <Stat label="Active operators" value={nf(operators.length)} />
              <Stat label="Resources scanned" value={nf(data.resources_scanned)} />
              <Stat label="Chains" value={nf((data.chain_breakdown || []).length)} />
              <Stat label="Active within" value={`${data.window_days}d`} />
            </div>

            {data.chain_breakdown?.length > 0 && (
              <div className="mb-8">
                <div className="text-[12px] text-[#7a8296] mb-2">Demand by chain (active resources)</div>
                <div className="flex flex-wrap gap-2">
                  {data.chain_breakdown.slice(0, 10).map((c) => (
                    <span key={c.chain} className="rounded-lg border border-white/[0.08] bg-[#11141c] px-2.5 py-1 text-[13px]">
                      <span className="text-[#eef0f5]">{c.chain}</span>
                      <span className="text-[#7a8296]"> · {nf(c.resources)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-white/[0.08] overflow-hidden">
              <div className="hidden sm:grid grid-cols-[2.2rem_1fr_5rem_5rem_4rem] gap-2 px-4 py-3 text-[12px] text-[#7a8296] border-b border-white/[0.08]">
                <div>#</div><div>Operator</div><div className="text-right">Payers</div><div className="text-right">30d calls</div><div className="text-right">Endpts</div>
              </div>
              {operators.map((o, i) => (
                <div
                  key={o.host}
                  className="grid grid-cols-[2.2rem_1fr_auto] sm:grid-cols-[2.2rem_1fr_5rem_5rem_4rem] gap-2 px-4 py-3 items-center border-b border-white/[0.08] last:border-0"
                >
                  <div className="text-[#7a8296] text-[15px] tabular-nums">{i + 1}</div>
                  <div className="min-w-0">
                    <div className="font-medium truncate">{o.name || o.host}</div>
                    <div className="text-[13px] text-[#7a8296] truncate">
                      {o.host} · active {o.last_active}
                      {o.chains?.length > 0 && <span className="text-[#7a8296]"> · {o.chains.slice(0, 3).join(', ')}</span>}
                    </div>
                  </div>
                  <div className="text-right sm:hidden">
                    <div className="font-medium tabular-nums">{nf(o.unique_payers)}</div>
                    <div className="text-[12px] text-[#7a8296]">payers</div>
                  </div>
                  <div className="hidden sm:block text-right font-medium tabular-nums">{nf(o.unique_payers)}</div>
                  <div className="hidden sm:block text-right text-[#a3a9b8] tabular-nums">{nf(o.calls_30d)}</div>
                  <div className="hidden sm:block text-right text-[#7a8296] tabular-nums">{o.endpoints}</div>
                </div>
              ))}
            </div>

            <p className="mt-6 text-[13px] text-[#7a8296] leading-relaxed">
              <strong className="text-[#a3a9b8]">Payers</strong> = unique paying wallets as reported by
              Coinbase&apos;s CDP Bazaar (rolling 30 days), peak endpoint count per operator, not
              customers. As of {data.bazaar_fetched_at ? `${data.bazaar_fetched_at.slice(0, 16).replace('T', ' ')} UTC` : 'unknown'}.
              Machine-readable at{' '}
              <Link href="/api/x402/demand/v1" className="underline">/api/x402/demand/v1</Link>.
            </p>

            <section className="mt-8 rounded-2xl border border-white/[0.08] bg-[#11141c] px-4 py-5 md:px-6">
              <h2 className="text-[15px] font-medium text-[#eef0f5] mb-3">Methodology and limits</h2>
              <dl className="space-y-3 text-[13px] leading-relaxed text-[#a3a9b8]">
                {METHOD_ROWS.map(([label, key]) => (
                  <div key={key}>
                    <dt className="text-[#eef0f5]">{label}</dt>
                    <dd>{DEMAND_METHODOLOGY[key]}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}
      </main>
    </>
  )
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3">
      <div className="text-[20px] font-medium tabular-nums">{value}</div>
      <div className="text-[12px] text-[#7a8296] mt-0.5">{label}</div>
    </div>
  )
}
