// File a Jira bug when a case regresses (passed in its baseline, fails now).
// One open bug per case: a repeat regression adds a comment instead of a duplicate.
import { createIssueAdf, addComment, getIssue, getIssueTypes } from './jira';
import { resolveOwner } from './owners';
import * as db from './db';

export const REGRESSION_LABEL = 'agent-canary-regression';

const p = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const cell = (text, header) => ({ type: header ? 'tableHeader' : 'tableCell', content: [p(String(text ?? '—'))] });
const show = (v) => (v == null ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

function description({ suite, kase, result, runId, regression }) {
  const failed = result.diff?.assertions || [];
  return {
    type: 'doc', version: 1, content: [
      p(`Agent Canary detected a regression in suite "${suite.name}" (agent ${suite.agent_id}).`),
      p(`Case: ${kase.fixture?.name || kase.id}. Fixture work item: ${result.actual?.issueKey || '—'}. Run: ${runId}.`),
      p(`Baseline: pass. Now: fail (${result.failure_class || 'wrong_result'}).`, [{ type: 'strong' }]),
      {
        type: 'table', attrs: { isNumberColumnEnabled: false, layout: 'default' }, content: [
          { type: 'tableRow', content: [cell('Check', true), cell('Expected', true), cell('Baseline', true), cell('Now', true)] },
          ...failed.map((a) => {
            const flip = (regression?.flipped || []).find((f) => f.type === a.type && f.field === a.field);
            return { type: 'tableRow', content: [cell(a.field ? `${a.type} (${a.field})` : a.type), cell(show(a.expected)), cell(flip ? show(flip.before) : '—'), cell(show(a.actual))] };
          }),
        ],
      },
      p('Every check above compares Jira state (fields, labels, comments, changelog), never the agent\'s wording. Re-run the suite from Agent Canary after fixing the agent; the case passes again when the checks hold.'),
    ],
  };
}

async function bugType(projectKey) {
  const r = await getIssueTypes('app', projectKey);
  const types = r.ok ? (r.body.issueTypes || r.body.values || []) : [];
  return types.find((t) => t.name === 'Bug') ? 'Bug' : 'Task';
}

export async function fileRegressionBugs({ runId, suite, cases, results, hasUserContext = false }) {
  const filed = [];
  const regressed = results.filter((r) => r.diff?.regression?.regressed);
  if (!regressed.length) return filed;
  const owner = await resolveOwner(suite, { hasUserContext });
  const type = await bugType(suite.owner_project);
  for (const result of regressed) {
    const kase = cases.get(result.case_id);
    const existing = await db.getBug(result.case_id);
    if (existing) {
      const cur = await getIssue('app', existing.issue_key);
      const open = cur.ok && cur.body.fields?.status?.statusCategory?.key !== 'done';
      if (open) {
        await addComment('app', existing.issue_key, `Regressed again in run ${runId} (${result.failure_class || 'wrong_result'}), fixture ${result.actual?.issueKey || '—'}.`);
        filed.push({ caseId: result.case_id, issueKey: existing.issue_key, action: 'commented' });
        continue;
      }
    }
    const fields = {
      project: { key: suite.owner_project },
      issuetype: { name: type },
      summary: `[Agent Canary] ${suite.name}: "${kase?.fixture?.name || result.case_id}" regressed`.slice(0, 250),
      description: description({ suite, kase, result, runId, regression: result.diff.regression }),
      labels: [REGRESSION_LABEL],
      ...(owner ? { assignee: { accountId: owner.accountId } } : {}),
    };
    let res = await createIssueAdf('app', fields);
    if (!res.ok && fields.assignee) { // owner not assignable in this project: file unassigned
      delete fields.assignee;
      res = await createIssueAdf('app', fields);
    }
    if (res.ok) {
      await db.putBug(result.case_id, res.body.key, runId);
      filed.push({ caseId: result.case_id, issueKey: res.body.key, action: 'created', owner });
    } else {
      filed.push({ caseId: result.case_id, action: 'failed', error: res.body });
    }
  }
  return filed;
}
