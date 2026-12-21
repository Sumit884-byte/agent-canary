# Marketplace listing: Agent Canary

**App name:** Agent Canary
**Tagline (≤ 80 chars):** Regression tests for Rovo agents, checked against real Jira state
**Category:** Testing & QA · Admin tools · AI
**Hosting:** Forge, Runs on Atlassian (no data leaves Atlassian)
**Pricing:** Free

## Summary (≤ 250 chars)
Catch it when a Rovo agent quietly breaks. Agent Canary runs your agents on fixture work items, checks the real Jira result (fields, labels, comments, changelog), and files a bug for the owner when behaviour regresses.

## Highlights

### Test agents on real Jira data
Write cases as a fixture work item plus checks, for example "priority is High", "label triaged added", "a comment starts with Triage:", "status unchanged". Agent Canary creates the fixtures, triggers your agent and reads Jira back. It never grades the agent's wording.

### Know when an agent stops working
The first green run becomes the baseline. When a case that used to pass fails, Agent Canary marks the run as regressed and files a Jira bug assigned to the agent's owner, with an expected / baseline / now table. Repeat regressions comment on the open bug instead of filing duplicates.

### Health for every agent
One page shows last run, pass rate, regressions and overdue daily suites for all your agents. Ask Canary Coach in Rovo Chat to draft cases, explain a run, or write a knowledge-gap stub page in Confluence. MCP tools let IDE agents run suites too.

## More details
- Failure classes tell you *why* a case failed: fixture not created, trigger failed, no agent session, waiting for confirmation, or wrong result.
- Daily schedules run as the person who turned them on.
- Agent Canary calls no LLM. Agent runs use your site's Rovo credits.
- Data is stored in Forge SQL inside your Atlassian site.

## Requirements
- Jira Cloud with Rovo.
- A Rovo agent with the Work items surface enabled.
- A sandbox project for fixtures. Confluence is optional, for knowledge-gap pages.

## Screenshots (to capture)
1. Agent health with one regressed suite.
2. Run detail: failed check table (priority expected High, actual Medium) and the regression bug link.
3. The filed regression bug with its expected / baseline / now table.
4. Canary Coach explaining a run in Rovo Chat.
5. Suite page: cases, Run now, Run daily.

## Listing caveats to state
- With the direct trigger, Rovo asks a person to confirm agent write actions. Runs report `waiting for confirmation` when nobody confirms. For unattended runs, turn on "Trigger through Automation" and add the Automation rule described in the setup guide.
- Uses Jira's experimental agent invoke API.
