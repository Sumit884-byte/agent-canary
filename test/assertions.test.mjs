import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, evaluate, classify, diffBaseline, FAILURE, adfToText } from '../src/assertions.js';

const T0 = '2026-12-21T15:00:00.000-0500';
const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// Shape taken from the real CANARY-1 read-back on the demo site (2026-12-22).
const issue = (over = {}) => ({
  id: '66400',
  key: 'CANARY-1',
  fields: {
    status: { name: 'Backlog' },
    priority: { name: 'High' },
    labels: ['triaged', 'browser-specific'],
    assignee: null,
    issuetype: { name: 'Task' },
    summary: 'Canary fixture: triage this bug report',
    comment: { comments: [{ created: '2026-12-21T15:05:00.000-0500', author: { accountId: 'u1', accountType: 'atlassian' }, body: adf('Triage: The login button is non-functional on Safari 17.') }] },
    ...over.fields,
  },
  changelog: {
    histories: over.histories ?? [
      { created: '2026-12-21T15:01:00.000-0500', items: [{ field: 'AgentSession', toString: 'session x started' }] },
      { created: '2026-12-21T15:05:00.000-0500', items: [{ field: 'priority', fromString: 'Critical', toString: 'High' }] },
      { created: '2026-12-21T15:05:01.000-0500', items: [{ field: 'labels', fromString: '', toString: 'browser-specific triaged' }] },
    ],
  },
});

const base = normalise(issue({ fields: { priority: { name: 'Critical' }, labels: [], comment: { comments: [] } }, histories: [] }), { since: T0 });

const triageAssertions = [
  { type: 'labels_include', values: ['triaged', 'browser-specific'] },
  { type: 'field_equals', field: 'priority', value: 'High' },
  { type: 'comment_exists', startsWith: 'Triage:' },
  { type: 'field_unchanged', field: 'status' },
  { type: 'comment_count', max: 1 },
];

test('adfToText flattens paragraphs', () => {
  assert.equal(adfToText(adf('hello')).trim(), 'hello');
});

test('normalise reads labels, priority, comments, changes, session marker', () => {
  const s = normalise(issue(), { since: T0 });
  assert.deepEqual(s.labels, ['browser-specific', 'triaged']);
  assert.equal(s.priority, 'High');
  assert.equal(s.comments.length, 1);
  assert.equal(s.changes.length, 2);
  assert.equal(s.sessionStarted, true);
});

test('normalise ignores comments and changes before since', () => {
  const s = normalise(issue(), { since: '2026-12-21T16:00:00.000-0500' });
  assert.equal(s.comments.length, 0);
  assert.equal(s.changes.length, 0);
  assert.equal(s.sessionStarted, false);
});

test('triage case passes on the real read-back shape', () => {
  const r = evaluate(normalise(issue(), { since: T0 }), triageAssertions, base);
  assert.equal(r.pass, true, JSON.stringify(r.results));
});

test('wrong priority fails only that assertion', () => {
  const s = normalise(issue({ fields: { priority: { name: 'Medium' } } }), { since: T0 });
  const r = evaluate(s, triageAssertions, base);
  assert.equal(r.pass, false);
  assert.deepEqual(r.results.map((x) => x.pass), [true, false, true, true, true]);
  assert.equal(r.results[1].actual, 'Medium');
});

test('status change breaks field_unchanged', () => {
  const s = normalise(issue({ fields: { status: { name: 'Done' } }, histories: [
    { created: '2026-12-21T15:05:00.000-0500', items: [{ field: 'status', fromString: 'Backlog', toString: 'Done' }] },
  ] }), { since: T0 });
  const r = evaluate(s, [{ type: 'field_unchanged', field: 'status' }], base);
  assert.equal(r.pass, false);
});

test('labels_exclude and comment regex', () => {
  const s = normalise(issue(), { since: T0 });
  assert.equal(evaluate(s, [{ type: 'labels_exclude', values: ['browser-specific'] }]).pass, false);
  assert.equal(evaluate(s, [{ type: 'comment_exists', regex: 'safari\\s*17', flags: 'i' }]).pass, true);
});

test('unknown assertion type fails closed', () => {
  const r = evaluate(normalise(issue()), [{ type: 'vibes_ok' }]);
  assert.equal(r.pass, false);
  assert.match(r.results[0].error, /unknown/);
});

