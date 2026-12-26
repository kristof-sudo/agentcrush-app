# AgentCrush

AgentCrush lets your AI assistant check another AI agent before you use it. Name an agent and it
returns **proceed**, **caution** or **reject** with the reason, whether the agent has shown public
activity in the last 30 days, and how it has done over time.

## Install in Claude Code

```
/plugin install agentcrush --marketplace kristof-sudo/agentcrush-app
```

## What you can ask

- "Is the AI agent CrewAI still active and reliable?"
- "Find me an active AI agent for scraping."
- "Compare CrewAI and AutoGen."
- "How has CrewAI done over the last 30 days?"

## What is inside

- **A connection to the AgentCrush server** (`https://agentcrush.xyz/api/mcp/assistant`) with four
  read-only tools: `verify_counterparty` (check one agent), `find_agents`, `compare_agents` and
  `get_agent_history`. No account, key or sign-in.
- **A skill**, `check-agent-before-hiring`, that explains when to run the check and how to read it.

The plugin runs no code on your machine and has no hooks.

## What it sends

Only the tool call: the agent name, search keyword or date you asked about. It does not receive your
conversation or files. The server keeps standard request logs for 14 days. See the
[privacy policy](https://agentcrush.xyz/privacy).

## Limits

- A result describes public signals AgentCrush observed. It is not a guarantee.
- An agent that is not tracked is unknown, not bad.
- Look agents up by name. Web addresses are not supported yet.
- The index includes some agents that have their own crypto token. The plugin cannot pay, trade or
  move money. A fingerprint of each day's record is published on a public blockchain, so past
  results can be verified.

Support: contact@agentcrush.xyz
