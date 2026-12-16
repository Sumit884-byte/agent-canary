# Path B: Automation rule template (fallback trigger)

Use this when Path A (`POST /rest/api/3/agents/bulk/invoke/batch`) is rejected for the app or user. Agent Canary adds the label `canary:run` to a fixture work item, and this rule hands the item to the agent.

Create one rule per agent under test: **Project settings → Automation → Create rule**.

| Step | Setting |
|---|---|
| Trigger | **Field value changed** → Labels. Change type: *Value added* |
| Condition | **JQL condition**: `labels = "canary:run"` |
| Action | **Use agent** (Rovo) → pick the agent under test. Prompt: `Process this work item as you normally would.` |
| Action | **Edit work item fields** → Labels: remove `canary:run` (so the next run can re-add it) |
| Rule details | Name: `Agent Canary · <agent name>`. Actor: *Automation for Jira* |

Notes:
- The rule must be scoped to the sandbox project only.
- The Rovo action docs say agents triggered from Automation will not run actions with the `CREATE`, `UPDATE`, `DELETE` or `TRIGGER` verbs. Agent Canary records this as `surface_bug` when the same case passes on Path A or in chat.
- Agent Canary reads the result back the same way as Path A: comments, changelog and `POST /rest/api/3/agents/sessions/search`.
