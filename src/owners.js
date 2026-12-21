// Who owns a regressed agent's suite?
// 1. Teamwork Graph (asUser only, Preview). Needs a persisted Cypher query registered in the
//    TWG Query Builder; its key goes in the Forge variable TWG_OWNER_QUERY_KEY. Missing scopes
//    return empty results silently, so an empty answer always falls through.
// 2. Component lead of the suite's component.
// 3. Project lead of the suite's owner project.
import api from '@forge/api';
import { getComponents, getProject } from './jira';

async function teamworkGraphOwner(suite, hasUserContext) {
  const queryKey = process.env.TWG_OWNER_QUERY_KEY;
  if (!hasUserContext || !queryKey) return null; // TWG is asUser only; scheduled runs skip it
  try {
    const res = await api.asUser().requestTeamworkGraph(
      `query Owner($queryKey: String!, $queryParams: JSON) { customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 1) { edges { node { id } } } }`,
      { queryKey, queryParams: { project: suite.owner_project } },
    );
    const body = await res.json();
    const id = body?.data?.customQuery?.edges?.[0]?.node?.id;
    const accountId = id?.split('/').pop();
    return accountId ? { accountId, source: 'teamwork-graph' } : null;
  } catch (e) {
    console.warn('TWG owner lookup failed, falling back', String(e));
    return null;
  }
}

export async function resolveOwner(suite, { hasUserContext = false } = {}) {
  const twg = await teamworkGraphOwner(suite, hasUserContext);
  if (twg) return twg;
  if (suite.component) {
    const comps = await getComponents('app', suite.owner_project);
    const c = comps.ok ? comps.body.find((x) => x.name === suite.component) : null;
    if (c?.lead?.accountId) return { accountId: c.lead.accountId, name: c.lead.displayName, source: 'component-lead' };
  }
  const p = await getProject('app', suite.owner_project);
  if (p.ok && p.body.lead?.accountId) return { accountId: p.body.lead.accountId, name: p.body.lead.displayName, source: 'project-lead' };
  return null;
}
