// Deterministic assertions over Jira state. No agent prose is interpreted beyond
// literal string checks the suite author wrote (startsWith / contains / regex).
// Pure module: no Forge imports, so it is unit-tested with `node --test`.

// ---- Snapshot normalisation -------------------------------------------------

export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return node.type === 'paragraph' || node.type === 'heading' ? inner + '\n' : inner;
}

const fieldValue = (fields, name) => {
  const v = fields?.[name];
  if (v == null) return null;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? x.name ?? x.value ?? x.key : x));
  if (typeof v === 'object') return v.name ?? v.displayName ?? v.value ?? v.key ?? v.accountId ?? null;
  return v;
};

// Turn a raw GET /issue?expand=changelog&fields=*all response into the shape assertions read.
// `since` (ISO string) limits comments and changes to those made after the agent was triggered.
export function normalise(issue, { since } = {}) {
  const f = issue?.fields || {};
  const t0 = since ? Date.parse(since) : 0;
  const comments = (f.comment?.comments || [])
    .filter((c) => Date.parse(c.created) >= t0)
    .map((c) => ({
      text: adfToText(c.body).trim(),
      created: c.created,
      authorAccountId: c.author?.accountId,
      authorType: c.author?.accountType,
    }));
  const changes = [];
  let sessionStarted = false;
  for (const h of issue?.changelog?.histories || []) {
    if (Date.parse(h.created) < t0) continue;
    for (const it of h.items || []) {
      if (it.field === 'AgentSession') { sessionStarted = true; continue; }
      changes.push({ field: it.field, from: it.fromString ?? null, to: it.toString ?? null, at: h.created });
    }
  }
  return {
    key: issue?.key,
    id: issue?.id,
    status: fieldValue(f, 'status'),
    priority: fieldValue(f, 'priority'),
    assignee: f.assignee?.accountId ?? null,
    issuetype: fieldValue(f, 'issuetype'),
    summary: f.summary ?? null,
    labels: [...(f.labels || [])].sort(),
    fields: f,
    comments,
    changes,
    sessionStarted,
  };
}

// ---- Assertions --------------------------------------------------------------

const SIMPLE_FIELDS = new Set(['status', 'priority', 'assignee', 'issuetype', 'summary']);
const readField = (snap, field) => (SIMPLE_FIELDS.has(field) ? snap[field] : fieldValue(snap.fields, field));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function textMatches(text, a) {
  if (a.startsWith != null && !text.startsWith(a.startsWith)) return false;
  if (a.contains != null && !text.toLowerCase().includes(String(a.contains).toLowerCase())) return false;
  if (a.regex != null && !new RegExp(a.regex, a.flags || '').test(text)) return false;
  return true;
}

const CHECKS = {
  labels_include: (s, a) => {
    const missing = a.values.filter((v) => !s.labels.includes(v));
    return { pass: missing.length === 0, expected: a.values, actual: s.labels, detail: missing.length ? `missing ${missing.join(', ')}` : undefined };
  },
  labels_exclude: (s, a) => {
    const present = a.values.filter((v) => s.labels.includes(v));
    return { pass: present.length === 0, expected: `none of ${a.values.join(', ')}`, actual: s.labels, detail: present.length ? `unexpected ${present.join(', ')}` : undefined };
  },
  field_equals: (s, a) => {
    const actual = readField(s, a.field);
    return { pass: eq(actual, a.value), expected: a.value, actual };
  },
  field_in: (s, a) => {
    const actual = readField(s, a.field);
    return { pass: a.values.some((v) => eq(v, actual)), expected: a.values, actual };
  },
  field_unchanged: (s, a, base) => {
    const actual = readField(s, a.field);
    const before = base ? readField(base, a.field) : undefined;
    const touched = s.changes.some((c) => c.field.toLowerCase() === a.field.toLowerCase());
    return { pass: !touched && (base ? eq(actual, before) : true), expected: before ?? '(unchanged)', actual };
  },
  field_changed: (s, a) => {
    const hit = s.changes.filter((c) => c.field.toLowerCase() === a.field.toLowerCase());
    return { pass: hit.length > 0, expected: `${a.field} changed`, actual: hit.length ? hit.map((c) => `${c.from} → ${c.to}`) : 'no change' };
  },
  comment_exists: (s, a) => {
    const match = s.comments.find((c) => textMatches(c.text, a));
    return {
      pass: !!match,
      expected: { startsWith: a.startsWith, contains: a.contains, regex: a.regex },
      actual: match ? match.text.slice(0, 200) : `${s.comments.length} new comment(s), none matched`,
    };
  },
  comment_count: (s, a) => {
    const n = s.comments.length;
    const pass = (a.min == null || n >= a.min) && (a.max == null || n <= a.max);
    return { pass, expected: { min: a.min, max: a.max }, actual: n };
  },
};

