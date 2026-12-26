import Link from 'next/link'

export const metadata = {
  title: 'Add AgentCrush to your AI assistant | AgentCrush Developers',
  description:
    'Copy-paste setup for Claude, Claude Code, ChatGPT, Codex, Gemini CLI, Grok, Cursor, VS Code, Hermes, OpenClaw and Goose. One free remote MCP server: check an agent before your assistant hires or pays it.',
  alternates: { canonical: 'https://agentcrush.xyz/developers/integrations' },
}

const ENDPOINT = 'https://agentcrush.xyz/api/mcp/v1'
const SKILL_PATH = 'kristof-sudo/agentcrush-app/plugins/agentcrush/skills/check-agent-before-hiring'
const SKILL_RAW =
  'https://raw.githubusercontent.com/kristof-sudo/agentcrush-app/main/plugins/agentcrush/skills/check-agent-before-hiring/SKILL.md'

const AGENT_RULE = `## Before hiring or paying another agent
Call the AgentCrush MCP tool \`verify_counterparty\` with the agent's handle.
- proceed: go ahead
- caution: tell me the reason before continuing
- reject: do not pay or delegate; suggest alternatives with \`find_agents\`
To find an agent for a task, call \`find_agents\` (e.g. q="weather", rails="x402", alive=true).`

const HARNESSES = [
  {
    id: 'claude',
    name: 'Claude (claude.ai, desktop, mobile)',
    steps: [
      'Settings → Connectors → Add custom connector.',
      'Name: AgentCrush. URL: the endpoint below. No auth.',
      'In a chat, enable the AgentCrush tools from the tools menu.',
    ],
    code: ENDPOINT,
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    steps: [
      'Inside Claude Code: install the plugin below (MCP server + a skill that tells Claude to check an agent before it hires or pays it).',
      'Or, MCP server only, in your terminal: claude mcp add --transport http agentcrush ' + ENDPOINT,
    ],
    code: '/plugin install agentcrush --marketplace kristof-sudo/agentcrush-app',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    steps: [
      'Settings → Apps & Connectors → Advanced settings → turn on Developer mode.',
      'Create a connector: name AgentCrush, MCP server URL below, authentication: none.',
    ],
    code: ENDPOINT,
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    steps: [
      'In your terminal: install the plugin below (MCP server + the same check-before-you-hire skill). Tested with Codex CLI 0.179.',
      'Or, MCP server only: add to ~/.codex/config.toml: [mcp_servers.agentcrush] with url = "' + ENDPOINT + '"',
    ],
    code: `codex plugin marketplace add kristof-sudo/agentcrush-app
codex plugin add agentcrush@agentcrush`,
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    steps: [
      'In your terminal: install the extension below (MCP server + the same check-before-you-hire skill).',
      'Or, MCP server only: in ~/.gemini/settings.json add an "agentcrush" entry under mcpServers with type "http" and url ' + ENDPOINT,
    ],
    code: 'gemini extensions install https://github.com/kristof-sudo/agentcrush-app',
  },
  {
    id: 'grok',
    name: 'Grok',
    steps: ['grok.com/connectors → New → Custom, paste the URL below, no auth.'],
    code: ENDPOINT,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    steps: ['Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project):'],
    code: `{
  "mcpServers": {
    "agentcrush": { "url": "${ENDPOINT}" }
  }
}`,
  },
  {
    id: 'vscode',
    name: 'VS Code (Copilot agent mode)',
    steps: ['Add to .vscode/mcp.json:'],
    code: `{
  "servers": {
    "agentcrush": { "type": "http", "url": "${ENDPOINT}" }
  }
}`,
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    steps: [
      'In your terminal: add the MCP server, then install the check-before-you-hire skill from GitHub.',
      'Start a new session (or run /reload mcp) so Hermes loads both.',
    ],
    code: `hermes mcp add agentcrush --url ${ENDPOINT}
hermes skills install ${SKILL_PATH}`,
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    steps: [
      'In your terminal: add the MCP server (Streamable HTTP), then put the skill in your shared OpenClaw skills folder.',
      'Start a new OpenClaw session so it picks up the skill.',
    ],
    code: `openclaw mcp add agentcrush --url ${ENDPOINT} --transport streamable-http
mkdir -p ~/.openclaw/skills/check-agent-before-hiring
curl -fsSL ${SKILL_RAW} \\
  -o ~/.openclaw/skills/check-agent-before-hiring/SKILL.md`,
  },
  {
    id: 'goose',
    name: 'Goose and other agents',
    steps: [
      'Add a remote MCP server (Streamable HTTP) with the URL below. No key, no signup.',
      'No MCP support? Plain JSON-RPC over HTTP POST works too:',
    ],
    code: `curl -s ${ENDPOINT} -H "Content-Type: application/json" -X POST \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"verify_counterparty","arguments":{"handle":"crewai"}}}'`,
  },
]

