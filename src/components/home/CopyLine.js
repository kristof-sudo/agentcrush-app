'use client'

import { useState } from 'react'

/** One line of code with a copy button. The text itself is plain HTML, so agents and no-JS readers get it too. */
export default function CopyLine({ text }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true); setTimeout(() => setCopied(false), 1600)
    } catch { /* clipboard blocked: the text can still be selected */ }
  }
  return (
    <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0b0d14] py-1 pl-4 pr-1">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-2 font-mono text-[13px] text-[#eef0f5]">{text}</code>
      <button type="button" onClick={copy} className="h-10 w-[74px] shrink-0 rounded-md text-[14px] text-[#a3a9b8] transition-colors hover:bg-white/[0.06] hover:text-[#eef0f5]">
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
