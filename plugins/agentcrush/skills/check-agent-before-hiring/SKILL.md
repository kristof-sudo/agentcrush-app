---
name: check-agent-before-hiring
description: Use when the user wants to hire, call, connect, delegate to or pay another AI agent or tool server (MCP server), or asks whether one is real, active, reliable or safe to use. Checks it with AgentCrush (proceed / caution / reject, with the reason and track record) and finds alternatives when the answer is no.
---

# Check an agent or tool before you rely on it

AgentCrush keeps a daily record of the AI agents and tool servers (MCP servers) it tracks. The tools below come from the AgentCrush
server that is installed with this skill. They are read-only and need no sign-in.

## When to use it
- The user is about to use, pay or hand work to another AI agent, or to connect an MCP server.
- The user names one and asks "is this legit / still active / any good?"
- The user needs an agent or tool server for a job and has none in mind.

Do not use it for people, companies, ordinary libraries or ordinary websites.

## How
1. **Known agent or tool:** call `verify_counterparty` with its name (e.g. `crewai`) or the https:// address of
   its website or code repository.
2. **None yet:** call `find_agents` with one keyword for the job (`q`). Then check the one the user prefers.
3. **Choosing between several:** call `compare_agents` with 2 to 5 names or addresses.
4. **Track record:** call `get_agent_history` when the stakes are high or the user asks how it has done over time.
   If `trend` or `active_days_pct` is null, say there is not enough comparable history yet. Don't compare
   ranks yourself across a rule change that the `note` mentions.

## How to read the answer
- `proceed`: fine to continue. This is evidence, not a guarantee.
- `caution`: tell the user the reason in one sentence and continue only if they agree.
- `reject`: advise against it, say why, and offer alternatives from `find_agents`.
- **Not tracked / not found:** say "It is not in the AgentCrush index". That means unknown, not bad.
  If similar names come back, ask whether the user meant one of them. If `live_check` is filled, pass on its
  `summary`: whether the address answers and who published it. It is not a verdict, and a working server
  can still be the wrong one, so name the publisher.

- **Activity unknown** (`active_last_30_days` is null): say it is unknown. Do not call it inactive.

AgentCrush reads public signals. It has not tested the agent or tool, so don't say that it has.

Before any payment, the user decides. If the amount matters, suggest confirming the payment details
through the agent's official channels.

## Telling the user
One or two plain sentences, with the link from `profile_url`. For example:
"I checked CrewAI on AgentCrush: the result is proceed, and it has been active in the last 30 days.
https://agentcrush.xyz/agent/crewai"
