import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { migrationRunner } from '@forge/sql';
import { probeInvoke, probeReadBack } from './probe';
import { MIGRATIONS } from './schema';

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

// ---------- Not implemented until later phases ----------
const notYet = (phase) => async () => ({ error: `Not implemented yet (${phase}).` });
export const runnerStep = notYet('Phase 1 runner');
export const nightly = notYet('Phase 2 scheduling');
export const coachActions = notYet('Phase 3 Canary Coach');
export const mcpTools = notYet('Phase 3 MCP tools');
