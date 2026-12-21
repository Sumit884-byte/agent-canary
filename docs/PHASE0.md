# Phase 0: risk findings

Status key: ✅ verified · 🟡 verified in docs, untested on a site · ⛔ blocked

## Path A: bulk agent invoke 🟡
Source: Atlassian's Jira Cloud v3 OpenAPI spec (`swagger-v3.v3.json`), fetched 2026-12-17.

| Endpoint | Purpose | Flag | OAuth scope (classic) |
|---|---|---|---|
| `POST /rest/api/3/agents/bulk/invoke/batch` | 1–50 `{agentId, issueId, requestId, userPrompt?}` plus `clientMutationId` (UUID) | `x-experimental` | `write:jira-work` |
| `POST /rest/api/3/agents/bulk/invoke/uniform` | 1 agent on 1–50 issues | `x-experimental` | `write:jira-work` |
| `POST /rest/api/3/agents/sessions/search` | Session summaries for 1–20 work items: `state` (e.g. `WORKING`, `INPUT_REQUIRED`), `startedAt`, `lastStateChangeAt`, `conversationId` | `x-experimental` | `read:jira-work` |

- The response is session-start only: each result is `STARTED`, `ALREADY_STARTED`, `FAILED`, `RATE_LIMITED` or `IN_DOUBT`. Item errors arrive inside HTTP 200 responses. They include `AGENT_NOT_ASSIGNABLE` (the agent's Work item surface toggle is off), `AGENT_NOT_FOUND` and `CONCURRENCY_SATURATED`.
- `success: true` only means at least one item started, so check every item.
- Permissions: the global Bulk change permission, plus Browse on the projects.
- Connect scope is `INACCESSIBLE`. The spec doesn't say whether Forge can call these asApp or asUser. **This must be tested on a site** with the probe page.
- `sessions/search` gives the runner a done-signal (session state), in addition to the changelog.

## Path B: Automation fallback 🟡
Template: [path-b-automation-rule.md](path-b-automation-rule.md). Rules are created manually per agent. The probe triggers Path B by adding the `canary:run` label.

## Forge modules 🟡
`manifest.yml` validates against the JSON schema bundled with `@forge/cli` 14.2.0. It contains `jira:globalPage` (UI Kit), `rovo:agent` with 2 actions, `rovo:mcp` with 4 tools, `scheduledTrigger` (day), two `consumer`s, `sql` (mysql), and an install/upgrade trigger.
- `rovo:mcp` is Preview. External clients use `https://mcp.atlassian.com/forge/<appId>` with OAuth 2.1, and a site admin must enable external MCP access. From **2027-01-05**, apps with `rovo:mcp` must also define `app.rovo`. That date is after submission but before judging ends, so add it before the Marketplace listing.
- Time limits (Invocation limits page): 25 s for UI resolvers; 55 s by default for consumer and scheduled-trigger functions, extendable with `timeoutSeconds` to 900 s.
- Teamwork Graph: asUser only (`api.asUser().requestTeamworkGraph()`), scope `read:graph:jira`. Scheduled triggers have no user, so the nightly run **cannot** call Teamwork Graph. Plan: resolve owners when a suite is saved, or when a user opens a failing run, and cache the result. Nightly bug assignment falls back to the component lead.

## Blocked on the developer ⛔
1. Forge CLI is not logged in, and its first-run prompts need a real terminal. Run `npx forge login`, then `npx forge register`.
2. Dev site: confirm Rovo and Agents in Jira are on, and create a Studio agent with the **Work item** surface toggle on.
3. JRACLOUD-99042 reproduction needs the site: a workflow-transition Automation rule using the agent, compared with the same request from Rovo Chat.

## Site checks: sumit0.atlassian.net (2026-12-21, as the signed-in admin in a browser)
- ✅ Jira admin; Bulk change permission granted (needed for Path A).
- ✅ Sandbox project `CANARY` (id 10001, company-managed Kanban) created, with test item `CANARY-1`. Issue types include `Bug`, for regression bugs.
- ❌ Rovo is not on: it isn't in the site's app list, and `/rovo` is a dead link.
- ❌ `POST /rest/api/3/agents/sessions/search` returns **404**. Likely cause: Rovo / Agents in Jira not enabled yet, or the experimental endpoint hasn't rolled out to this site. Re-test once Rovo is on.

## Site checks: sumit-canary.atlassian.net (2026-12-21), the current dev site
sumit0 can't get Rovo: activating it fails with "RelatedEntitlements are in multiple different invoice groups", which only Atlassian support can fix. So the dev site moved to sumit-canary.
- ✅ Forge app registered (`5c71164d-cbc3-43ef-8673-49f1744755f1`), deployed to development and installed in Jira and Confluence. Eligible for **Runs on Atlassian**.
- ✅ Forge SQL migrations v001–v005 applied.
- ✅ **Read-back works from Forge asApp**: issue, status, labels, comments and changelog for `CANARY-1`.
- 🟡 **Path A from Forge asApp is accepted (no 401/403)**, but returns `500 {"errorMessages":["Rovo workspace ARI not available"]}`. Rovo is entitled (the "Rovo: Free" plan, and the admin page says "Rovo features are available for all apps"), but no Rovo workspace has been provisioned. Rovo Chat redirects to the marketing page, and the Studio agents page is empty.
- ❌ `POST /rest/api/3/agents/sessions/search` → 404, even for a real work item. Don't depend on it: completion is detected from comments and the changelog.
- ⚠ `read:graph:jira` is a **restricted scope** for this app ("not allowed for app"); deploying with it fails. It's removed for now. The Teamwork Graph bonus needs Atlassian to allowlist the app; until then, owner lookup falls back to the component lead or page owner.
- Bug fixed: `"type": "module"` in package.json broke Forge's webpack interop (`out_namespaceObject is not a constructor` at `new Queue`).

## Rovo working: Forge demo site one-atlas-h4f3i.atlassian.net (2026-12-22)
sumit-canary never got a Rovo workspace. Switching its Rovo plan to Standard Beta ($0) didn't help, and the Teamwork Collection trial errored. Free developer sites don't get Rovo; other Codegeist entrants report the same on the developer community forum. Fix: `forge site provision`, which creates a demo site with enterprise Jira, Confluence, JSM and Rovo, valid until 2027-03-21.

- App installed (development env) in Jira and Confluence. Project CANARY (id 10201). Fixtures CANARY-1 (66400) and CANARY-2 (66401).
- Studio agent **Bug Triage Bot**, id `9ee39fd6-2ffe-4fa8-acc1-3391125699ef`. Tools: Comment on work item, Update labels, Update priority, Update work item. Surfaces: Work items on. Published v1.
- ✅ **Path A asUser (browser session):** `200 success:true, result STARTED, conversationId`. The changelog gets an `AgentSession` entry: "session <conversationId> started".
- ✅ **Path A asUser from a Forge resolver:** `STARTED`. Same body shape as the OpenAPI spec.
- ❌ **Path A asApp from Forge:** `200 success:false`, result `FAILED`, error `{type: SESSION_NOT_STARTED, statusCode: 500}`. So the trigger must run as a user. Scheduled runs need `api.asUser(accountId)` with offline impersonation, or Path B.
- ⚠️ **Write actions wait for a human.** The session goes to "Needs input" and shows the planned tool calls with "Confirm selected". Nothing changes in Jira until someone confirms. Unconfirmed runs have to be reported as their own failure class ("waiting for confirmation"), not as a pass or fail. This needs a workaround or must be documented for unattended runs.
- ✅ **Deterministic read-back after confirming:** priority Critical→High, labels `+browser-specific +triaged`, and a comment starting "Triage:". All appear in the changelog, which the runner's assertions can check.
- ❌ `POST /agents/sessions/search` still returns 404 on this site, so session state can't be polled. Use the changelog `AgentSession` entry plus the field changes instead.
