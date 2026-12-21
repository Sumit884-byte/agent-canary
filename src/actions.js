// Rovo actions: Canary Coach (agent) and the Agent Canary MCP tools.
// Handlers receive (payload, context): inputs are top-level payload keys; the user's
// account ID is in context.principal.accountId (docs: rovo-action, function arguments).
// Everything returned is computed from stored results and Jira state. No LLM is called here:
// Rovo's own model drafts cases in conversation; these actions validate and store them.
import api, { route } from '@forge/api';
import * as db from './db';
import { startRun, runReport, agentHealth } from './runner';
import { validateAssertion, ASSERTION_TYPES } from './assertions';

const accountOf = (context) => context?.principal?.accountId || context?.accountId || null;

const FAILURE_EXPLAINED = {
  fixture_failed: 'Agent Canary could not create the fixture work item, so the agent was never tested. Check the sandbox project and the app\'s permissions.',
  trigger_failed: 'The agent could not be started on the fixture (bulk invoke did not return STARTED). The invoke response is in the run detail.',
  no_session: 'The trigger was accepted but no agent session ever appeared on the work item before the time limit.',
  awaiting_confirmation: 'An agent session started but the agent changed nothing in Jira before the time limit. Rovo holds write actions until a person chooses "Confirm selected" in the agent session.',
  wrong_result: 'The agent changed the work item, but at least one check did not hold. Compare expected and actual below.',
};

// ---------- Canary Coach ----------

function parseCases(casesJson) {
  let cases;
  try { cases = JSON.parse(casesJson); } catch (e) { return { error: `casesJson is not valid JSON: ${e.message}` }; }
  if (!Array.isArray(cases) || !cases.length) return { error: 'casesJson must be a non-empty JSON array of cases' };
  const problems = [];
  cases.forEach((c, i) => {
    if (!c?.fixture?.summary) problems.push(`case ${i + 1}: fixture.summary is required`);
    if (!Array.isArray(c?.assertions) || !c.assertions.length) problems.push(`case ${i + 1}: at least one check is required`);
    (c?.assertions || []).forEach((a, j) => { const e = validateAssertion(a); if (e) problems.push(`case ${i + 1}, check ${j + 1}: ${e}`); });
  });
  return { cases, problems };
}

export async function draftTestCases(payload) {
  const { agent, description, casesJson, project, suiteId, confirmed } = payload;
  if (!casesJson) {
    return {
      status: 'needs_cases',
      message: 'Draft the cases as a JSON array and call this action again with casesJson. Each case: {"fixture": {"name", "summary", "description"}, "assertions": [...]}. Allowed check types are listed in allowedChecks.',
      allowedChecks: ASSERTION_TYPES,
      example: [{ fixture: { name: 'Safari login is High', summary: 'Login button does nothing on Safari 17', description: 'Users cannot log in on Safari 17.' }, assertions: [{ type: 'labels_include', values: ['triaged'] }, { type: 'field_equals', field: 'priority', value: 'High' }, { type: 'comment_exists', startsWith: 'Triage:' }, { type: 'field_unchanged', field: 'status' }] }],
      agent, description,
    };
  }
  const { cases, problems, error } = parseCases(casesJson);
  if (error) return { status: 'invalid', error };
  if (problems.length) return { status: 'invalid', problems };
  if (!confirmed) {
    return { status: 'preview', message: 'These cases are valid. Show them to the user and call again with confirmed=true only after they approve.', cases };
  }
  let targetSuite = suiteId;
  if (!targetSuite) {
    if (!agent || !project) return { status: 'invalid', error: 'To create a new suite, pass agent (Rovo agent ID) and project (sandbox project key).' };
    targetSuite = await db.createSuite({ name: `${agent.slice(0, 40)} · drafted`, agentId: agent, ownerProject: String(project).toUpperCase() });
  } else if (!(await db.getSuite(targetSuite))) {
    return { status: 'invalid', error: `suite ${targetSuite} not found` };
  }
  const ids = [];
  for (const c of cases) ids.push(await db.addCase(targetSuite, { fixture: c.fixture, assertions: c.assertions, timeoutS: c.timeoutS || 300, name: c.fixture.name }));
  return { status: 'saved', suiteId: targetSuite, caseIds: ids, message: `Saved ${ids.length} case(s). Run the suite from Agent Canary or with the run-suite tool.` };
}

