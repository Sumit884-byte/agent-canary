# Devpost submission: Agent Canary

**Tagline:** Regression tests for Rovo agents, checked against real Jira state.

## Inspiration
Teams are handing real work to Rovo agents: triage, routing, writing. An agent is a prompt plus tools plus knowledge, and any of those can change under you. Someone edits the instructions, a tool is swapped, a knowledge source moves, and the agent that set the right priority last week now sets the wrong one. Nobody notices until a customer does. Software has had regression tests for decades. Agents had nothing.

## What it does
Agent Canary is a Forge app for Jira that runs regression suites against Rovo agents:
1. **You write cases:** a fixture work item plus deterministic checks, such as "priority is High", "label `triaged` added", "a comment starts with `Triage:`", "status unchanged". Canary Coach, a Rovo agent, can draft and validate them with you.
2. **It runs them:** it creates the fixtures, triggers your agent through Jira's agent invoke API, and reads Jira back every 30 seconds.
3. **It judges from Jira state only:** fields, labels, comments and the changelog. It never parses the agent's prose and never calls an LLM.
4. **It tells you why a case failed:** fixture not created, trigger failed, no agent session, waiting for confirmation, or wrong result, with an expected vs actual table.
5. **It catches regressions:** the first green run becomes the baseline. When a passing case starts failing, it files a Jira bug for the agent's owner (Teamwork Graph, then component lead, then project lead) and de-duplicates repeats.
6. **It shows agent health:** last run, pass rate, regressed and overdue flags. Suites can run daily, and MCP tools let IDE agents run them.

## How we built it
- **Forge, Runs on Atlassian:** jira:globalPage (UI Kit), rovo:agent with actions, rovo:mcp, scheduledTrigger, async event consumers, Forge SQL.
- **Trigger:** `POST /rest/api/3/agents/bulk/invoke/batch`, verified against the Jira v3 OpenAPI spec.
- **Polling:** a queue consumer re-queues itself every 30 seconds, so every step stays inside Forge's 25s and 55s limits.
- **Scheduled runs** use offline user impersonation (`allowImpersonation` scopes), because the agent API only starts sessions for users.
- **Checks** are a pure module with unit tests, run on fixtures shaped like real Jira read-backs.

## Challenges we ran into
- **Getting Rovo at all.** Free developer sites don't get Rovo, and a $0 Rovo plan on a trial site never set up a workspace. A Forge demo site (`forge site provision`) did.
- **The agent API only works as a user.** Invoking as the app returns `SESSION_NOT_STARTED`, so we redesigned around user context and impersonation.
- **Rovo asks a person to confirm agent write actions.** A pre-approval prompt doesn't skip it. Rather than hide this, we made it a first-class failure class (`awaiting_confirmation`) that never files a bug. Then we found the unattended route: an Automation rule's **Use agent** step with "Let this agent take actions" on applies changes with no confirmation. Suites can now trigger that way.
- **The agent session search API returned 404**, so the runner detects sessions from the `AgentSession` changelog entry.

## Accomplishments we're proud of
In a real end-to-end run, we changed the agent's instructions in Studio to "Medium for every report". Agent Canary flagged the Chrome-checkout case as a regression (expected High, actual Medium) and filed bug CANARY-10, assigned to the project lead, with the diff table. Canary Coach then explained the run in Rovo Chat and wrote a knowledge-gap page to Confluence. After the instructions were restored, the suite went green again.

## What we learned
Agents need the same discipline as code: fixtures, expected state and baselines. Judging by Jira state instead of prose makes results deterministic and cheap, with zero LLM cost from the testing app.

## What's next
- Create the Automation rule for a suite automatically, instead of asking the admin to set it up.
- Teamwork Graph owner lookup with a registered persisted query.
- Fixture clean-up, more check types (links, sub-tasks), and Confluence-surface agents.

## Built with
Forge · Rovo agents · rovo:mcp · Jira REST v3 · Forge SQL · Forge events · UI Kit · Confluence REST v2 · Teamwork Graph

## Try it
See README.md → "Install and try it".
