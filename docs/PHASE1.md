# Phase 1: runner and assertions

## How a run works
1. `startRun` runs in the resolver, with user context. It creates one fixture work item per case (asApp, labelled `agent-canary-fixture`). It then triggers the agent through Path A **asUser**, batching up to 50 invocations per call; asApp returns `SESSION_NOT_STARTED`. Finally it pushes a poll event to the `canary-runner` queue with a 30s delay. The limit is 20 cases per run, so the call stays inside the 25s resolver limit.
2. `runnerStep` is the queue consumer, with a 55s limit. It reads each waiting fixture back asApp, normalises the Jira state and classifies every case. It re-queues itself every 30s until each case is settled or past its `timeout_s`.
3. When every case has settled, results go into `results`. The first green result for a case becomes its `baselines` row. Later runs are compared with that baseline, and a case that has flipped from pass to fail is marked as a regression.

## Assertions (src/assertions.js, pure, 13 unit tests: `npm test`)
- Types: `labels_include`, `labels_exclude`, `field_equals`, `field_in`, `field_unchanged`, `field_changed`, `comment_exists` (startsWith / contains / regex), `comment_count`.
- An unknown assertion type fails closed.
- Only changes made after the trigger count.
- A case passes only when every assertion holds **and** the agent changed something in Jira.

## Failure classes
| Class | Meaning |
|---|---|
| `fixture_failed` | The fixture work item couldn't be created. |
| `trigger_failed` | Bulk invoke didn't return STARTED. |
| `no_session` | No `AgentSession` changelog entry appeared before the deadline. |
| `awaiting_confirmation` | A session started, but the agent changed nothing before the deadline. Usually this means its write actions are waiting for someone to click "Confirm selected". |
| `wrong_result` | The agent changed Jira, but one or more assertions failed. |

## Acceptance run (2026-12-22, one-atlas-h4f3i, suite "Bug Triage Bot · regression")
Run `7a42146b`, 3 cases, final status `failed` (2/3 passed):
- CANARY-4 (Chrome checkout): ✅ pass. Agent actions confirmed by a human.
- CANARY-3 (footer typo): ✅ pass. Confirmed. The agent set Medium and added `triaged` without `browser-specific`, as expected.
- CANARY-5 (Safari login): ❌ `awaiting_confirmation`. Left unconfirmed on purpose. The diff shows labels `[agent-canary-fixture]` vs expected `triaged, browser-specific`, priority `Critical` vs expected `High`, and 0 new comments.
Baselines were stored for the two passing cases.

## Known limits
- Agent write actions need a person to confirm them, so unattended runs report `awaiting_confirmation`. Not yet tested: whether a `userPrompt` or an agent or tool setting removes that step.
- Scheduled runs have no user context. They need offline impersonation, `asUser(accountId)`, or Path B. This is for Phase 2.
