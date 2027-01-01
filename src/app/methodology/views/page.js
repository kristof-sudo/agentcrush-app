/**
 * /methodology/views — open source the canonical scoring views.
 *
 * Reads each canonical migration file at build time, extracts the
 * CREATE VIEW block, and renders it side-by-side with weights, evidence-ready
 * rules, and a link to the GitHub source.
 *
 * Mobile-first 390px primary.
 */

import fs from 'node:fs'
import path from 'node:path'
import Link from 'next/link'
import { RULES_TEXT } from '@/lib/scoringRules'

export const metadata = {
  title: 'Scoring views — open source · AgentCrush',
  description: 'Audit our methodology. The canonical Postgres views that produce every AgentCrush ranking, published verbatim with weights, evidence-ready rules, and GitHub links. No black box.',
  alternates: { canonical: 'https://agentcrush.xyz/methodology/views' },
  openGraph: {
    title: 'AgentCrush scoring views — open source',
    description: 'The Postgres views that produce every ranking, published verbatim. Auditable methodology.',
    url: 'https://agentcrush.xyz/methodology/views',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/methodology-views.png', width: 1200, height: 630, alt: 'Scoring views, open source — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Scoring views, open source',
    description: 'The Postgres views that produce every ranking, published verbatim. Auditable methodology.',
    images: ['https://agentcrush.xyz/og/methodology-views.png'],
  },
}

const REPO_BASE = 'https://github.com/kristof-sudo/agentcrush-app/blob/main/migrations'

// Canonical migration → display config
const RULES_FILE = '20261227_0100_same_scoring_rules.sql'
const VIEWS = [
  {
    slug: 'overall',
    label: 'Overall rank',
    accent: '#eef0f5',
    file: RULES_FILE,
    view: 'recompute_blended_rankings()',
    methodology_version: 'measured-only-1',
    weights: [['500 × log10(GitHub stars + 1)', 'points'], ['Code push within 30 days / 90 days / older / unknown', '3000 / 1200 / 0 / 300']],
    evidence_rule: 'No rank and no score when neither stars nor a code push is measured.',
    confidence_tiers: 'Not applicable.',
  },
  {
    slug: 'evidence',
    label: 'Evidence level and developer score',
    accent: '#39ff14',
    file: '20270101_0930_category_ranks_without_archived_copies.sql',
    view: 'agent_score_v2_rank_comparison',
    methodology_version: 'v2.d-measured-only',
    weights: [['GitHub activity', '20'], ['Package usage', '20'], ['Dependency adoption', '15'], ['Docs quality', '10'], ['Hacker News', '10'], ['Retired inputs, the same for everyone', '15']],
    evidence_rule: RULES_TEXT.evidence,
    confidence_tiers: 'Not applicable.',
  },
  {
    slug: 'model-family',
    label: 'Model Family v1.4',
    accent: '#a78bfa',
    file: '20260516_1200_plumb_deployment_into_model_family_view.sql',
    view: 'agent_score_model_family_v1',
    methodology_version: 'v1.4-with-deployment',
    weights: [
      ['HuggingFace adoption (downloads/likes/recency/breadth/top-model)', '30%'],
      ['LMArena (Bradley–Terry capability)', '25%'],
      ['HF Derivatives (fine-tunes per base)', '20%'],
      ['Paper citations (Semantic Scholar)', '15%'],
      ['Cross-protocol deployment (6-table mention sum)', '10%'],
    ],
    evidence_rule: '≥3 of 5 signals AND ≥1 capability signal (derivatives, LMArena, citations, or deployment).',
    confidence_tiers: '5/5 = high, 4/5 = medium, 3/5 = low, <3/5 = provisional.',
  },
  {
    slug: 'tokenized',
    label: 'Tokenized v1.1',
    accent: '#39ff14',
    file: '20260516_2200_tokenized_v11_tvl_replaces_xp.sql',
    view: 'agent_score_tokenized_v1',
    methodology_version: 'v1.1-tokenized-tvl',
    weights: [
      ['Market cap', '25%'],
      ['Liquidity + 24h volume', '20%'],
      ['Holders + concentration', '15%'],
      ['Price momentum (bounded ±50)', '10%'],
      ['Total value locked', '15%'],
      ['Social (not measured yet, empty for everyone)', '15%'],
    ],
    evidence_rule: '3-of-6 signals AND ≥1 economic signal (market cap, liquidity, or holders > 0).',
    confidence_tiers: '6/6 = high, 5/6 = medium, 4/6 = low, <4/6 = provisional.',
  },
  {
    slug: 'service',
    label: 'Service v1.1',
    accent: '#f0a500',
    file: '20270101_0930_category_ranks_without_archived_copies.sql',
    view: 'agent_score_service_v1',
    methodology_version: 'v1.1-service-forks',
    weights: [
      ['Adoption (GitHub stars or Agentverse interactions)', '25%'],
      ['Source quality', '20%'],
      ['Activity recency', '15%'],
      ['Protocol breadth', '15%'],
      ['Forks', '15%'],
      ['Social (not measured yet, empty for everyone)', '10%'],
    ],
    evidence_rule: '3-of-6 signals AND ≥1 adoption signal (stars or forks > 0).',
    confidence_tiers: '6/6 = high, 5/6 = medium, 4/6 = low, <4/6 = provisional.',
  },
  {
    slug: 'mcp-server',
    label: 'MCP servers',
    accent: '#f97316',
    file: RULES_FILE,
    view: 'agent_score_mcp_server_v1',
    methodology_version: 'v2.0-measured-only',
    weights: [['Overall score (stars and code activity)', '100%']],
    evidence_rule: 'Same as for every agent.',
    confidence_tiers: 'Not applicable.',
  },
  {
    slug: 'confidence-tier',
    label: 'Confidence tier (cross-category primitive)',
    accent: '#00d4ff',
    file: '20260523_0753_score_confidence_tier.sql',
    view: 'score_confidence_tier()',
    methodology_version: 'v1.0',
    weights: [['Coverage ratio = signals_present / signals_total', '—']],
    evidence_rule: '≥95% → high, ≥75% → medium, ≥55% → low, else provisional.',
    confidence_tiers: 'Applied uniformly across categories via per-category wrapper views.',
  },
  {
    slug: 'risk-flags',
    label: 'Risk flags (cross-category)',
    accent: '#ef4444',
    file: '20260526_1100_risk_flags_view.sql',
    view: 'agent_risk_flags_v1',
    methodology_version: 'v1.0-deterministic',
    weights: [
      ['concentration_risk (tokenized: top10 > 80%)', 'deterministic'],
      ['dormancy_risk (developer: pushed_at > 90d or null)', 'deterministic'],
      ['sybil_risk', 'stub (data pending)'],
      ['volume_anomaly_risk', 'stub (data pending)'],
    ],
    evidence_rule: 'Per-rule SQL predicate. Surfaced via UNION view agent_risk_flags_v1.',
    confidence_tiers: 'Not applicable — rules are deterministic.',
  },
]