export async function explainRun({ runId }) {
  if (!runId) return { error: 'runId is required' };
  const rep = await runReport(runId);
  if (rep.error) return rep;
  const suite = await db.getSuite(rep.run.suite_id);
  const cases = new Map((await db.listCases(rep.run.suite_id)).map((c) => [c.id, c]));
  return {
    run: { id: runId, suite: suite?.name, agent: suite?.agent_id, status: rep.run.status, started: rep.run.started, trigger: rep.run.trigger, summary: rep.run.summary },
    stillWaiting: rep.inFlight,
    cases: rep.results.map((r) => ({
      case: cases.get(r.case_id)?.fixture?.name || r.case_id,
      fixture: r.actual?.issueKey,
      pass: r.pass,
      failureClass: r.failure_class,
      whatItMeans: r.failure_class ? FAILURE_EXPLAINED[r.failure_class] : undefined,
      failedChecks: (r.diff?.assertions || []).map((a) => ({ check: a.field ? `${a.type} (${a.field})` : a.type, expected: a.expected, actual: a.actual ?? a.error })),
      regression: r.diff?.regression || null,
    })),
    note: 'Pass or fail is decided only from Jira state (fields, labels, comments, changelog), never from the agent\'s wording.',
  };
}

// Knowledge-gap stub: a published Confluence page (app-authored drafts are only visible to the app) listing what the agent got wrong, for the owner to fill in.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export async function createKnowledgeStub({ runId, spaceKey }) {
  if (!runId || !spaceKey) return { error: 'runId and spaceKey are required' };
  const ex = await explainRun({ runId });
  if (ex.error) return ex;
  const wrong = ex.cases.filter((c) => c.failureClass === 'wrong_result');
  if (!wrong.length) return { status: 'nothing_to_do', message: 'No case in this run failed with wrong_result, so there is no knowledge gap to document.' };
  const sp = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`, { headers: { Accept: 'application/json' } });
  const spaceId = sp.ok ? (await sp.json()).results?.[0]?.id : null;
  if (!spaceId) return { error: `Confluence space ${spaceKey} not found or not readable by the app` };
  const rows = wrong.flatMap((c) => c.failedChecks.map((f) => `<tr><td>${esc(c.case)}</td><td>${esc(f.check)}</td><td>${esc(JSON.stringify(f.expected))}</td><td>${esc(JSON.stringify(f.actual))}</td></tr>`)).join('');
  const value = `<p>Agent Canary run <code>${esc(runId)}</code> found cases where agent <code>${esc(ex.run.agent)}</code> changed Jira in a way its checks did not expect. Add the missing rule or knowledge below, update the agent, and re-run the suite.</p>`
    + `<table><tbody><tr><th>Case</th><th>Check</th><th>Expected</th><th>Actual</th></tr>${rows}</tbody></table>`
    + '<h2>What the agent should know</h2><p><em>(Owner: describe the rule the agent missed.)</em></p>';
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ spaceId, status: 'current', title: `Knowledge gap (stub): ${ex.run.suite} (${new Date().toISOString().slice(0, 10)}, ${runId.slice(0, 8)})`, body: { representation: 'storage', value } }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) return { error: `Confluence returned ${res.status}`, detail: body };
  return { status: 'created', pageId: body.id, title: body.title, link: body._links?.webui || null };
}

// ---------- MCP tools ----------
export const listSuitesTool = async ({ project }) => (await db.listSuites(project ? String(project).toUpperCase() : undefined))
  .map((s) => ({ suiteId: s.id, name: s.name, agentId: s.agent_id, project: s.owner_project, schedule: s.schedule }));

export async function runSuiteTool({ suiteId }, context) {
  if (!suiteId) return { error: 'suiteId is required' };
  const accountId = accountOf(context);
  // Path A only starts sessions as a user; run as the calling user.
  const res = await startRun({ suiteId, trigger: 'mcp', as: accountId ? { accountId } : 'user' });
  return res.error ? res : { ...res, message: 'Run started. Poll get-run with this runId; results are read back from Jira every 30 seconds.' };
}

export const getRunTool = async ({ runId }) => explainRun({ runId });
export const getAgentHealthTool = async ({ agentId }) => agentHealth(agentId || undefined);
