import RankingShell from '@/components/rankings/RankingShell'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Agent Payments Stack · AgentCrush',
  description:
    'Neutral, evidence-ranked map of the 6-layer agent payments stack — settlement, wallets, routing, protocol, governance, application. Tracks Coinbase, Stripe, Circle, Tempo, x402, MPP, AP2, Visa, Mastercard, ERC-8004, Virtuals, Fetch Agent Launch and more.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/agent-payments-stack' },
  openGraph: {
    title: 'Agent Payments Stack · AgentCrush',
    description: 'Live 6-layer map of the agent payments stack — who covers what, ranked by stack coverage.',
    url: 'https://agentcrush.xyz/rankings/agent-payments-stack',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=Agent%20Payments%20Stack&kicker=PAYMENTS%20STACK&subtitle=Live%206-layer%20map%3A%20settlement%2C%20wallets%2C%20routing%2C%20protocol%2C%20governance%2C%20application', width: 1200, height: 630, alt: 'AgentCrush Agent Payments Stack' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Agent Payments Stack · AgentCrush',
    description: 'Live 6-layer map of the agent payments stack.',
    images: ['https://agentcrush.xyz/api/og?title=Agent%20Payments%20Stack&kicker=PAYMENTS%20STACK&subtitle=Live%206-layer%20map%3A%20settlement%2C%20wallets%2C%20routing%2C%20protocol%2C%20governance%2C%20application'],
  },
}

const LAYERS = [
  { id: 'L0', name: 'Settlement',  blurb: 'Where money actually moves.',                       accent: 'border-sky-400/40 bg-sky-400/[0.06] text-sky-300' },
  { id: 'L1', name: 'Wallets',     blurb: 'Agent key management + policy-gated signing.',      accent: 'border-violet-400/40 bg-violet-400/[0.06] text-violet-300' },
  { id: 'L2', name: 'Routing',     blurb: 'Cross-chain bridging + abstraction.',               accent: 'border-fuchsia-400/40 bg-fuchsia-400/[0.06] text-fuchsia-300' },
  { id: 'L3', name: 'Protocol',    blurb: 'How the payment flow is structured.',               accent: 'border-emerald-400/40 bg-emerald-400/[0.06] text-emerald-300' },
  { id: 'L4', name: 'Governance',  blurb: 'Authorisation, compliance, identity.',              accent: 'border-amber-400/40 bg-amber-400/[0.06] text-amber-300' },
  { id: 'L5', name: 'Application', blurb: 'Frameworks, marketplaces, autonomous services.',    accent: 'border-rose-400/40 bg-rose-400/[0.06] text-rose-300' },
]

const LAYER_WEIGHTS = { L0: 4, L1: 3, L2: 2, L3: 4, L4: 5, L5: 3 }

async function fetchData() {
  const supabase = supabaseAnon()
  const { data, error } = await supabase
    .from('agent_payments_stack_v1')
    .select('*')
    .order('rank_overall', { ascending: true })
  if (error || !data) {
    return { rows: [], viewMissing: true }
  }
  return { rows: data, viewMissing: false }
}

function LayerChip({ layer }) {
  const meta = LAYERS.find((l) => l.id === layer)
  if (!meta) return null
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold tracking-wider rounded px-1.5 py-0.5 border ${meta.accent}`}>
      {layer}
      <span className="opacity-60 font-normal">{meta.name}</span>
    </span>
  )
}

function EvidenceTierBadge({ tier }) {
  if (!tier) return null
  const map = {
    verified_onchain:      { label: 'verified onchain',     cls: 'text-emerald-300/80' },
    public_api:            { label: 'public API',           cls: 'text-sky-300/80' },
    marketplace_reported:  { label: 'marketplace-reported', cls: 'text-violet-300/80' },
    public_webpage:        { label: 'public webpage',       cls: 'text-white/40' },
    self_reported:         { label: 'self-reported',        cls: 'text-amber-300/80' },
  }
  const m = map[tier] || { label: tier, cls: 'text-white/40' }
  return <span className={`text-[10px] font-mono ${m.cls}`}>{m.label}</span>
}

function fmtMoney(n) {
  if (!n && n !== 0) return null
  const num = Number(n)
  if (num >= 1e12) return `$${(num / 1e12).toFixed(1)}T`
  if (num >= 1e9)  return `$${(num / 1e9).toFixed(1)}B`
  if (num >= 1e6)  return `$${(num / 1e6).toFixed(1)}M`
  if (num >= 1e3)  return `$${(num / 1e3).toFixed(1)}K`
  return `$${num.toFixed(0)}`
}

function fmtCount(n) {
  if (!n && n !== 0) return null
  const num = Number(n)
  if (num >= 1e9) return `${(num / 1e9).toFixed(1)}B`
  if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`
  return String(num)
}