export const ASSERTION_TYPES = Object.keys(CHECKS);

export function validateAssertion(a) {
  if (!a || !CHECKS[a.type]) return `unknown assertion type ${a?.type}`;
  if (['labels_include', 'labels_exclude', 'field_in'].includes(a.type) && !Array.isArray(a.values)) return `${a.type} needs values[]`;
  if (['field_equals', 'field_in', 'field_unchanged', 'field_changed'].includes(a.type) && !a.field) return `${a.type} needs field`;
  if (a.regex) { try { new RegExp(a.regex, a.flags || ''); } catch (e) { return `bad regex: ${e.message}`; } }
  return null;
}

// Evaluate every assertion. `base` is the snapshot taken right after fixture creation.
export function evaluate(snap, assertions, base) {
  const results = assertions.map((a) => {
    const err = validateAssertion(a);
    if (err) return { type: a?.type, pass: false, error: err };
    return { type: a.type, field: a.field, ...CHECKS[a.type](snap, a, base) };
  });
  return { pass: results.every((r) => r.pass), results };
}

// ---- Failure classification ---------------------------------------------------

export const FAILURE = {
  FIXTURE_FAILED: 'fixture_failed', // could not create the fixture work item
  TRIGGER_FAILED: 'trigger_failed', // bulk invoke did not return STARTED
  NO_SESSION: 'no_session', // invoke said STARTED but no session appeared on the work item
  AWAITING_CONFIRMATION: 'awaiting_confirmation', // session started, agent made no Jira change before timeout
  WRONG_RESULT: 'wrong_result', // agent changed Jira, but assertions failed
};

// Decide a case's state at poll time.
// Returns { done, pass, failureClass?, evaluation }.
// mode 'automation' (Path B): Automation's Use agent step leaves no AgentSession changelog entry,
// so "nothing happened" is reported as no_session (no agent activity) rather than awaiting_confirmation.
export function classify({ snap, base, assertions, deadlinePassed, mode = 'invoke' }) {
  const evaluation = evaluate(snap, assertions, base);
  const agentActed = snap.changes.length > 0 || snap.comments.length > 0;
  if (evaluation.pass && agentActed) return { done: true, pass: true, evaluation };
  if (!deadlinePassed) return { done: false, evaluation };
  if (mode === 'automation' && !agentActed) return { done: true, pass: false, failureClass: FAILURE.NO_SESSION, evaluation };
  if (mode === 'automation') return { done: true, pass: false, failureClass: FAILURE.WRONG_RESULT, evaluation };
  if (!snap.sessionStarted) return { done: true, pass: false, failureClass: FAILURE.NO_SESSION, evaluation };
  if (!agentActed) return { done: true, pass: false, failureClass: FAILURE.AWAITING_CONFIRMATION, evaluation };
  return { done: true, pass: false, failureClass: FAILURE.WRONG_RESULT, evaluation };
}

// ---- Baseline diff --------------------------------------------------------------

// A regression is a case whose baseline passed and now fails, or whose per-assertion
// outcome flipped from pass to fail. Returns null when nothing regressed.
export function diffBaseline(baseline, current) {
  if (!baseline) return null;
  const flipped = [];
  (current.evaluation?.results || []).forEach((r, i) => {
    const b = baseline.evaluation?.results?.[i];
    if (b && b.pass && !r.pass) flipped.push({ index: i, type: r.type, field: r.field, expected: r.expected, before: b.actual, now: r.actual });
  });
  // An unconfirmed session says nothing about the agent's behaviour: report it, but don't call it a regression.
  if (current.failureClass === FAILURE.AWAITING_CONFIRMATION) return null;
  const regressed = !!baseline.pass && !current.pass;
  if (!regressed && flipped.length === 0) return null;
  return { regressed, baselinePass: !!baseline.pass, nowPass: !!current.pass, failureClass: current.failureClass ?? null, flipped };
}
