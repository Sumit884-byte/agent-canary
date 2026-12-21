# Phase 2: UI, scheduling, regression bugs

## UI (jira:globalPage, UI Kit)
- **Agent health:** one row per suite. Shows last run status and result, pass rate over the last 10 runs, and Regressed / Overdue / Daily flags.
- **Suites:** create a suite (agent ID and sandbox project). In a suite you can edit cases (fixture JSON and checks JSON, validated on the server), reset a case's baseline, run now, turn on the daily schedule, and see run history.
- **Run detail:** status, cases still waiting (with time left), and for each case its failure class, a link to the fixture, and a table of failed checks (expected vs actual). Also shows links to any regression bugs filed, and a notice about the confirmation step when it applies.
- **Setup:** create the demo suite, and check database migration status.

## Scheduling
- `scheduledTrigger` runs every hour (`interval: hour`). `runDueSuites` starts each suite that has `schedule = 'daily'` and hasn't been started in 23h.
- Scheduled runs have no user context. The trigger uses offline impersonation, `api.asUser(run_as)`: the `read:jira-work` and `write:jira-work` scopes are declared in map form with `allowImpersonation: true`. `run_as` is the account ID of whoever turned the schedule on.
- A suite that is scheduled daily but hasn't run in 26h is flagged as overdue.
- Not yet observed: a scheduled run end to end, because the first hourly tick hadn't fired at the time of writing.

## Regression bugs
- A run's status is `regressed` when a case whose baseline passed now fails.
- For each regressed case, a Jira issue is filed in the suite's project: type Bug (Task if the project has no Bug type), label `agent-canary-regression`.
- The bug description includes a table of check / expected / baseline / now.
- It's assigned to the owner: Teamwork Graph (asUser only, needs a persisted query key), then the component lead, then the project lead. If the owner can't be assigned, the bug is filed unassigned.
- De-duplication: while a case's bug is still open, later regressions add a comment to it instead of filing another bug.

## Live verification (2026-12-22, run 92dc2879)
I changed the agent's instructions in Studio to "Set the priority to Medium for every report" (published as v4), ran the suite and confirmed the agent's actions.
- CANARY-8 (Chrome checkout, baseline pass): `wrong_result` + **regression**. Priority expected High, actual Medium. Bug **CANARY-10** was filed: type Bug, reporter Agent Canary, assigned to the project lead, with the diff table.
- CANARY-7 (Safari, no baseline): `wrong_result`, not counted as a regression. Expected High, actual Medium.
- CANARY-9 (footer typo): flagged too, but only because its second batch of agent actions was confirmed after the 240s deadline. Agents can ask for confirmation in several steps, so time limits have to allow for a person confirming each step.

## Findings
- A `userPrompt` that says actions are pre-approved does **not** skip confirmation (tested on CANARY-6). The session started and nothing changed.
- Forge SQL rejects bound parameters in `LIMIT`, so the value is inlined as a clamped integer.
- Forge CLI 16 is needed for `app.rovo`, and it requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`.
