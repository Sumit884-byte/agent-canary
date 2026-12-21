import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Code, DynamicTable, EmptyState, Heading, Inline, Lozenge, SectionMessage,
  Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, TextArea, Textfield, Toggle, Label, Strong,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';

// ---------- helpers ----------
const STATUS = {
  passed: { appearance: 'success', text: 'Passed' },
  failed: { appearance: 'removed', text: 'Failed' },
  regressed: { appearance: 'removed', text: 'Regressed' },
  running: { appearance: 'inprogress', text: 'Running' },
};
const FAILURE_TEXT = {
  fixture_failed: 'Fixture not created',
  trigger_failed: 'Trigger failed',
  no_session: 'No agent session',
  awaiting_confirmation: 'Waiting for confirmation',
  wrong_result: 'Wrong result',
};
const show = (v) => (v == null ? '—' : typeof v === 'string' ? v : JSON.stringify(v));
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const StatusLozenge = ({ status }) => {
  const s = STATUS[status] || { appearance: 'default', text: status || '—' };
  return <Lozenge appearance={s.appearance}>{s.text}</Lozenge>;
};
const openIssue = (key) => router.open(`/browse/${key}`);

function useCall() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const call = useCallback(async (fn, payload) => {
    setBusy(true); setError(null);
    try {
      const res = await invoke(fn, payload);
      if (res && res.error) setError(res.error);
      return res;
    } catch (e) {
      setError(String(e)); return null;
    } finally { setBusy(false); }
  }, []);
  return { busy, error, call };
}

const ErrorBox = ({ error }) => (error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null);

// ---------- Health ----------
function Health({ openSuite }) {
  const { busy, error, call } = useCall();
  const [rows, setRows] = useState(null);
  const load = async () => { const r = await call('health'); setRows(Array.isArray(r) ? r : []); };
  useEffect(() => { load(); }, []);
  if (rows === null) return <Spinner label="Loading" />;
  if (!rows.length) return error ? <ErrorBox error={error} /> : <EmptyState header="No suites yet" description="Create a suite in the Suites tab, or create the demo suite from Setup." />;
  return (
    <Stack space="space.200">
      <ErrorBox error={error} />
      <Inline space="space.100" alignBlock="center">
        <Text>{rows.filter((r) => r.regressed).length} regressed · {rows.filter((r) => r.overdue).length} overdue · {rows.length} suites</Text>
        <Button isDisabled={busy} onClick={load}>Refresh</Button>
      </Inline>
      <DynamicTable
        head={{ cells: [{ key: 's', content: 'Suite' }, { key: 'a', content: 'Agent' }, { key: 'l', content: 'Last run' }, { key: 'p', content: 'Pass rate (last 10)' }, { key: 'f', content: 'Flags' }, { key: 'x', content: '' }] }}
        rows={rows.map((r) => ({
          key: r.suiteId,
          cells: [
            { key: 's', content: r.suite },
            { key: 'a', content: <Code>{r.agentId}</Code> },
            { key: 'l', content: r.lastRun ? <Inline space="space.050"><StatusLozenge status={r.lastRun.status} /><Text>{r.lastRun.passed}/{r.lastRun.total} · {String(r.lastRun.started)}</Text></Inline> : <Text>Never run</Text> },
            { key: 'p', content: pct(r.passRate) },
            { key: 'f', content: <Inline space="space.050">{r.regressed && <Lozenge appearance="removed">Regressed</Lozenge>}{r.overdue && <Lozenge appearance="moved">Overdue</Lozenge>}{r.schedule === 'daily' && <Lozenge>Daily</Lozenge>}</Inline> },
            { key: 'x', content: <Button appearance="subtle" onClick={() => openSuite(r.suiteId)}>Open</Button> },
          ],
        }))}
      />
    </Stack>
  );
}