function ProjectRow({ p, idx }) {
  const layers = p.layers || []
  const acq = p.acquired_by ? `acq. ${p.acquired_by}${p.acquisition_price_usd_millions ? ` · $${p.acquisition_price_usd_millions >= 1000 ? `${(p.acquisition_price_usd_millions/1000).toFixed(1)}B` : `${p.acquisition_price_usd_millions}M`}` : ''}` : null
  return (
    <li className="grid grid-cols-[2rem_1fr_auto] gap-3 px-4 py-3 border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02] transition-colors">
      <div className="text-xs font-mono text-white/30 tabular-nums pt-0.5">{idx}</div>
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-semibold text-white truncate">{p.name}</span>
          {p.website_url && (
            <a href={p.website_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-white/30 hover:text-white/60 font-mono">↗</a>
          )}
          {p.backing_org && (
            <span className="text-[11px] text-white/35 font-mono">· {p.backing_org}</span>
          )}
          {acq && (
            <span className="text-[11px] text-amber-300/70 font-mono">· {acq}</span>
          )}
        </div>
        {p.description && (
          <p className="mt-1 text-xs text-white/45 leading-relaxed line-clamp-2">{p.description}</p>
        )}
        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
          {layers.map((l) => <LayerChip key={l} layer={l} />)}
          <EvidenceTierBadge tier={p.evidence_tier} />
        </div>
      </div>
      <div className="text-right whitespace-nowrap">
        <div className="text-base font-bold text-white tabular-nums">{p.stack_coverage_score}</div>
        <div className="text-[10px] font-mono text-white/30 uppercase tracking-wider">{p.layers_spanned} {p.layers_spanned === 1 ? 'layer' : 'layers'}</div>
      </div>
    </li>
  )
}

function LayerColumn({ layer, projects }) {
  const inLayer = projects.filter((p) => (p.layers || []).includes(layer.id))
  return (
    <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] overflow-hidden">
      <div className={`px-3 py-2 border-b border-white/[0.06] ${layer.accent}`}>
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-mono font-bold tracking-wider">{layer.id}</span>
          <span className="text-xs font-semibold">{layer.name}</span>
          <span className="text-[10px] font-mono opacity-50 ml-auto">{inLayer.length}</span>
        </div>
        <p className="mt-1 text-[10px] opacity-60 leading-snug">{layer.blurb}</p>
        <p className="mt-1 text-[9px] font-mono opacity-40">weight {LAYER_WEIGHTS[layer.id]}</p>
      </div>
      <ul className="text-xs">
        {inLayer.length === 0 ? (
          <li className="px-3 py-2 text-white/30 text-[11px]">—</li>
        ) : (
          inLayer.map((p) => {
            const ev = p.layer_evidence && p.layer_evidence[layer.id]
            return (
              <li key={`${p.slug}-${layer.id}`} className="px-3 py-2 border-b border-white/[0.04] last:border-b-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-medium text-white/90 truncate">{p.name}</span>
                </div>
                {ev?.label && (
                  <p className="mt-0.5 text-[10px] text-white/40 leading-snug">{ev.label}</p>
                )}
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}

export default async function AgentPaymentsStackPage() {
  const { rows, viewMissing } = await fetchData()

  const totalProjects = rows.length
  const acquired = rows.filter((r) => r.acquired_by).length
  const totalAcqUsd = rows.reduce((s, r) => s + (Number(r.acquisition_price_usd_millions) || 0), 0)

  // JSON-LD ItemList for LLM retrieval
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'AgentCrush Agent Payments Stack',
    description: 'Live 6-layer map of the agent payments stack. Projects ranked by stack coverage (layers spanned, weighted by layer importance). Sources include the Keyrock + Coinbase + Tempo + Virtuals "Who Pays The Agent?" report (May 2026), public disclosures, and AgentCrush evidence ranking.',
    url: 'https://agentcrush.xyz/rankings/agent-payments-stack',
    numberOfItems: totalProjects,
    isPartOf: {
      '@type': 'Dataset',
      '@id': 'https://agentcrush.xyz/methodology',
      name: 'AgentCrush Evidence-Ranked Index',
      license: 'https://agentcrush.xyz/terms',
      isAccessibleForFree: true,
    },
    itemListElement: rows.slice(0, 50).map((r) => ({
      '@type': 'ListItem',
      position: r.rank_overall,
      item: {
        '@type': 'Organization',
        name: r.name,
        url: r.website_url || `https://agentcrush.xyz/rankings/agent-payments-stack#${r.slug}`,
        description: r.description,
      },
    })),
  }

  return (
    <RankingShell
      active="/rankings/agent-payments-stack"
      title="The agent payments stack"
      intro="Who covers which part of agent payments, from where money settles to the apps agents use. Projects are ranked by how much of the stack they cover, weighted by how much each layer matters."
      signalsNote="Sources: the Who Pays The Agent? report by Keyrock, Coinbase, Tempo and Virtuals (May 2026), public disclosures and our own evidence ranking."
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <ol className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        {LAYERS.map((l, i) => (
          <li key={l.id} className="flex gap-3">
            <span className="w-5 shrink-0 font-mono text-[13px] tabular-nums text-[#7a8296]">{i + 1}</span>
            <div>
              <div className="text-[15px] text-[#eef0f5]">{l.name}</div>
              <div className="mt-0.5 text-[14px] leading-relaxed text-[#7a8296]">{l.blurb}</div>
            </div>
          </li>
        ))}
      </ol>

      {viewMissing || rows.length === 0 ? (
        <p className="mt-10 text-[15px] text-[#7a8296]">Updating. Check back shortly.</p>
      ) : (
        <div className="mt-10 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#11141c]">
          <table className="w-full min-w-[680px] text-left">
            <thead>
              <tr className="border-b border-white/[0.06] text-[13px] text-[#7a8296]">
                <th className="px-5 py-3 text-right font-normal">#</th>
                <th className="px-5 py-3 font-normal">Project</th>
                {LAYERS.map((l) => <th key={l.id} className="px-1 py-3 text-center font-normal">{l.name}</th>)}
                <th className="px-5 py-3 text-right font-normal">Coverage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {rows.map((r, i) => {
                const covered = new Set((r.layers || []).map(String))
                return (
                  <tr key={r.slug || r.name} id={r.slug}>
                    <td className="px-5 py-3 text-right font-mono text-[13px] tabular-nums text-[#7a8296]">{r.rank_overall ?? i + 1}</td>
                    <td className="max-w-[260px] px-5 py-3">
                      <div className="truncate text-[15px] text-[#eef0f5]">
                        {r.website_url ? <a href={r.website_url} target="_blank" rel="noopener noreferrer" className="hover:underline">{r.name}</a> : r.name}
                      </div>
                      {(r.backing_org || r.acquired_by) && (
                        <div className="truncate text-[13px] text-[#7a8296]">{r.acquired_by ? `Acquired by ${r.acquired_by}` : r.backing_org}</div>
                      )}
                    </td>
                    {LAYERS.map((l) => (
                      <td key={l.id} className="px-1 py-3 text-center">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: covered.has(l.id) ? '#eef0f5' : 'rgba(255,255,255,0.08)' }} />
                      </td>
                    ))}
                    <td className="px-5 py-3 text-right font-mono text-[14px] tabular-nums text-[#eef0f5]">{r.stack_coverage_score != null ? Math.round(r.stack_coverage_score) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </RankingShell>
  )
}
