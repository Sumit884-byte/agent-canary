// Suite runner.
// 1. startRun (resolver / action, user context): create fixtures asApp, trigger the agent
//    via Path A asUser (asApp returns SESSION_NOT_STARTED, see docs/PHASE0.md), queue a poll.
// 2. pollRun (queue consumer, no user context): read Jira state back asApp, classify each case,
//    re-queue until every case is settled or past its deadline. Then write results and baselines.
import { Queue } from '@forge/events';
import { createIssue, getIssue, bulkInvoke } from './jira';
import { normalise, classify, diffBaseline, FAILURE } from './assertions';
import * as db from './db';
import { fileRegressionBugs } from './bugs';

const runnerQueue = new Queue({ key: 'canary-runner' });
const POLL_EVERY_S = 30;
const MAX_CASES_PER_RUN = 20; // keeps startRun inside the 25s resolver limit
const BATCH = 50; // bulk invoke accepts 1-50 invocations
export const AUTOMATION_LABEL = 'canary:run';

// Strip the raw fields blob before storing a snapshot.
const lean = ({ fields, ...rest }) => rest;

export async function startRun({ suiteId, trigger = 'manual', as = 'user' }) {
  const suite = await db.getSuite(suiteId);
  if (!suite) return { error: `suite ${suiteId} not found` };
  const cases = await db.listCases(suiteId);
  if (!cases.length) return { error: 'suite has no cases' };
  if (cases.length > MAX_CASES_PER_RUN) return { error: `suite has ${cases.length} cases; the limit per run is ${MAX_CASES_PER_RUN}` };

  const runId = await db.createRun(suiteId, trigger);
  const since = new Date(Date.now() - 5000).toISOString();
  const mode = suite.trigger_mode === 'automation' ? 'automation' : 'invoke';

  // Fixtures in parallel, asApp. In automation mode the canary:run label is what the
  // project's Automation rule ("Use agent", take actions on) reacts to.
  const fixtures = await Promise.all(cases.map(async (c) => {
    const fx = mode === 'automation' ? { ...c.fixture, labels: [...(c.fixture.labels || []), AUTOMATION_LABEL] } : c.fixture;
    const r = await createIssue('app', suite.owner_project, fx);
    if (!r.ok) return { c, error: r };
    const got = await getIssue('app', r.body.key);
    return { c, key: r.body.key, id: r.body.id, base: got.ok ? lean(normalise(got.body, { since })) : null };
  }));

  for (const f of fixtures.filter((x) => x.error)) {
    await db.putRunCase({ runId, caseId: f.c.id, state: 'done', deadlineMs: Date.now(), invoke: f.error });
    await db.putResult(runId, f.c.id, { pass: false, failureClass: FAILURE.FIXTURE_FAILED, actual: f.error });
  }

  const ok = fixtures.filter((x) => !x.error);
  if (mode === 'automation') {
    for (const f of ok) {
      await db.putRunCase({
        runId, caseId: f.c.id, issueKey: f.key, issueId: f.id, state: 'waiting', invokedAt: since,
        deadlineMs: Date.now() + (f.c.timeout_s || 300) * 1000, base: f.base, invoke: { mode: 'automation', label: AUTOMATION_LABEL },
      });
    }
    await runnerQueue.push({ body: { runId }, delayInSeconds: POLL_EVERY_S });
    return { runId, mode, cases: cases.length, fixtures: fixtures.map((f) => f.key || null) };
  }

  // Path A: trigger as the user, in batches.
  for (let i = 0; i < ok.length; i += BATCH) {
    const chunk = ok.slice(i, i + BATCH);
    const res = await bulkInvoke(as, chunk.map((f) => ({ agentId: suite.agent_id, issueId: f.id, userPrompt: f.c.fixture.userPrompt })));
    const byIssue = new Map((res.body?.results || []).map((r) => [String(r.issueId), r]));
    for (const f of chunk) {
      const r = byIssue.get(String(f.id));
      const started = r && (r.result === 'STARTED' || r.result === 'ALREADY_STARTED');
      const invoke = r || { http: res.status, body: res.body };
      await db.putRunCase({
        runId, caseId: f.c.id, issueKey: f.key, issueId: f.id,
        state: started ? 'waiting' : 'done', invokedAt: since,
        deadlineMs: Date.now() + (f.c.timeout_s || 300) * 1000, base: f.base, invoke,
      });
      if (!started) await db.putResult(runId, f.c.id, { pass: false, failureClass: FAILURE.TRIGGER_FAILED, actual: { issueKey: f.key, invoke } });
    }
  }

  await runnerQueue.push({ body: { runId }, delayInSeconds: POLL_EVERY_S });
  return { runId, mode, cases: cases.length, fixtures: fixtures.map((f) => f.key || null) };
}

