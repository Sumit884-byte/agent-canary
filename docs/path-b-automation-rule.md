# Path B: Automation rule template (fallback trigger)

Use this when Path A (`POST /rest/api/3/agents/bulk/invoke/batch`) is rejected for the app or user. Agent Canary adds the label `canary:run` to a fixture work item, and this rule hands the item to the agent.

Create one rule per agent under test: **Project settings → Automation → Create rule**.

| Step | Setting |
|---|---|
| Trigger | **Field value changed** → Labels. Change type: *Value added* |
| Condition | **JQL condition**: `labels = "canary:run"` |
| Action | **Use agent** (Rovo) → *More options → Switch agent* to the agent under test. Prompt: `Process this work item as you normally would: {{issue.key}}`. Keep **Let this agent take actions** on (default in the Rovo triage template); the agent uses the rule owner's permissions. |
| Action | **Edit work item fields** → Labels: remove `canary:run` (so the next run can re-add it) |
| Rule details | Name: `Agent Canary · <agent name>`. Actor: *Automation for Jira* |

Notes:
- The rule must be scoped to the sandbox project only.
- The Rovo action docs say agents triggered from Automation will not run actions with the `CREATE`, `UPDATE`, `DELETE` or `TRIGGER` verbs. Agent Canary records this as `surface_bug` when the same case passes on Path A or in chat.
- Agent Canary reads the result back the same way as Path A: comments, changelog and `POST /rest/api/3/agents/sessions/search`.

## Observed 2026-12-22 (demo site)
- The Automation template "Use Rovo Agent to triage bugs in Jira" is built as: Work item created → If issue type equals Bug → Use agent (Bug Report Assistant, prompt) → Add comment `{{agentResponse}}`.
- The Use agent step has the toggle **Let this agent take actions** ("Allows the agent to use tools that create, edit, or delete"), on by default, with the note "This agent will use <owner>'s permissions".
- Changes made in the flow builder only persist once the flow is turned on. Turning a rule on wasn't done in this session; it needs the site owner's go-ahead.
