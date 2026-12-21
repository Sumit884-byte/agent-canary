// Thin Jira REST helpers. Every call returns { ok, status, body } and never throws,
// so the runner can record a failure instead of losing it.
import api, { route } from '@forge/api';
import { randomUUID } from 'node:crypto';

// as: 'app' | 'user' (current user) | { accountId } (offline impersonation, scheduled runs).
const ctx = (as) => (as === 'user' ? api.asUser() : as && as.accountId ? api.asUser(as.accountId) : api.asApp());

export async function jira(as, method, path, body) {
  const res = await ctx(as).requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { ok: res.ok, status: res.status, body: parsed };
}

export const getIssue = (as, key) =>
  jira(as, 'GET', route`/rest/api/3/issue/${key}?expand=changelog&fields=*all`);

export const getComments = (as, key) =>
  jira(as, 'GET', route`/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=50`);

export const getChangelog = (as, key) =>
  jira(as, 'GET', route`/rest/api/3/issue/${key}/changelog?maxResults=100`);

// Path A. Experimental per the Jira v3 OpenAPI spec (x-experimental), scope write:jira-work.
// Returns session-start outcomes only; the agent works asynchronously.
export const bulkInvoke = (as, invocations) =>
  jira(as, 'POST', route`/rest/api/3/agents/bulk/invoke/batch`, {
    clientMutationId: randomUUID(),
    invocations: invocations.map((i) => ({
      agentId: i.agentId,
      issueId: String(i.issueId),
      requestId: randomUUID(),
      ...(i.userPrompt ? { userPrompt: i.userPrompt } : {}),
    })),
  });

// Experimental. Gives session state (e.g. WORKING, INPUT_REQUIRED) per work item: a done-signal.
export const searchSessions = (as, issueIdOrKeys) =>
  jira(as, 'POST', route`/rest/api/3/agents/sessions/search`, {
    workItems: issueIdOrKeys.map((k) => ({ issueIdOrKey: String(k), limit: 25 })),
  });

// Path B. Automation rule "label canary:run added -> Use agent".
export const addLabel = (as, key, label) =>
  jira(as, 'PUT', route`/rest/api/3/issue/${key}`, { update: { labels: [{ add: label }] } });

// Fixture work item. Labelled so fixtures are easy to find and clean up.
export const FIXTURE_LABEL = 'agent-canary-fixture';
export const createIssue = (as, projectKey, fx) =>
  jira(as, 'POST', route`/rest/api/3/issue`, {
    fields: {
      project: { key: projectKey },
      issuetype: { name: fx.issuetype || 'Task' },
      summary: fx.summary,
      ...(fx.description ? { description: { type: 'doc', version: 1, content: String(fx.description).split('\n\n').map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })) } } : {}),
      ...(fx.priority ? { priority: { name: fx.priority } } : {}),
      labels: [...new Set([...(fx.labels || []), FIXTURE_LABEL])],
    },
  });

export const addComment = (as, key, text) =>
  jira(as, 'POST', route`/rest/api/3/issue/${key}/comment`, { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });

export const getProject = (as, key) => jira(as, 'GET', route`/rest/api/3/project/${key}?expand=lead`);
export const getComponents = (as, key) => jira(as, 'GET', route`/rest/api/3/project/${key}/components`);
export const getIssueTypes = (as, key) => jira(as, 'GET', route`/rest/api/3/issue/createmeta/${key}/issuetypes`);

// Generic ADF create (regression bugs).
export const createIssueAdf = (as, fields) => jira(as, 'POST', route`/rest/api/3/issue`, { fields });
