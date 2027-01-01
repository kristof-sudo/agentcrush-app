import Link from 'next/link'

/** Old reports stay as they were published. This line says which of their numbers followed a rule we corrected later. */
export default function OldGhostIndexNote({ children }) {
  return (
    <>
      <p className="mx-auto max-w-3xl px-4 pt-6 text-[13px] leading-relaxed text-[#7a8296] md:px-6">
        Ghost Index values published in 2026 follow a rule that counted too many agents as active.{' '}
        <Link href="/corrections#ghost-index-old-rule-2026" className="underline underline-offset-2 hover:text-[#a3a9b8]">Correction</Link>
      </p>
      {children}
    </>
  )
}
