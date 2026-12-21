import React, { useState } from 'react';
import ForgeReconciler, {
  Box, Button, Code, Heading, Inline, Select, Stack, Text, Textfield, SectionMessage,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// Phase 0 probe panel. Replaced by the suites / run / health views in Phase 2.
const App = () => {
  const [issueKey, setIssueKey] = useState('');
  const [agentId, setAgentId] = useState('');
  const [as, setAs] = useState({ label: 'asUser', value: 'user' });
  const [path, setPath] = useState({ label: 'Path A: bulk invoke (experimental)', value: 'A' });
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [suiteId, setSuiteId] = useState('');
  const [runId, setRunId] = useState('');

  const call = async (fn, payload, after) => {
    setBusy(true);
    try {
      const res = await invoke(fn, payload);
      setOut(res);
      if (after) after(res);
    } catch (e) {
      setOut({ error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn) => {
    setBusy(true);
    try {
      setOut(await invoke(fn, { issueKey, agentId, as: as.value, path: path.value }));
    } catch (e) {
      setOut({ error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading as="h2">Agent Canary · trigger probe</Heading>
      <SectionMessage appearance="information">
        <Text>Triggers one agent on one work item, then reads the comments, changelog and agent session state back from Jira.</Text>
      </SectionMessage>
      <Textfield placeholder="Work item key, e.g. CANARY-1" value={issueKey} onChange={(e) => setIssueKey(e.target.value)} />
      <Textfield placeholder="Rovo agent ID (Path A only)" value={agentId} onChange={(e) => setAgentId(e.target.value)} />
      <Inline space="space.100">
        <Box xcss={{ width: '240px' }}>
          <Select value={as} onChange={setAs} options={[{ label: 'asApp', value: 'app' }, { label: 'asUser', value: 'user' }]} />
        </Box>
        <Box xcss={{ width: '320px' }}>
          <Select value={path} onChange={setPath} options={[
            { label: 'Path A: bulk invoke (experimental)', value: 'A' },
            { label: 'Path B: add label canary:run (Automation)', value: 'B' },
          ]} />
        </Box>
      </Inline>
      <Inline space="space.100">
        <Button appearance="primary" isDisabled={busy || !issueKey} onClick={() => run('probeInvoke')}>Trigger agent</Button>
        <Button isDisabled={busy || !issueKey} onClick={() => run('probeReadBack')}>Read back</Button>
        <Button isDisabled={busy} onClick={() => run('migrationStatus')}>SQL migrations</Button>
      </Inline>
      <Heading as="h3">Runner (Phase 1)</Heading>
      <Textfield placeholder="Suite ID" value={suiteId} onChange={(e) => setSuiteId(e.target.value)} />
      <Textfield placeholder="Run ID" value={runId} onChange={(e) => setRunId(e.target.value)} />
      <Inline space="space.100">
        <Button isDisabled={busy || !agentId} onClick={() => call('seedDemoSuite', { agentId }, (r) => r.suiteId && setSuiteId(r.suiteId))}>Seed demo suite</Button>
        <Button appearance="primary" isDisabled={busy || !suiteId} onClick={() => call('startRun', { suiteId }, (r) => r.runId && setRunId(r.runId))}>Run suite</Button>
        <Button isDisabled={busy || !runId} onClick={() => call('runReport', { runId })}>Run report</Button>
      </Inline>
      {out && <Code language="json">{JSON.stringify(out, null, 2)}</Code>}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