function migrationsDir() {
  return path.join(process.cwd(), 'migrations')
}

function readMigration(file) {
  try {
    return fs.readFileSync(path.join(migrationsDir(), file), 'utf8')
  } catch (e) {
    return `-- migration ${file} not readable at build time: ${e.message}`
  }
}

function extractCreateView(sql, name) {
  // A named block, when the file creates several.
  const start = sql.search(new RegExp(`CREATE OR REPLACE (VIEW|FUNCTION) ${name.replace('()', '\\(\\)')}`))
  if (start >= 0) {
    const rest = sql.slice(start)
    return rest.slice(0, rest.search(rest.startsWith('CREATE OR REPLACE FUNCTION') ? /\$\$;/ : /;\s*\n/) + 3).trim()
  }

  // Pull the first CREATE [OR REPLACE] VIEW … ; block. Keep prior comments
  // immediately above it for context. Falls back to full file if no match.
  const match = sql.match(/(?:--[^\n]*\n)*(CREATE\s+(?:OR\s+REPLACE\s+)?VIEW[\s\S]+?;\s*\n)/i)
  return match ? match[0].trim() : sql.trim()
}

export default function ScoringViewsPage() {
  const viewsWithSql = VIEWS.map(v => ({
    ...v,
    sql:    extractCreateView(readMigration(v.file), v.view),
    rawUrl: `${REPO_BASE}/${v.file}`,
  }))

  return (
    <main className="mx-auto max-w-[920px] px-4 md:px-6 py-14">

      {/* Breadcrumb */}
      <p className="text-[13px] font-mono text-[#7a8296] mb-6">
        <Link href="/" className="hover:text-[#a3a9b8] transition-colors">AgentCrush</Link>
        <span className="mx-2 text-[#7a8296]">/</span>
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology</Link>
        <span className="mx-2 text-[#7a8296]">/</span>
        Scoring views
      </p>

      <p className="text-[13px] font-medium text-[#7a8296] mb-2">
        Open source
      </p>
      <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
        Scoring views
      </h1>
      <p className="text-[15px] text-[#a3a9b8] max-w-[640px] leading-relaxed">
        Every AgentCrush ranking is produced by a Postgres view. This page publishes
        each view&apos;s SQL source verbatim — same code that runs in production,
        same code anyone can fork. Weights, evidence-ready rules, and confidence
        tiers are all in the SQL. No black box.
      </p>

      {/* Quick links */}
      <div className="mt-6 mb-10 flex flex-wrap gap-2">
        {viewsWithSql.map(v => (
          <a key={v.slug} href={`#${v.slug}`}
             className="rounded border border-white/10 bg-white/[0.025] px-2.5 py-1 text-[12px] font-mono text-[#a3a9b8] hover:text-[#eef0f5] hover:border-white/20 transition-colors"
             style={{ borderColor: `${v.accent}33` }}>
            <span style={{ color: v.accent }}>●</span> {v.label}
          </a>
        ))}
      </div>

      {/* Per-view sections */}
      {viewsWithSql.map(v => (
        <section key={v.slug} id={v.slug} className="mb-12 scroll-mt-24">
          <div className="flex items-baseline gap-3 mb-2">
            <span className="text-[16px]" style={{ color: v.accent }}>●</span>
            <h2 className="text-[20px] font-medium text-[#eef0f5]">{v.label}</h2>
            <span className="text-[12px] font-mono text-[#7a8296]">{v.methodology_version}</span>
          </div>
          <p className="text-[13px] font-mono text-[#7a8296] mb-4 break-all">
            view: {v.view}
          </p>

          {/* Weights */}
          <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden mb-3">
            <div className="px-4 py-2.5 border-b border-white/[0.08] text-[12px] font-mono text-[#7a8296]">
              Weights
            </div>
            {v.weights.map(([signal, weight], i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-4 px-4 py-2.5 items-center border-b border-white/[0.08] last:border-b-0">
                <span className="text-[13px] text-[#a3a9b8]">{signal}</span>
                <span className="text-[13px] font-mono font-medium text-[#a3a9b8] tabular-nums">{weight}</span>
              </div>
            ))}
          </div>

          {/* Evidence-ready + confidence */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3">
              <p className="text-[12px] font-mono text-[#7a8296] mb-1.5">Evidence-ready rule</p>
              <p className="text-[13px] text-[#a3a9b8] leading-relaxed">{v.evidence_rule}</p>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3">
              <p className="text-[12px] font-mono text-[#7a8296] mb-1.5">Confidence tiers</p>
              <p className="text-[13px] text-[#a3a9b8] leading-relaxed">{v.confidence_tiers}</p>
            </div>
          </div>

          {/* SQL source */}
          <details className="rounded-lg border border-white/[0.08] bg-[#08080c] overflow-hidden mb-2">
            <summary className="px-4 py-2.5 text-[12px] font-mono text-[#a3a9b8] cursor-pointer hover:text-[#eef0f5] transition-colors border-b border-white/[0.08]">
              ▸ SQL source ({v.sql.split('\n').length} lines)
            </summary>
            <pre className="overflow-x-auto px-4 py-4 text-[12px] leading-relaxed text-[#a3a9b8] font-mono">
              <code>{v.sql}</code>
            </pre>
          </details>

          <p className="text-[12px] font-mono text-[#7a8296]">
            Migration: <a href={v.rawUrl} target="_blank" rel="noopener" className="text-[#7a8296] hover:text-[#eef0f5] underline underline-offset-2 break-all">{v.file}</a>
          </p>
        </section>
      ))}

      {/* Footer */}
      <div className="border-t border-white/[0.08] pt-6 mt-12 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">← Methodology hub</Link>
        <a href="https://github.com/kristof-sudo/agentcrush-app/tree/main/migrations" target="_blank" rel="noopener" className="hover:text-[#a3a9b8] transition-colors text-[#a3a9b8]">All migrations →</a>
        <a href="https://huggingface.co/datasets/AgentCrush/agents-index" target="_blank" rel="noopener" className="hover:text-[#a3a9b8] transition-colors text-[#a3a9b8]">HF dataset →</a>
      </div>
    </main>
  )
}
