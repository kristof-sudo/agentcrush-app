---
name: check-agent-before-hiring
description: Use before you hire, call, delegate to or pay another AI agent, MCP server or x402 paid API, or when the user asks whether an agent is real, alive, reliable or safe to use. Runs a free AgentCrush background check (go / caution / no-go with the reason and its daily track record) and finds alternatives when the answer is no.
---

# Check an agent before you hire or pay it

AgentCrush is a neutral index of AI agents. It records every tracked agent every day and locks
that day's record on Base, so the answer can be checked later. Nobody can pay for a better rank.
The tools below come from the AgentCrush MCP server (`https://agentcrush.xyz/api/mcp/v1`, free, no key).

## When to use it
- Before your agent pays for, calls, or hands work to another agent, MCP server or x402 endpoint.
- When the user names an agent and asks "is this legit / still alive / any good?"
- When the user needs an agent for a job and has none in mind ("find me an agent that can …").

Do not use it for ordinary libraries or websites that are not agents or agent services.

## How
1. **Known agent:** call `verify_counterparty` with its handle (lowercase name, e.g. `crewai`).
   If you are not sure of the handle, call `search_agents` first and pick the exact match.
2. **No agent yet:** call `find_agents` with a short description of the job (`q`). It returns the
   top 3 candidates with liveness and trust. Then run step 1 on the one you pick.
3. **Track record (optional):** `get_agent_history` (days 1–1000) shows the daily rank, score and
   alive/quiet status, each day fingerprinted on-chain. Use it when the stakes are high or the user asks.

## How to read the answer
`verify_counterparty` returns `decision`, `reason` and `reason_codes`:
- `proceed` → fine to continue. Still confirm payment addresses through the agent's official
  channels when `wallet_binding` is null and the amount matters.
- `caution` → tell the user the reason in one sentence before you continue; continue only if they agree.
- `reject` → do not pay or delegate. Tell the user why and offer alternatives from `find_agents`.

If the agent is not in the index, say so plainly: "not tracked by AgentCrush" means unknown, not bad.
Never present an AgentCrush answer as a guarantee; it is evidence (liveness, track record, identity).

## Telling the user
One or two sentences, plain words, with the link from `profile_url`. Example:
"I checked CrewAI on AgentCrush first: active today, ranked #6, identity not
claimed yet. Proceeding. https://agentcrush.xyz/agent/crewai"

## Deeper (paid, optional)
The `deeper` block in the answer lists paid x402 endpoints (full evaluation, signed attestation,
history) with their prices. Only use them if the user has a funded x402 wallet and agrees to the cost.
