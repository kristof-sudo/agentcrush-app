---
name: check-agent-before-hiring
description: Use when the user wants to hire, call, delegate to or pay another AI agent, or asks whether an AI agent is real, active, reliable or safe to use. Checks the agent with AgentCrush (proceed / caution / reject, with the reason and track record) and finds alternatives when the answer is no.
---

# Check an agent before you use or pay it

AgentCrush keeps a daily record of the AI agents it tracks. The tools below come from the AgentCrush
server that is installed with this skill. They are read-only and need no sign-in.

## When to use it
- The user is about to use, pay or hand work to another AI agent.
- The user names an agent and asks "is this legit / still active / any good?"
- The user needs an agent for a job and has none in mind.

Do not use it for people, companies, ordinary libraries or websites.

## How
1. **Known agent:** call `verify_counterparty` with its name (e.g. `crewai`).
2. **No agent yet:** call `find_agents` with one keyword for the job (`q`). Then check the one the user prefers.
3. **Choosing between agents:** call `compare_agents` with 2 to 5 names.
4. **Track record:** call `get_agent_history` when the stakes are high or the user asks how it has done over time.

## How to read the answer
- `proceed`: fine to continue. This is evidence, not a guarantee.
- `caution`: tell the user the reason in one sentence and continue only if they agree.
- `reject`: advise against it, say why, and offer alternatives from `find_agents`.
- **Not tracked / not found:** say "AgentCrush has no record of this agent". That means unknown, not bad.
  If similar names come back, ask whether the user meant one of them.

Before any payment, the user decides. If the amount matters, suggest confirming the payment details
through the agent's official channels.

## Telling the user
One or two plain sentences, with the link from `profile_url`. For example:
"I checked CrewAI on AgentCrush: it has been active in the last 30 days and the result is proceed.
https://agentcrush.xyz/agent/crewai"
