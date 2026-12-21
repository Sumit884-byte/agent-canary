// Forge SQL data access. All queries use bound parameters.
import { sql } from '@forge/sql';
import { randomUUID } from 'node:crypto';

const run = async (query, ...params) => {
  const stmt = sql.prepare(query);
  if (params.length) stmt.bindParams(...params);
  return (await stmt.execute()).rows;
};
const json = (v) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
const mysqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// ---- suites & cases ----
export async function createSuite({ name, agentId, surface = 'jira-work-item', ownerProject }) {
  const id = randomUUID();
  await run('INSERT INTO suites (id, name, agent_id, surface, owner_project) VALUES (?, ?, ?, ?, ?)', id, name, agentId, surface, ownerProject);
  return id;
}

export async function addCase(suiteId, { fixture, assertions, timeoutS = 300, name }) {
  const id = randomUUID();
  await run('INSERT INTO cases (id, suite_id, fixture_json, assertions_json, timeout_s) VALUES (?, ?, ?, ?, ?)',
    id, suiteId, JSON.stringify({ ...fixture, name: name ?? fixture.summary }), JSON.stringify(assertions), timeoutS);
  return id;
}

export const listSuites = async (ownerProject) => (ownerProject
  ? run('SELECT * FROM suites WHERE owner_project = ? ORDER BY name', ownerProject)
  : run('SELECT * FROM suites ORDER BY name'));

export const getSuite = async (id) => (await run('SELECT * FROM suites WHERE id = ?', id))[0] || null;

export const listCases = async (suiteId) => (await run('SELECT * FROM cases WHERE suite_id = ? ORDER BY id', suiteId))
  .map((c) => ({ ...c, fixture: json(c.fixture_json), assertions: json(c.assertions_json) }));

// ---- runs ----
export async function createRun(suiteId, trigger) {
  const id = randomUUID();
  await run('INSERT INTO runs (id, suite_id, started, status, `trigger`) VALUES (?, ?, ?, ?, ?)', id, suiteId, mysqlNow(), 'running', trigger);
  return id;
}

export const getRun = async (id) => {
  const r = (await run('SELECT * FROM runs WHERE id = ?', id))[0];
  return r ? { ...r, summary: json(r.summary_json) } : null;
};

export const listRuns = async (suiteId, limit = 20) =>
  (await run(`SELECT * FROM runs WHERE suite_id = ? ORDER BY started DESC LIMIT ${Math.max(1, Math.min(100, parseInt(limit, 10) || 20))}`, suiteId)).map((r) => ({ ...r, summary: json(r.summary_json) }));

export const finishRun = (id, status, summary) =>
  run('UPDATE runs SET status = ?, finished = ?, summary_json = ? WHERE id = ?', status, mysqlNow(), JSON.stringify(summary), id);

// ---- run_cases (in-flight state) ----
export const putRunCase = (rc) => run(
  'INSERT INTO run_cases (run_id, case_id, issue_key, issue_id, state, invoked_at, deadline_ms, base_json, invoke_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE state = VALUES(state)',
  rc.runId, rc.caseId, rc.issueKey ?? null, rc.issueId ?? null, rc.state, rc.invokedAt ?? null, rc.deadlineMs,
  rc.base ? JSON.stringify(rc.base) : null, rc.invoke ? JSON.stringify(rc.invoke) : null,
);

export const setRunCaseState = (runId, caseId, state) =>
  run('UPDATE run_cases SET state = ? WHERE run_id = ? AND case_id = ?', state, runId, caseId);

export const listRunCases = async (runId) => (await run('SELECT * FROM run_cases WHERE run_id = ?', runId))
  .map((r) => ({ ...r, base: json(r.base_json), invoke: json(r.invoke_json), deadline_ms: Number(r.deadline_ms) }));

// ---- results & baselines ----
export const putResult = (runId, caseId, { pass, actual, diff, failureClass }) => run(
  'INSERT INTO results (run_id, case_id, pass, actual_json, diff_json, failure_class) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE pass = VALUES(pass), actual_json = VALUES(actual_json), diff_json = VALUES(diff_json), failure_class = VALUES(failure_class)',
  runId, caseId, pass ? 1 : 0, JSON.stringify(actual ?? null), JSON.stringify(diff ?? null), failureClass ?? null,
);

export const listResults = async (runId) => (await run('SELECT * FROM results WHERE run_id = ?', runId))
  .map((r) => ({ ...r, pass: !!Number(r.pass), actual: json(r.actual_json), diff: json(r.diff_json) }));

export const getBaseline = async (caseId) => json((await run('SELECT result_json FROM baselines WHERE case_id = ?', caseId))[0]?.result_json);

export const setBaseline = (caseId, result) => run(
  'INSERT INTO baselines (case_id, result_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE result_json = VALUES(result_json)',
  caseId, JSON.stringify(result),
);

// ---- Phase 2: editing, scheduling, health, bugs ----
export async function updateSuite(id, patch) {
  const cols = { name: 'name', agentId: 'agent_id', ownerProject: 'owner_project', schedule: 'schedule', runAs: 'run_as', component: 'component', triggerMode: 'trigger_mode' };
  const sets = []; const vals = [];
  for (const [k, col] of Object.entries(cols)) if (patch[k] !== undefined) { sets.push(`${col} = ?`); vals.push(patch[k]); }
  if (!sets.length) return;
  await run(`UPDATE suites SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
}

export async function deleteSuite(id) {
  await run('DELETE FROM cases WHERE suite_id = ?', id);
  await run('DELETE FROM suites WHERE id = ?', id);
}

export const updateCase = (id, { fixture, assertions, timeoutS }) => run(
  'UPDATE cases SET fixture_json = ?, assertions_json = ?, timeout_s = ? WHERE id = ?',
  JSON.stringify(fixture), JSON.stringify(assertions), timeoutS, id,
);

export async function deleteCase(id) {
  await run('DELETE FROM baselines WHERE case_id = ?', id);
  await run('DELETE FROM cases WHERE id = ?', id);
}

export const clearBaseline = (caseId) => run('DELETE FROM baselines WHERE case_id = ?', caseId);

// Suites with a daily schedule whose last scheduled start is older than 23h (or never).
export const listDueSuites = () => run(
  "SELECT * FROM suites WHERE schedule = 'daily' AND run_as IS NOT NULL AND (last_scheduled IS NULL OR last_scheduled < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 23 HOUR))",
);
export const markScheduled = (id) => run('UPDATE suites SET last_scheduled = UTC_TIMESTAMP() WHERE id = ?', id);

export const getBug = async (caseId) => (await run('SELECT * FROM bugs WHERE case_id = ?', caseId))[0] || null;
export const putBug = (caseId, issueKey, runId) => run(
  'INSERT INTO bugs (case_id, issue_key, run_id, created) VALUES (?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE issue_key = VALUES(issue_key), run_id = VALUES(run_id), created = VALUES(created)',
  caseId, issueKey, runId,
);
export const deleteBug = (caseId) => run('DELETE FROM bugs WHERE case_id = ?', caseId);
