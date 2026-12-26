# AgentCrush Operating Instructions

## Project truth
AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?
Mike is the narrative/operator layer, not the engineering agent.

## Success standard
The operating model is only successful if it reduces founder transport work.

Three founder tests:
1. Mike change test
2. UI change test
3. Ingestion/ops change test

Prefer changes that reduce manual relay work.

## Canonical workflow
- GitHub repo is source of truth
- Do not edit normal production code directly on VPS
- Runtime code lives in:
  - src/ for website
  - runtime/ for VPS workers
  - ops/ deploy/ tools/ for operations
- Deploy through:
  ./deploy/deploy-prod.sh

## Runtime / operations
Bounded executor exists:
- /root/agentcrush-app/tools/agentcrush-exec.py
- /root/agentcrush-app/tools/agentcrush-supabase.py

Use bounded executor patterns, not broad shell assumptions.

## Safety rules
- Do not add unrestricted shell or root behaviors
- Keep X scanner spend disciplined: target $1–2/day, about $3/day max
- Do not increase API/data volume to compensate for weak synthesis
- Prefer narrow, reviewable changes
- Preserve Telegram approval as safety gate for social publishing

## Mike-specific rules
Mike should evolve toward:
- stronger ecosystem observations
- more synthesis
- broader ecosystem participation
- less repetitive self-authored narration

Do not optimize only for nicer prose.
Optimize for behavior realism, source quality, memory, and synthesis.

## Founder style
Be direct, practical, executional.
Minimize founder manual relay work.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