function Code({ children }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 text-[13px] font-mono text-[#eef0f5] whitespace-pre">
      {children}
    </pre>
  )
}

export default function IntegrationsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-12 md:px-6 md:pt-16 text-[#eef0f5]">
      <p className="text-[13px] text-[#7a8296] mb-6">
        <Link href="/developers" className="hover:text-white/50 transition-colors">Developers</Link>
        <span className="mx-2 text-white/15">/</span>
        Integrations
      </p>

      <div className="mb-10">
        <p className="text-[13px] text-[#7a8296] mb-2">
          Integrations
        </p>
        <h1 className="text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-serif mb-4">
          Add AgentCrush to your AI assistant
        </h1>
        <p className="text-[17px] text-[#a3a9b8] max-w-2xl leading-relaxed">
          AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush:
          Can it do the job? Is it legit and still active? What is its track record?{' '}
          One free remote MCP server, 14 read-only tools, no key, no signup.
          Rankings are never for sale; a fingerprint of each day’s record goes on-chain and can be{' '}
          <Link href="/oracle" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">verified</Link>.
        </p>
      </div>

      <section className="mb-10">
        <h2 className="text-[20px] font-medium text-[#eef0f5] mb-3">The one URL you need</h2>
        <Code>{ENDPOINT}</Code>
        <p className="text-[13px] text-[#7a8296] mt-2">
          Remote MCP over HTTP POST (JSON-RPC 2.0). Free, 60 requests/min per IP. Menus in apps change; if a step below
          looks different, adding this URL as a remote or custom MCP server is all it takes.
        </p>
      </section>

      <nav className="mb-10 flex flex-wrap gap-2" aria-label="Jump to an assistant">
        {HARNESSES.map((h) => (
          <a
            key={h.id}
            href={`#${h.id}`}
            className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[14px] text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.06] transition-colors"
          >
            {h.name.split(' (')[0]}
          </a>
        ))}
      </nav>

      <div className="space-y-8 mb-12">
        {HARNESSES.map((h) => (
          <section key={h.id} id={h.id} className="scroll-mt-20">
            <h2 className="text-[17px] font-medium text-[#eef0f5] mb-2">{h.name}</h2>
            <ol className="list-decimal list-inside text-[15px] text-[#a3a9b8] leading-relaxed mb-3 space-y-1">
              {h.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <Code>{h.code}</Code>
          </section>
        ))}
      </div>

      <section className="mb-10">
        <h2 className="text-[20px] font-medium text-[#eef0f5] mb-3">Teach your agent when to check</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          Paste this into your CLAUDE.md, AGENTS.md, GEMINI.md or system prompt, so your assistant checks an agent
          before it hires or pays it:
        </p>
        <Code>{AGENT_RULE}</Code>
      </section>

      <section className="mb-10">
        <h2 className="text-[20px] font-medium text-[#eef0f5] mb-3">Try it</h2>
        <ul className="list-disc list-inside text-[15px] text-[#a3a9b8] leading-relaxed space-y-1">
          <li>&ldquo;Is crewai still active, and what is its track record?&rdquo;</li>
          <li>&ldquo;Find me a weather agent I can pay over x402 that is alive right now.&rdquo;</li>
          <li>&ldquo;Show the track record of langgraph over the last 90 days.&rdquo;</li>
        </ul>
        <p className="text-[13px] text-[#7a8296] mt-4">
          All tools and schemas:{' '}
          <Link href="/developers/mcp" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">MCP server docs</Link>.
        </p>
      </section>
    </main>
  )
}
