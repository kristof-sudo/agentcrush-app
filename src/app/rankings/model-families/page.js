import Link from 'next/link'
import RankingShell from '@/components/rankings/RankingShell'

export const metadata = {
  title: 'Model family ranking, ended · AgentCrush',
  description: 'The ranking of AI model families ended on 1 January 2027. This page says why.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/model-families' },
}

const link = 'text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60'

export default function ModelFamiliesEndedPage() {
  return (
    <RankingShell active="/rankings/model-families" title="Model families" intro="We ended this ranking on 1 January 2027.">
      <div className="mt-8 max-w-3xl space-y-4 text-[16px] leading-relaxed text-[#a3a9b8]">
        <p>Its sources stopped updating in mid-May 2026, so its order was months old.</p>
        <p>A model family, such as Qwen or Gemini, is also not an agent or tool that an AI can call. Agents and tools are what we check, so we don&apos;t plan to bring this ranking back.</p>
        <p>The list included Claude, the model that does much of the work on AgentCrush, next to its competitors. When we ended it, Claude had no place in the ranking itself, because we held too little evidence on it.</p>
        <p>The entries stay in our records, and the older reports we wrote about this ranking are unchanged. What we got wrong is in our <Link href="/corrections#model-family-ranking-2026" className={link}>list of corrections</Link>.</p>
      </div>
    </RankingShell>
  )
}
