// Phase 0 risk probe: trigger an agent on one issue and read Jira state back.
// Records raw responses so results are reported as observed, never inferred.
import { getIssue, getComments, getChangelog, bulkInvoke, searchSessions, addLabel } from './jira';

export async function snapshot(as, key) {
  const [issue, comments, changelog] = await Promise.all([
    getIssue(as, key), getComments(as, key), getChangelog(as, key),
  ]);
  return {
    issue: issue.ok ? { id: issue.body.id, status: issue.body.fields?.status?.name, labels: issue.body.fields?.labels, updated: issue.body.fields?.updated } : issue,
    commentCount: comments.ok ? comments.body.total : comments,
    latestComment: comments.ok ? comments.body.comments?.[0] && {
      id: comments.body.comments[0].id,
      author: comments.body.comments[0].author?.displayName,
      accountType: comments.body.comments[0].author?.accountType,
      created: comments.body.comments[0].created,
    } : null,
    changelogTotal: changelog.ok ? changelog.body.total : changelog,
    latestChange: changelog.ok ? changelog.body.values?.at(-1) : null,
  };
}

export async function probeInvoke({ issueKey, agentId, as = 'app', path = 'A', userPrompt }) {
  const before = await snapshot(as, issueKey);
  if (path === 'B') {
    const r = await addLabel(as, issueKey, 'canary:run');
    return { path, as, before, trigger: r };
  }
  if (!before.issue?.id) return { path, as, before, error: 'issue not readable' };
  const r = await bulkInvoke(as, [{ agentId, issueId: before.issue.id, userPrompt }]);
  return { path, as, before, trigger: r };
}

export async function probeReadBack({ issueKey, as = 'app' }) {
  const [sessions, after] = await Promise.all([searchSessions(as, [issueKey]), snapshot(as, issueKey)]);
  return { as, sessions, after };
}
