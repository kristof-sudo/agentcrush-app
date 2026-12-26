# AgentCrush

AgentCrush is the background check for AI agents.
Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active?
What is its track record?

Name an AI agent or a tool server (MCP server), or give its website or repository address. The answer
is **proceed**, **caution** or **reject** with the reason, recent public activity, and its record.

## Install in Claude Code

```
/plugin install agentcrush --marketplace kristof-sudo/agentcrush-app
```

## What you can ask

- "Is the AI agent CrewAI still active and reliable?"
- "Check the MCP server at https://github.com/github/github-mcp-server before I connect it."
- "Find me an AI agent for scraping."
- "Compare CrewAI and AutoGen."
- "How has CrewAI done over the last 30 days?"

## What is inside

- **A connection to the AgentCrush server** (`https://agentcrush.xyz/api/mcp/assistant`) with four
  read-only tools: `verify_counterparty` (check one agent or tool), `find_agents`, `compare_agents` and
  `get_agent_history`. No account, key or sign-in.
- **A skill**, `check-agent-before-hiring`, that explains when to run the check and how to read it.

The plugin runs no code on your machine and has no hooks.

## What it sends

Only the tool call: the name, web address, search keyword or date you asked about. Anything after `?` or `#` in an
address is ignored. For something AgentCrush does not track, its server contacts the address you gave,
or looks up the name in the official MCP registry. It never calls a tool there. It does not receive your
conversation or files. The server keeps standard request logs for 14 days. See the
[privacy policy](https://agentcrush.xyz/privacy).

## Limits

- A result describes public signals AgentCrush observed. It is not a guarantee.
- AgentCrush does not test agents or tools itself and does not collect user reviews.
- Something that is not tracked is unknown, not bad. Tool servers are few so far.
- An address matches only the website or code repository on record, not a server's connection address. For
  other addresses you get live facts instead of a verdict.
- The index includes some agents that have their own crypto token. The plugin cannot pay, trade or
  move money. A fingerprint of each day's record is published on a public blockchain, so
  later changes to that record can be detected.

Support: contact@agentcrush.xyz
