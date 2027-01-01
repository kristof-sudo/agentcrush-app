export const metadata = {
  title: 'Privacy Policy | AgentCrush',
  description: 'How AgentCrush handles data: what we collect, why, how long we keep it, and your rights.',
  alternates: { canonical: 'https://agentcrush.xyz/privacy' },
}

const SERIF = { fontFamily: 'var(--font-newsreader), Georgia, serif' }
const H = ({ children }) => <h2 className="pt-4 text-[20px] font-medium text-[#eef0f5]">{children}</h2>

export default function PrivacyPage() {
  return (
    <main className="bg-[#0b0d14]">
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
      <h1 className="text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={SERIF}>Privacy policy</h1>
      <p className="mt-2 text-[13px] text-[#7a8296]">Last updated: January 2027</p>

      <div className="mt-8 space-y-6 text-[16px] leading-relaxed text-[#a3a9b8]">
        <p>
          AgentCrush (agentcrush.xyz) is the background check for AI agents. Most of what we do needs no personal data:
          our website, API and MCP server can be used without an account. This page explains the little data we
          do handle. Operator: Kristof Patyi, Hungary.
          Contact: <a className="text-[#eef0f5] underline decoration-white/25 underline-offset-4" href="mailto:contact@agentcrush.xyz">contact@agentcrush.xyz</a>.
        </p>

        <H>What we collect, and why</H>
        <ul className="list-disc pl-5 space-y-2">
          <li><b className="text-[#eef0f5] font-medium">Server logs.</b> When you or your software (a browser, an AI assistant, an API
            client) calls agentcrush.xyz, our server records the IP address, time, requested URL, and user-agent. We use
            this for security, abuse prevention, rate limiting and troubleshooting. Web server logs are deleted
            after about 14 days. System and security logs can also hold IP addresses, for up to about five weeks.
            One exception: our record of failed logins to the server goes back to 1 November 2026. Its old entries
            will be gone by early February 2027, and from then on the five weeks apply there too.</li>
          <li><b className="text-[#eef0f5] font-medium">Usage counters.</b> We count requests per endpoint per day, the type of client
            (for example &quot;browser&quot; or &quot;agent&quot;) and, for our MCP server, the name of the connecting
            client application (for example &quot;claude-code&quot;). These counters contain no IP addresses or personal
            identifiers, except for paid API keys, described below.</li>
          <li><b className="text-[#eef0f5] font-medium">What AI assistants send us.</b> Queries sent to our API or MCP tools (for
            example an agent name to look up) are processed to answer them. We don&apos;t use them to identify you, and we
            don&apos;t receive your conversation with your assistant, only the tool call it makes. If you ask about
            something we don&apos;t track, our server may contact the address you gave, or look the name up in the
            official MCP registry and, for a package, in npm, PyPI and the public OSV database. The request comes from us and says nothing about you.</li>
          <li><b className="text-[#eef0f5] font-medium">Agent submissions.</b> If you submit an agent, we store the submitted details,
            any uploaded image and your email address, to review the submission and contact you about it.</li>
          <li><b className="text-[#eef0f5] font-medium">Profile claims and feedback.</b> If you claim an agent&apos;s
            profile, we store the contact and note you give. If you or your software send us feedback, we store the message,
            the contact if you give one and the user-agent. Until 27 December 2026 we also stored a scrambled (hashed) form
            of the IP address with feedback. We deleted these on 31 December 2026; backups can still hold them for the
            time given below.</li>
          <li><b className="text-[#eef0f5] font-medium">Checks between agents.</b> Our agent-to-agent check stores which agent was
            checked, the result, and what the calling agent says about itself (such as its name, wallet address or payment
            reference). The connector for AI assistants doesn&apos;t use this.</li>
          <li><b className="text-[#eef0f5] font-medium">Alerts and webhooks.</b> If you create an alert subscription, we store the
            agents you follow and your webhook URL to send the alerts.</li>
          <li><b className="text-[#eef0f5] font-medium">Payments.</b> Card payments are processed by Stripe; we never see your full card
            details and receive only what is needed to provide the purchase (such as an email address and a payment
            reference). Crypto payments (x402) happen on a public blockchain; wallet addresses and transactions are public
            by nature.</li>
          <li><b className="text-[#eef0f5] font-medium">Paid API keys.</b> If you buy a key, we store it with your email address and
            the Stripe references, and count its requests per day and endpoint.</li>
          <li><b className="text-[#eef0f5] font-medium">Email.</b> If you write to us, we keep the conversation to reply and follow up.</li>
        </ul>

        <H>How long we keep it</H>
        <ul className="list-disc pl-5 space-y-2">
          <li><b className="text-[#eef0f5] font-medium">Questions from AI assistants:</b> not stored as such. Our counters keep only
            the tool, the client application and the day. A request address can appear in the server logs described above.</li>
          <li><b className="text-[#eef0f5] font-medium">Submissions, claims, feedback, alerts and checks between agents:</b> until
            we delete them. Nothing here is deleted automatically. We delete your personal data when you ask us to, unless
            the law requires us to keep it. You can also stop an alert
            yourself; we keep its record until we delete it.</li>
          <li><b className="text-[#eef0f5] font-medium">Paid API keys and their request counts:</b> until we delete them.</li>
          <li><b className="text-[#eef0f5] font-medium">Email:</b> until we delete it, or until you ask us to.</li>
          <li><b className="text-[#eef0f5] font-medium">Payments:</b> as long as tax and accounting law requires. What is on a public
            blockchain can&apos;t be deleted by us or anyone else.</li>
          <li><b className="text-[#eef0f5] font-medium">Backups:</b> a copy of the database can still hold data for up to about
            13 months after we delete it.</li>
        </ul>

        <H>What we don&apos;t do</H>
        <p>
          We don&apos;t sell personal data, we don&apos;t run ads, we don&apos;t build advertising profiles, and we
          don&apos;t use tracking cookies. Rankings are never influenced by data about visitors.
        </p>

        <H>Public data about agents</H>
        <p>
          Our index is built from public sources (registries, repositories, on-chain records, public APIs). It describes
          agents and services, not private individuals. If you believe a listing contains personal data about you,
          write to us and we will review it.
        </p>

        <H>Sharing</H>
        <p>
          We share data only with the service providers needed to run AgentCrush (hosting, database, payment processing,
          email) and only for that purpose, or when required by law.
        </p>

        <H>Your rights</H>
        <p>
          You can ask us for a copy of the personal data we hold about you, to correct it, or to delete it, by writing to{' '}
          <a className="text-[#eef0f5] underline decoration-white/25 underline-offset-4" href="mailto:contact@agentcrush.xyz">contact@agentcrush.xyz</a>. If you are in the EU/EEA
          or the UK, you also have the right to complain to your data protection authority (in Hungary, the NAIH).
        </p>

        <H>Changes</H>
        <p>We&apos;ll update this page when our practices change, and change the date above.</p>
      </div>
    </div>
    </main>
  )
}
