# Phase 3: Canary Coach, MCP tools, owner lookup, knowledge-gap stubs

## Canary Coach (rovo:agent, prompts/coach.md)
Rovo's own model talks to the user. The app's actions are deterministic and call no LLM.
- `draft-test-cases` (CREATE):
  1. Call it without `casesJson`: it returns the allowed check types and an example.
  2. With `confirmed=false`: it validates the drafted cases on the server.
  3. With `confirmed=true`: it saves them to an existing suite, or to a new suite if `agent` and `project` are given.
- `explain-run` (GET): run status, the regressions, and for each failing case the failure class with a plain explanation and a table of failed checks (expected vs actual).
- `create-knowledge-stub` (CREATE): creates a Confluence page (v2 `POST /wiki/api/v2/pages`, scope `write:page:confluence`) that lists the checks the agent got wrong, for the owner to complete. It's published (`status: current`), not a draft, because an app-authored draft is visible only to the app.
- The agent can also use `list-suites`, `run-suite`, `get-run` and `get-agent-health`.

## MCP (rovo:mcp, Preview)
- Tools: `list-suites`, `run-suite` (runs as the calling user through offline impersonation), `get-run`, `get-agent-health`.
- Endpoint: `https://mcp.atlassian.com/forge/<appId>`. It uses OAuth 2.1, and an admin has to enable external MCP access.
- `app.rovo` metadata has been added; it becomes mandatory on 2027-01-05.
- The handlers are the same functions the Coach uses, and those were verified through Rovo Chat. **No external MCP client has been tested.**

## Owner lookup (src/owners.js)
Order: Teamwork Graph (asUser only, Preview) → component lead → project lead.
- Teamwork Graph needs a persisted Cypher query registered in the TWG Query Builder. Its key goes in the Forge variable `TWG_OWNER_QUERY_KEY`.
- Without that key, or in a scheduled run (no user context), or when the result is empty (a missing scope also returns empty), the lookup falls through to the next option.
- Scopes `read:graph:project:jira` and `read:graph:user:atlassian` are declared, and the deploy accepted them.
- **The Teamwork Graph path has not been exercised live**, because no query key is registered. The project-lead fallback was verified: CANARY-10 was assigned to the project lead.

## Live verification (2026-12-22, one-atlas-h4f3i)
- In Rovo Chat, "@Canary Coach explain Agent Canary run 92dc2879…": Coach called explain-run. It reported the regression (Chrome checkout: priority expected High, actual Medium) and the other failures, suggested a fix to the priority rule, and offered a knowledge-gap page.
- "…create a knowledge-gap page … in Confluence space ENGS": Rovo asked for confirmation, then the action created page 2949121, "Knowledge gap (stub): Bug Triage Bot · regression (2026-12-21, 92dc2879)".
- "list my Agent Canary suites and show agent health": list-suites and get-agent-health returned 1 suite, regressed, 0/3, 0% pass rate.

## Fix verified (run d034d862)
Restored the agent's rule (Studio v5, plus "Do all three in a single step") and ran the suite again: **3/3 passed**. Each agent session asked for confirmation once, instead of in several steps.
