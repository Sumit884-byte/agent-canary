import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { migrationRunner } from '@forge/sql';
import { probeInvoke, probeReadBack } from './probe';
import { MIGRATIONS } from './schema';
import { startRun, pollRun, runReport, runDueSuites, agentHealth } from './runner';
import { validateAssertion, ASSERTION_TYPES } from './assertions';
import { seedDemoSuite } from './demo';
import * as db from './db';
import * as A from './actions';

const migrationQueue = new Queue({ key: 'canary-migrations' });

// ---------- Global page resolver ----------
const r = new Resolver();
r.define('probeInvoke', async ({ payload }) => {
  console.log('probeInvoke start', JSON.stringify({ ...payload, agentId: payload.agentId ? '<set>' : '' }));
  try {
    const out = await probeInvoke(payload);
    console.log('probeInvoke result', JSON.stringify(out).slice(0, 3000));
    return out;
  } catch (e) {
    console.error('probeInvoke failed', e);
    return { error: String(e) };
  }
});
r.define('probeReadBack', ({ payload }) => probeReadBack(payload));
r.define('migrationStatus', async () => {
  const done = await migrationRunner.list();
  // Self-heal: if the install trigger never ran the migrations, queue them now.
  if (done.length < MIGRATIONS.length) {
    await migrationQueue.push({ body: { reason: 'requested-from-ui' } });
    return { queued: true, applied: done.map((m) => m.name), expected: MIGRATIONS.length };
  }
  return done.map((m) => ({ name: m.name, migratedAt: m.migratedAt }));
});
const safe = (name, fn) => r.define(name, async (req) => {
  try { return await fn(req); } catch (e) { console.error(name, e); return { error: String(e?.message || e) }; }
});
safe('seedDemoSuite', ({ payload }) => seedDemoSuite(payload));
safe('listSuites', ({ payload }) => db.listSuites(payload?.project));
safe('listRuns', ({ payload }) => db.listRuns(payload.suiteId));
// User context: the agent trigger runs asUser (asApp gives SESSION_NOT_STARTED).
safe('startRun', ({ payload }) => startRun({ suiteId: payload.suiteId, trigger: 'manual', as: 'user' }));
safe('runReport', ({ payload }) => runReport(payload.runId));
safe('health', () => agentHealth());
safe('getSuite', async ({ payload }) => ({ suite: await db.getSuite(payload.suiteId), cases: await db.listCases(payload.suiteId) }));
safe('createSuite', async ({ payload }) => ({ suiteId: await db.createSuite(payload) }));
safe('updateSuite', async ({ payload, context }) => {
  const patch = { ...payload.patch };
  // Turning on the daily schedule records who it runs as: the trigger needs a real user.
  if (patch.schedule === 'daily') patch.runAs = context.accountId;
  await db.updateSuite(payload.suiteId, patch);
  return { ok: true, runAs: patch.runAs };
});
safe('deleteSuite', async ({ payload }) => { await db.deleteSuite(payload.suiteId); return { ok: true }; });
const checkCase = (c) => {
  if (!c.fixture?.summary) return 'fixture.summary is required';
  if (!Array.isArray(c.assertions) || !c.assertions.length) return 'at least one check is required';
  for (const a of c.assertions) { const e = validateAssertion(a); if (e) return e; }
  return null;
};
safe('saveCase', async ({ payload }) => {
  const err = checkCase(payload);
  if (err) return { error: err };
  if (payload.caseId) { await db.updateCase(payload.caseId, { fixture: payload.fixture, assertions: payload.assertions, timeoutS: payload.timeoutS || 300 }); return { caseId: payload.caseId }; }
  return { caseId: await db.addCase(payload.suiteId, { fixture: payload.fixture, assertions: payload.assertions, timeoutS: payload.timeoutS || 300 }) };
});
safe('deleteCase', async ({ payload }) => { await db.deleteCase(payload.caseId); return { ok: true }; });
safe('resetBaseline', async ({ payload }) => { await db.clearBaseline(payload.caseId); return { ok: true }; });
safe('assertionTypes', () => ASSERTION_TYPES);
export const resolver = r.getDefinitions();

// ---------- Forge SQL migrations (async, retried by the platform on throw) ----------
export async function onInstall() {
  await migrationQueue.push({ body: { reason: 'install-or-upgrade' } });
}

export async function runMigrations() {
  let runner = migrationRunner;
  for (const [name, ddl] of MIGRATIONS) runner = runner.enqueue(name, ddl);
  const deadline = Date.now() + 60_000;
  for (;;) {
    try { await runner.run(); return; } catch (e) {
      if (Date.now() > deadline) throw e;
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
}

// ---------- Runner poll step (queue consumer, asApp read-back) ----------
export async function runnerStep(event) {
  const out = await pollRun(event.body);
  console.log('runnerStep', JSON.stringify(out).slice(0, 1500));
  return out;
}

// ---------- Hourly scheduler: starts daily suites that are due ----------
export async function nightly() {
  const out = await runDueSuites();
  console.log('scheduler', JSON.stringify(out).slice(0, 1500));
  return out;
}

// ---------- Rovo actions ----------
// Rovo actions (Canary Coach) and MCP tools. Errors come back as data so the agent can explain them.
const action = (name, fn) => async (payload, context) => {
  try { const out = await fn(payload || {}, context); console.log(name, JSON.stringify(out).slice(0, 500)); return out; } catch (e) { console.error(name, e); return { error: String(e?.message || e) }; }
};
export const coachDraft = action('coachDraft', A.draftTestCases);
export const coachExplain = action('coachExplain', A.explainRun);
export const coachStub = action('coachStub', A.createKnowledgeStub);
export const mcpListSuites = action('mcpListSuites', A.listSuitesTool);
export const mcpRunSuite = action('mcpRunSuite', A.runSuiteTool);
export const mcpGetRun = action('mcpGetRun', A.getRunTool);
export const mcpHealth = action('mcpHealth', A.getAgentHealthTool);
