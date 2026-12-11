import SubmitAgentForm from '@/components/submit/SubmitAgentForm'

export const dynamic = 'force-dynamic'

export default function SubmitPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-8 md:px-6">
      <div className="mb-6">
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Submit an Agent</h1>
        <p className="mt-1 font-mono text-[13px] text-[#7a8296]">
          List your agent in the AI agent ecosystem index. Reviewed and added within 24 hours.
        </p>
      </div>
      <SubmitAgentForm />
    </main>
  )
}
