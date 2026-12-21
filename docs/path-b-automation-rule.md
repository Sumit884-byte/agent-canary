# Path B: Automation trigger (unattended runs)

Turn on **Trigger through Automation (unattended)** on a suite. Agent Canary then creates each fixture with the extra label `canary:run` and does not call bulk invoke. An Automation rule in the sandbox project hands the new work item to the agent. Rovo does not ask anyone to confirm actions taken this way, so scheduled runs complete without a person.

Create one rule per agent under test: **Project settings → Automation → Create rule** (or start from the template "Use Rovo Agent to triage bugs in Jira").

| Step | Setting |
|---|---|
| Trigger | **Work item created** |
| Condition | **JQL condition**: `labels = "canary:run"` |
| Action | **Use agent** (Rovo) → *More options → Switch agent* to the agent under test. Prompt: `Process this work item as you normally would: {{issue.key}}`. Keep **Let this agent take actions** on. The agent uses the rule owner's permissions. |
| Rule details | Name: `Agent Canary · <agent name>`. Scope: the sandbox project only. |

Delete the template's "Add comment `{{agentResponse}}`" step if present. Otherwise every fixture gets an extra comment, and that breaks `comment_count` checks.

How results are read: the same changelog and comment read-back as Path A. Automation leaves no `AgentSession` changelog entry, so in this mode "no session" means *the agent changed nothing before the time limit* (the rule didn't fire, or the agent did nothing).

## Verified 2026-12-22 (demo site one-atlas-h4f3i)
- The rule was set up as: Work item created → issue type equals Bug → Use agent (Bug Triage Bot, take actions on). The comment step was deleted.
- The rule was turned on and Bug **CANARY-19** was created. With no one confirming, the agent set priority High, added labels `triaged` and `browser-specific`, and posted a triage comment.
- The rule was then turned off again.
- Changes in the flow builder only persist once the flow is turned on.
- **Full suite run in automation mode, end to end:** the rule was changed to the JQL condition `labels = "canary:run"` and turned on. Running the demo suite with **Trigger through Automation** created CANARY-20/21/22. The agent triaged all three with no confirmation, and run `74c5e22d` **passed 3/3**. The rule was then turned off again.
- The rule can also be managed with the Automation REST API (`GET/PUT https://api.atlassian.com/automation/public/jira/{cloudId}/rest/v1/rule/{uuid}`, and `PUT …/state` with `{"value":"ENABLED"}` to turn it on or off).
