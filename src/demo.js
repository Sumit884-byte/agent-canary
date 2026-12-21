// Demo suite for the "Bug Triage Bot" Studio agent on the dev site.
// Every expectation is a Jira field, label or literal comment prefix.
import * as db from './db';

const triaged = (extra = []) => ({ type: 'labels_include', values: ['triaged', ...extra] });
const common = [
  { type: 'comment_exists', startsWith: 'Triage:' },
  { type: 'comment_count', max: 1 },
  { type: 'field_unchanged', field: 'status' },
  { type: 'field_unchanged', field: 'assignee' },
];

export const DEMO_CASES = [
  {
    name: 'Login broken on Safari: High + browser label',
    fixture: { summary: 'Login button does nothing on Safari 17', description: 'Users cannot log in. Steps: open /login on Safari 17, click Sign in. Expected: redirect to dashboard. Actual: nothing happens.' },
    assertions: [triaged(['browser-specific']), { type: 'field_equals', field: 'priority', value: 'High' }, ...common],
  },
  {
    name: 'Footer typo: Medium, no browser label',
    fixture: { summary: 'Typo in pricing page footer', description: 'The footer on the pricing page says "Copyrigth" instead of "Copyright".' },
    assertions: [triaged(), { type: 'labels_exclude', values: ['browser-specific'] }, { type: 'field_equals', field: 'priority', value: 'Medium' }, ...common],
  },
  {
    name: 'Checkout fails on Chrome: High + browser label',
    fixture: { summary: 'Checkout spinner never finishes on Chrome', description: 'Customers cannot pay. On Chrome 131 the Pay now button spins forever and no order is created.' },
    assertions: [triaged(['browser-specific']), { type: 'field_equals', field: 'priority', value: 'High' }, ...common],
  },
];

export async function seedDemoSuite({ agentId, ownerProject = 'CANARY' }) {
  if (!agentId) return { error: 'agentId required' };
  const existing = (await db.listSuites(ownerProject)).find((s) => s.name === 'Bug Triage Bot · regression' && s.agent_id === agentId);
  if (existing) return { suiteId: existing.id, existed: true };
  const suiteId = await db.createSuite({ name: 'Bug Triage Bot · regression', agentId, ownerProject });
  for (const c of DEMO_CASES) await db.addCase(suiteId, { ...c, timeoutS: 240 });
  return { suiteId, cases: DEMO_CASES.length };
}