export async function pollRun({ runId }) {
  const run = await db.getRun(runId);
  if (!run || run.status !== 'running') return { skipped: true };
  const cases = new Map((await db.listCases(run.suite_id)).map((c) => [c.id, c]));
  const suite = await db.getSuite(run.suite_id);
  const mode = suite?.trigger_mode === 'automation' ? 'automation' : 'invoke';
  const rcs = await db.listRunCases(runId);
  const now = Date.now();

  for (const rc of rcs.filter((r) => r.state === 'waiting')) {
    const c = cases.get(rc.case_id);
    const got = await getIssue('app', rc.issue_key);
    if (!got.ok) continue; // transient; try again next poll
    const snap = normalise(got.body, { since: rc.invoked_at });
    const verdict = classify({ snap, base: rc.base, assertions: c.assertions, deadlinePassed: now > rc.deadline_ms, mode });
    if (!verdict.done) continue;

    const current = { pass: verdict.pass, failureClass: verdict.failureClass ?? null, evaluation: verdict.evaluation };
    const baseline = await db.getBaseline(c.id);
    const diff = diffBaseline(baseline, current);
    await db.putResult(runId, c.id, {
      pass: verdict.pass,
      failureClass: verdict.failureClass,
      actual: { issueKey: rc.issue_key, snapshot: lean(snap), evaluation: verdict.evaluation },
      diff: { assertions: verdict.evaluation.results.filter((r) => !r.pass), regression: diff },
    });
    if (verdict.pass && !baseline) await db.setBaseline(c.id, current); // first green run becomes the baseline
    await db.setRunCaseState(runId, c.id, 'done');
  }

  const left = (await db.listRunCases(runId)).filter((r) => r.state === 'waiting');
  if (left.length) {
    await runnerQueue.push({ body: { runId }, delayInSeconds: POLL_EVERY_S });
    return { runId, waiting: left.length };
  }
  return finalise(runId);
}

async function finalise(runId) {
  const run = await db.getRun(runId);
  const suite = await db.getSuite(run.suite_id);
  const cases = new Map((await db.listCases(run.suite_id)).map((c) => [c.id, c]));
  const results = await db.listResults(runId);
  const byClass = {};
  for (const r of results.filter((x) => !x.pass)) byClass[r.failure_class] = (byClass[r.failure_class] || 0) + 1;
  const regressions = results.filter((r) => r.diff?.regression).map((r) => ({ caseId: r.case_id, ...r.diff.regression }));
  let bugs = [];
  try { bugs = await fileRegressionBugs({ runId, suite, cases, results }); } catch (e) { bugs = [{ action: 'failed', error: String(e) }]; }
  const summary = { total: results.length, passed: results.filter((r) => r.pass).length, byClass, regressions, bugs };
  const status = summary.passed === summary.total ? 'passed' : regressions.some((r) => r.regressed) ? 'regressed' : 'failed';
  await db.finishRun(runId, status, summary);
  return { runId, status, summary };
}

export async function runReport(runId) {
  const run = await db.getRun(runId);
  if (!run) return { error: 'run not found' };
  const [results, rcs] = await Promise.all([db.listResults(runId), db.listRunCases(runId)]);
  return { run, results, inFlight: rcs.filter((r) => r.state === 'waiting').map((r) => ({ caseId: r.case_id, issueKey: r.issue_key, secondsLeft: Math.max(0, Math.round((r.deadline_ms - Date.now()) / 1000)) })) };
}

// ---- Scheduling (hourly trigger, no user context) ----
// Each daily suite runs as its run-as user via offline impersonation (asApp cannot start sessions).
export async function runDueSuites() {
  const due = await db.listDueSuites();
  const started = [];
  for (const suite of due) {
    await db.markScheduled(suite.id); // mark first so a failure doesn't retry every hour
    try {
      started.push({ suiteId: suite.id, ...(await startRun({ suiteId: suite.id, trigger: 'scheduled', as: { accountId: suite.run_as } })) });
    } catch (e) {
      started.push({ suiteId: suite.id, error: String(e) });
    }
  }
  return { due: due.length, started };
}

// ---- Agent health ----
const OVERDUE_MS = 26 * 3600 * 1000;
export async function agentHealth(agentId) {
  const suites = (await db.listSuites()).filter((s) => !agentId || s.agent_id === agentId);
  const out = [];
  for (const s of suites) {
    const runs = (await db.listRuns(s.id, 10)).filter((r) => r.status !== 'running');
    const last = runs[0] || null;
    const passRate = runs.length ? runs.filter((r) => r.status === 'passed').length / runs.length : null;
    const lastAt = last ? Date.parse(String(last.started).replace(' ', 'T') + 'Z') : null;
    out.push({
      suiteId: s.id, suite: s.name, agentId: s.agent_id, project: s.owner_project, schedule: s.schedule,
      lastRun: last ? { id: last.id, status: last.status, started: last.started, passed: last.summary?.passed, total: last.summary?.total } : null,
      passRate,
      overdue: s.schedule === 'daily' && (!lastAt || Date.now() - lastAt > OVERDUE_MS),
      regressed: last?.status === 'regressed',
    });
  }
  return out;
}
