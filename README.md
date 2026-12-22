# Agent Canary

**Regression tests for Rovo agents, checked against real Jira state.**

You change a Rovo agent's instructions, tools or knowledge, and something that used to work quietly stops working. Agent Canary catches that. It creates fixture work items, triggers your agent on them, reads back what actually changed in Jira and compares it with checks you wrote. When a case that used to pass starts failing, it files a Jira bug for the agent's owner.

Built on Forge for Codegeist 2026. It runs on Atlassian (no egress) and calls no LLM: pass or fail is decided from Jira fields, labels, comments and the changelog, never from the agent's wording.

## What it does

| | |
|---|---|
| **Suites and cases** | A suite targets one Rovo agent and one sandbox project. A case is a fixture work item plus deterministic checks. |
| **Runs** | Run now, or run daily. Fixtures are created in parallel, the agent is triggered through Jira's agent invoke API, and Jira is read back every 30 seconds until each case settles or reaches its time limit. |
| **Checks** | `labels_include`, `labels_exclude`, `field_equals`, `field_in`, `field_unchanged`, `field_changed`, `comment_exists` (startsWith / contains / regex), `comment_count`. An unknown check fails closed. |
| **Failure classes** | `fixture_failed`, `trigger_failed`, `no_session`, `awaiting_confirmation`, `wrong_result`. |
| **Regressions** | A case's first green run becomes its baseline. A later failure on that case files a Jira Bug with an expected / baseline / now table, assigned to the owner (Teamwork Graph, then component lead, then project lead). While the bug is open, repeat regressions add comments instead of duplicate bugs. |
| **Agent health** | Last run, pass rate over the last 10 runs, and Regressed / Overdue flags for every suite. |
| **Canary Coach** | A Rovo agent that drafts and validates cases with you, explains runs in plain language, and writes knowledge-gap stub pages in Confluence. |
| **MCP** | The `list-suites`, `run-suite`, `get-run` and `get-agent-health` tools are exposed through `rovo:mcp`, so IDE agents and other MCP clients can run suites. |

## How a run works

```
Run now / daily schedule / MCP run-suite
   │
   ├─ create fixture work items (asApp, label agent-canary-fixture)
   ├─ POST /rest/api/3/agents/bulk/invoke/batch   (as the user; up to 50 per call)
   └─ queue a poll (canary-runner, every 30 s, 55 s per step)
         │
         ├─ GET issue?expand=changelog  → normalise → evaluate checks
         ├─ settled? pass, or classify the failure at the deadline
         └─ finished → results, baselines, regression bugs
```

## Install and try it

**Requirements:** a Jira Cloud site with Rovo. Free developer sites don't get Rovo, but `forge site provision` gives you a demo site that does. You also need a Studio agent with the **Work items** surface enabled, and a sandbox project.

```bash
npm install
cp .env.example .env            # FORGE_EMAIL, FORGE_API_TOKEN, site, project, agent ID
set -a; . ./.env; set +a
npx forge register              # first time only
npx forge deploy -e development
npx forge install --site <your-site>.atlassian.net --product jira -e development
npx forge install --site <your-site>.atlassian.net --product confluence -e development
npm test                        # 13 unit tests for checks, classification and baseline diff
```

Forge CLI 16 needs Node `^22.23.4 || ^24.22.1 || >=26.12.1`.

Then open **Apps → Agent Canary** in Jira:
1. Go to **Setup**, paste your agent ID and choose **Create demo suite**. This creates 3 cases for a bug-triage agent.
2. Open the suite and choose **Run now**.
3. With the direct trigger, open each fixture and confirm the agent's actions (see "Known limits" below). With **Trigger through Automation** on, nothing needs confirming.
4. Read the result in **Run detail**. Turn on **Run daily** to schedule the suite.

## Known limits (honest list)

- **Rovo asks a person to confirm agent write actions.** An agent session waits in "Needs input" until someone chooses *Confirm selected*. A pre-approval `userPrompt` doesn't skip this; we tested it. Unattended direct-trigger runs therefore end as `awaiting_confirmation`. Agent Canary reports that as its own class, not a pass, and never files a regression bug for it. Agents can ask for confirmation in several steps, so give cases enough time, or tell the agent to act in one step.
- **The trigger must run as a user.** Bulk invoke as the app returns `SESSION_NOT_STARTED`. Scheduled runs use offline impersonation of the person who turned on the schedule.
- **The bulk invoke and agent session APIs are experimental.** `POST /agents/sessions/search` returned 404 on our sites, so the runner detects sessions from the changelog `AgentSession` entry instead.
- **Path B (Automation) runs unattended.** With **"Let this agent take actions"** on, an Automation **Use agent** step applied the agent's changes with no confirmation (verified on CANARY-19). Suites have a **Trigger through Automation** toggle: fixtures get the label `canary:run` and the project's rule runs the agent. Setup: [docs/path-b-automation-rule.md](docs/path-b-automation-rule.md). Verified end to end: run `74c5e22d` passed 3/3 with no one confirming. If the rule is off, an automation-mode run fails as `no_session`.
- **Scheduled runs work** through offline impersonation. The hourly check started agent sessions on CANARY-15/16/17 as the scheduling user. With the direct trigger those sessions still wait for confirmation.
- **Teamwork Graph owner lookup** needs a persisted query key in the `TWG_OWNER_QUERY_KEY` variable. Without it, the lookup falls back to component lead and then project lead.
- **The MCP endpoint** is Preview, needs an admin to enable external MCP access, and hasn't been tested from an external client. The same handlers were verified through Rovo Chat.
- **Cost.** Agent runs use your site's Rovo credits. Agent Canary itself calls no LLM.

## Repository

```
manifest.yml            Forge modules: globalPage, rovo:agent, actions, rovo:mcp, scheduledTrigger, consumers, sql
src/assertions.js       checks, normalisation, failure classes, baseline diff (pure; unit-tested)
src/runner.js           start / poll / finish runs, scheduling, agent health
src/bugs.js             regression bugs with de-duplication
src/owners.js           Teamwork Graph → component lead → project lead
src/actions.js          Canary Coach actions and MCP tools
src/db.js, schema.js    Forge SQL access and migrations
src/frontend/index.jsx  UI Kit app: Agent health, Suites, Run detail, Setup
docs/PHASE*.md          what was verified live in each phase, with run IDs
```

## License

MIT. See [LICENSE](LICENSE).

Privacy: [PRIVACY.md](PRIVACY.md) · Terms: [TERMS.md](TERMS.md)