// ---------- Run detail ----------
function RunDetail({ runId, back }) {
  const { busy, error, call } = useCall();
  const [rep, setRep] = useState(null);
  const load = async () => setRep(await call('runReport', { runId }));
  useEffect(() => { load(); }, [runId]);
  if (!rep) return <Spinner label="Loading run" />;
  if (rep.error) return <ErrorBox error={rep.error} />;
  const { run, results, inFlight } = rep;
  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={back}>← Back</Button>
        <Heading as="h3">Run {runId.slice(0, 8)}</Heading>
        <StatusLozenge status={run.status} />
        <Button isDisabled={busy} onClick={load}>Refresh</Button>
      </Inline>
      <ErrorBox error={error} />
      <Text>Started {String(run.started)} · trigger: {run.trigger}{run.summary ? ` · ${run.summary.passed}/${run.summary.total} passed` : ''}</Text>
      {inFlight.length > 0 && (
        <SectionMessage appearance="information">
          <Text>{inFlight.length} case(s) still waiting for the agent. Jira is read back every 30 seconds.</Text>
          {inFlight.map((f) => <Text key={f.caseId}>{f.issueKey}: {f.secondsLeft}s left</Text>)}
        </SectionMessage>
      )}
      {run.summary?.byClass?.awaiting_confirmation > 0 && (
        <SectionMessage appearance="warning">
          <Text>Rovo holds agent write actions until a person confirms them. Open the fixture, review the agent session and choose "Confirm selected", or switch the suite to "Trigger through Automation" for unattended runs.</Text>
        </SectionMessage>
      )}
      {(run.summary?.bugs || []).filter((b) => b.issueKey).map((b) => (
        <SectionMessage key={b.issueKey} appearance="error">
          <Inline space="space.100" alignBlock="center"><Text>Regression bug {b.action}:</Text><Button appearance="link" onClick={() => openIssue(b.issueKey)}>{b.issueKey}</Button></Inline>
        </SectionMessage>
      ))}
      {results.map((r) => {
        const failed = r.diff?.assertions || [];
        const reg = r.diff?.regression;
        return (
          <Box key={r.case_id} xcss={{ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius', padding: 'space.150' }}>
            <Stack space="space.100">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={r.pass ? 'success' : 'removed'}>{r.pass ? 'Pass' : FAILURE_TEXT[r.failure_class] || 'Fail'}</Lozenge>
                {reg?.regressed && <Lozenge appearance="removed" isBold>Regression</Lozenge>}
                {r.actual?.issueKey && <Button appearance="link" onClick={() => openIssue(r.actual.issueKey)}>{r.actual.issueKey}</Button>}
              </Inline>
              {failed.length > 0 && (
                <DynamicTable
                  head={{ cells: [{ key: 'c', content: 'Check' }, { key: 'e', content: 'Expected' }, { key: 'a', content: 'Actual' }] }}
                  rows={failed.map((a, i) => ({ key: String(i), cells: [
                    { key: 'c', content: a.field ? `${a.type} (${a.field})` : a.type },
                    { key: 'e', content: show(a.expected) },
                    { key: 'a', content: show(a.actual ?? a.error) },
                  ] }))}
                />
              )}
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
}

// ---------- Case editor ----------
const CASE_TEMPLATE = {
  fixture: { name: 'Safari login: High priority', summary: 'Login button does nothing on Safari 17', description: 'Users cannot log in on Safari 17.' },
  assertions: [
    { type: 'labels_include', values: ['triaged'] },
    { type: 'field_equals', field: 'priority', value: 'High' },
    { type: 'comment_exists', startsWith: 'Triage:' },
    { type: 'field_unchanged', field: 'status' },
  ],
};

function CaseEditor({ suiteId, kase, done }) {
  const { busy, error, call } = useCall();
  const [fixture, setFixture] = useState(JSON.stringify(kase ? kase.fixture : CASE_TEMPLATE.fixture, null, 2));
  const [checks, setChecks] = useState(JSON.stringify(kase ? kase.assertions : CASE_TEMPLATE.assertions, null, 2));
  const [timeoutS, setTimeoutS] = useState(String(kase?.timeout_s || 300));
  const [parseErr, setParseErr] = useState(null);
  const save = async () => {
    let f; let a;
    try { f = JSON.parse(fixture); a = JSON.parse(checks); } catch (e) { setParseErr(`Not valid JSON: ${e.message}`); return; }
    setParseErr(null);
    const res = await call('saveCase', { suiteId, caseId: kase?.id, fixture: f, assertions: a, timeoutS: Number(timeoutS) || 300 });
    if (res && !res.error) done();
  };
  return (
    <Stack space="space.150">
      <Heading as="h4">{kase ? 'Edit case' : 'New case'}</Heading>
      <Label labelFor="fx">Fixture work item: name, summary, description, and optional priority, labels, issuetype, userPrompt</Label>
      <TextArea id="fx" value={fixture} onChange={(e) => setFixture(e.target.value)} />
      <Label labelFor="ck">Checks: labels_include, labels_exclude, field_equals, field_in, field_unchanged, field_changed, comment_exists, comment_count</Label>
      <TextArea id="ck" value={checks} onChange={(e) => setChecks(e.target.value)} />
      <Label labelFor="to">Time limit (seconds)</Label>
      <Textfield id="to" value={timeoutS} onChange={(e) => setTimeoutS(e.target.value)} />
      <ErrorBox error={parseErr || error} />
      <ButtonGroup>
        <Button appearance="primary" isDisabled={busy} onClick={save}>Save case</Button>
        <Button appearance="subtle" onClick={done}>Cancel</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ---------- Suite detail ----------
function SuiteDetail({ suiteId, back, openRun }) {
  const { busy, error, call } = useCall();
  const [data, setData] = useState(null);
  const [runs, setRuns] = useState([]);
  const [editing, setEditing] = useState(null); // null | 'new' | case
  const load = async () => {
    setData(await call('getSuite', { suiteId }));
    const r = await call('listRuns', { suiteId });
    setRuns(Array.isArray(r) ? r : []);
  };
  useEffect(() => { load(); }, [suiteId]);
  if (!data) return <Spinner label="Loading suite" />;
  const { suite, cases = [] } = data;
  if (!suite) return <ErrorBox error={data.error || 'Suite not found'} />;
  const runNow = async () => {
    const res = await call('startRun', { suiteId });
    if (res?.runId) openRun(res.runId);
  };
  const toggleMode = async () => { await call('updateSuite', { suiteId, patch: { triggerMode: suite.trigger_mode === 'automation' ? 'invoke' : 'automation' } }); load(); };
  const toggleDaily = async () => { await call('updateSuite', { suiteId, patch: { schedule: suite.schedule === 'daily' ? 'off' : 'daily' } }); load(); };
  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={back}>← Back</Button>
        <Heading as="h3">{suite.name}</Heading>
      </Inline>
      <ErrorBox error={error} />
      <Text>Agent <Strong>{suite.agent_id}</Strong> · project {suite.owner_project}{suite.component ? ` · component ${suite.component}` : ''}</Text>
      <Inline space="space.200" alignBlock="center">
        <Button appearance="primary" isDisabled={busy || !cases.length} onClick={runNow}>Run now</Button>
        <Inline space="space.050" alignBlock="center">
          <Toggle id="daily" isChecked={suite.schedule === 'daily'} onChange={toggleDaily} />
          <Label labelFor="daily">Run daily (as you)</Label>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Toggle id="automation" isChecked={suite.trigger_mode === 'automation'} onChange={toggleMode} />
          <Label labelFor="automation">Trigger through Automation (unattended)</Label>
        </Inline>
      </Inline>
      {suite.trigger_mode === 'automation' ? (
        <SectionMessage appearance="information">
          <Text>Fixtures get the label canary:run. In project {suite.owner_project}, an Automation rule must run this agent on new work items with that label, with "Let this agent take actions" on. Agent actions then apply without anyone confirming them.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning">
          <Text>Direct trigger: Rovo asks a person to confirm the agent's write actions on each fixture. For unattended or daily runs, turn on "Trigger through Automation".</Text>
        </SectionMessage>
      )}

      <Heading as="h4">Cases ({cases.length})</Heading>
      {editing ? (
        <CaseEditor suiteId={suiteId} kase={editing === 'new' ? null : editing} done={() => { setEditing(null); load(); }} />
      ) : (
        <Stack space="space.100">
          <DynamicTable
            head={{ cells: [{ key: 'n', content: 'Case' }, { key: 'c', content: 'Checks' }, { key: 't', content: 'Time limit' }, { key: 'x', content: '' }] }}
            rows={cases.map((c) => ({ key: c.id, cells: [
              { key: 'n', content: c.fixture?.name || c.fixture?.summary },
              { key: 'c', content: c.assertions.map((a) => (a.field ? `${a.type}(${a.field})` : a.type)).join(', ') },
              { key: 't', content: `${c.timeout_s}s` },
              { key: 'x', content: (
                <ButtonGroup>
                  <Button appearance="subtle" onClick={() => setEditing(c)}>Edit</Button>
                  <Button appearance="subtle" onClick={() => call('resetBaseline', { caseId: c.id })}>Reset baseline</Button>
                  <Button appearance="subtle" onClick={async () => { await call('deleteCase', { caseId: c.id }); load(); }}>Delete</Button>
                </ButtonGroup>
              ) },
            ] }))}
          />
          <Box><Button onClick={() => setEditing('new')}>Add case</Button></Box>
        </Stack>
      )}

      <Heading as="h4">Runs</Heading>
      {runs.length ? (
        <DynamicTable
          head={{ cells: [{ key: 's', content: 'Started' }, { key: 'st', content: 'Status' }, { key: 'r', content: 'Result' }, { key: 't', content: 'Trigger' }, { key: 'x', content: '' }] }}
          rows={runs.map((r) => ({ key: r.id, cells: [
            { key: 's', content: String(r.started) },
            { key: 'st', content: <StatusLozenge status={r.status} /> },
            { key: 'r', content: r.summary ? `${r.summary.passed}/${r.summary.total}` : '—' },
            { key: 't', content: r.trigger },
            { key: 'x', content: <Button appearance="subtle" onClick={() => openRun(r.id)}>Details</Button> },
          ] }))}
        />
      ) : <Text>No runs yet.</Text>}
    </Stack>
  );
}

// ---------- Suites list ----------
function Suites({ openSuite }) {
  const { busy, error, call } = useCall();
  const [suites, setSuites] = useState(null);
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState('');
  const [project, setProject] = useState('');
  const load = async () => { const r = await call('listSuites', {}); setSuites(Array.isArray(r) ? r : []); };
  useEffect(() => { load(); }, []);
  const create = async () => {
    const res = await call('createSuite', { name, agentId, ownerProject: project });
    if (res?.suiteId) openSuite(res.suiteId);
  };
  return (
    <Stack space="space.200">
      <ErrorBox error={error} />
      {suites === null ? <Spinner /> : (
        <DynamicTable
          head={{ cells: [{ key: 'n', content: 'Suite' }, { key: 'a', content: 'Agent' }, { key: 'p', content: 'Project' }, { key: 'x', content: '' }] }}
          rows={suites.map((s) => ({ key: s.id, cells: [
            { key: 'n', content: s.name }, { key: 'a', content: <Code>{s.agent_id}</Code> }, { key: 'p', content: s.owner_project },
            { key: 'x', content: <Button appearance="subtle" onClick={() => openSuite(s.id)}>Open</Button> },
          ] }))}
          emptyView="No suites yet"
        />
      )}
      <Heading as="h4">New suite</Heading>
      <Textfield placeholder="Suite name" value={name} onChange={(e) => setName(e.target.value)} />
      <Textfield placeholder="Rovo agent ID (from the agent's URL in Studio)" value={agentId} onChange={(e) => setAgentId(e.target.value)} />
      <Textfield placeholder="Sandbox project key for fixtures and bugs, e.g. CANARY" value={project} onChange={(e) => setProject(e.target.value.toUpperCase())} />
      <Box><Button appearance="primary" isDisabled={busy || !name || !agentId || !project} onClick={create}>Create suite</Button></Box>
    </Stack>
  );
}

// ---------- Setup ----------
function Setup({ openSuite }) {
  const { busy, error, call } = useCall();
  const [agentId, setAgentId] = useState('');
  const [out, setOut] = useState(null);
  return (
    <Stack space="space.200">
      <SectionMessage appearance="information">
        <Text>Agent Canary creates fixture work items in a sandbox project, triggers your Rovo agent on them, reads the real Jira state back and compares it with the checks you wrote. It never interprets the agent's wording and never calls an LLM.</Text>
      </SectionMessage>
      <ErrorBox error={error} />
      <Heading as="h4">Demo suite</Heading>
      <Text>Creates a 3-case suite for a bug-triage agent (labels, priority, comment prefix, unchanged status) in project CANARY.</Text>
      <Textfield placeholder="Rovo agent ID" value={agentId} onChange={(e) => setAgentId(e.target.value)} />
      <ButtonGroup>
        <Button isDisabled={busy || !agentId} onClick={async () => { const r = await call('seedDemoSuite', { agentId }); if (r?.suiteId) openSuite(r.suiteId); }}>Create demo suite</Button>
        <Button isDisabled={busy} onClick={async () => setOut(await call('migrationStatus'))}>Database status</Button>
      </ButtonGroup>
      {out && <Code language="json">{JSON.stringify(out, null, 2)}</Code>}
    </Stack>
  );
}

// ---------- App ----------
const App = () => {
  const [tab, setTab] = useState(0);
  const [suiteId, setSuiteId] = useState(null);
  const [runId, setRunId] = useState(null);
  const openSuite = (id) => { setRunId(null); setSuiteId(id); setTab(1); };
  const openRun = (id) => { setRunId(id); setTab(1); };
  const suitesView = runId
    ? <RunDetail runId={runId} back={() => setRunId(null)} />
    : suiteId
      ? <SuiteDetail suiteId={suiteId} back={() => setSuiteId(null)} openRun={openRun} />
      : <Suites openSuite={openSuite} />;
  return (
    <Stack space="space.200">
      <Text>Regression tests for Rovo agents, checked against real Jira state.</Text>
      <Tabs id="main" selected={tab} onChange={(i) => setTab(i)}>
        <TabList>
          <Tab>Agent health</Tab>
          <Tab>Suites</Tab>
          <Tab>Setup</Tab>
        </TabList>
        <TabPanel><Box xcss={{ paddingTop: 'space.200' }}><Health openSuite={openSuite} /></Box></TabPanel>
        <TabPanel><Box xcss={{ paddingTop: 'space.200' }}>{suitesView}</Box></TabPanel>
        <TabPanel><Box xcss={{ paddingTop: 'space.200' }}><Setup openSuite={openSuite} /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
