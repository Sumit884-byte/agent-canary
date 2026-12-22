# Agent Canary privacy policy

Agent Canary is a Forge app that runs on Atlassian. It has no servers of its own and sends no data outside Atlassian.

**What it stores (in Forge SQL, hosted by Atlassian, inside your site's installation):**
- Test suites, cases, runs, results and baselines that you create.
- For suites scheduled to run daily, the Atlassian account ID of the user the suite runs as.
- Jira work item keys of fixtures and bugs it created.

**What it reads:** Jira work items, comments and changelogs of the fixtures it created; agent and project details needed to run a suite and assign a bug; Confluence, only to write a knowledge-gap page when you ask Canary Coach to.

**What it does not do:** it does not call any external service or LLM, sell data, or track users.

**Removal:** uninstalling the app removes its Forge SQL data. Fixture work items and bugs it created remain in your Jira project until you delete them.

**Contact:** open an issue at https://github.com/Sumit884-byte/agent-canary/issues