test('classify: waiting before deadline, pass when acted', () => {
  const s = normalise(issue(), { since: T0 });
  assert.deepEqual(classify({ snap: s, base, assertions: triageAssertions, deadlinePassed: false }).pass, true);
  const idle = normalise(issue({ fields: { priority: { name: 'Critical' }, labels: [], comment: { comments: [] } }, histories: [
    { created: '2026-12-21T15:01:00.000-0500', items: [{ field: 'AgentSession', toString: 'session x started' }] },
  ] }), { since: T0 });
  assert.equal(classify({ snap: idle, base, assertions: triageAssertions, deadlinePassed: false }).done, false);
});

test('classify: session but no change at deadline = awaiting confirmation', () => {
  const idle = normalise(issue({ fields: { priority: { name: 'Critical' }, labels: [], comment: { comments: [] } }, histories: [
    { created: '2026-12-21T15:01:00.000-0500', items: [{ field: 'AgentSession', toString: 'session x started' }] },
  ] }), { since: T0 });
  const c = classify({ snap: idle, base, assertions: triageAssertions, deadlinePassed: true });
  assert.equal(c.failureClass, FAILURE.AWAITING_CONFIRMATION);
});

test('classify: no session at deadline', () => {
  const none = normalise(issue({ fields: { priority: { name: 'Critical' }, labels: [], comment: { comments: [] } }, histories: [] }), { since: T0 });
  assert.equal(classify({ snap: none, base, assertions: triageAssertions, deadlinePassed: true }).failureClass, FAILURE.NO_SESSION);
});

test('classify: acted but wrong = wrong_result', () => {
  const s = normalise(issue({ fields: { priority: { name: 'Low' } } }), { since: T0 });
  assert.equal(classify({ snap: s, base, assertions: triageAssertions, deadlinePassed: true }).failureClass, FAILURE.WRONG_RESULT);
});

test('diffBaseline flags pass→fail flips', () => {
  const good = { pass: true, evaluation: evaluate(normalise(issue(), { since: T0 }), triageAssertions, base) };
  const badEval = evaluate(normalise(issue({ fields: { priority: { name: 'Low' } } }), { since: T0 }), triageAssertions, base);
  const bad = { pass: false, failureClass: FAILURE.WRONG_RESULT, evaluation: badEval };
  const d = diffBaseline(good, bad);
  assert.equal(d.regressed, true);
  assert.equal(d.flipped.length, 1);
  assert.equal(d.flipped[0].now, 'Low');
  assert.equal(diffBaseline(good, good), null);
  assert.equal(diffBaseline(null, bad), null);
});

test('diffBaseline: awaiting_confirmation is not a regression', () => {
  const good = { pass: true, evaluation: evaluate(normalise(issue(), { since: T0 }), triageAssertions, base) };
  const idle = { pass: false, failureClass: FAILURE.AWAITING_CONFIRMATION, evaluation: { results: [] } };
  assert.equal(diffBaseline(good, idle), null);
});

test('classify automation mode: no session entry needed, idle = no_session, acted wrong = wrong_result', () => {
  const acted = normalise(issue({ histories: [
    { created: '2026-12-21T15:05:00.000-0500', items: [{ field: 'priority', fromString: 'Critical', toString: 'High' }] },
    { created: '2026-12-21T15:05:01.000-0500', items: [{ field: 'labels', fromString: '', toString: 'browser-specific triaged' }] },
  ] }), { since: T0 });
  assert.equal(acted.sessionStarted, false);
  assert.equal(classify({ snap: acted, base, assertions: triageAssertions, deadlinePassed: false, mode: 'automation' }).pass, true);
  const idle = normalise(issue({ fields: { priority: { name: 'Critical' }, labels: [], comment: { comments: [] } }, histories: [] }), { since: T0 });
  assert.equal(classify({ snap: idle, base, assertions: triageAssertions, deadlinePassed: true, mode: 'automation' }).failureClass, FAILURE.NO_SESSION);
  const wrong = normalise(issue({ fields: { priority: { name: 'Low' } } }), { since: T0 });
  assert.equal(classify({ snap: wrong, base, assertions: triageAssertions, deadlinePassed: true, mode: 'automation' }).failureClass, FAILURE.WRONG_RESULT);
});
