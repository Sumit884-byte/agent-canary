// Forge SQL (MySQL-compatible). Migration names are permanent: append, never edit.
export const MIGRATIONS = [
  ['v001_suites', `CREATE TABLE IF NOT EXISTS suites (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    agent_id VARCHAR(255) NOT NULL,
    surface VARCHAR(32) NOT NULL,
    owner_project VARCHAR(32) NOT NULL
  )`],
  ['v002_cases', `CREATE TABLE IF NOT EXISTS cases (
    id VARCHAR(36) PRIMARY KEY,
    suite_id VARCHAR(36) NOT NULL,
    fixture_json JSON NOT NULL,
    assertions_json JSON NOT NULL,
    timeout_s INT NOT NULL DEFAULT 300,
    INDEX idx_cases_suite (suite_id)
  )`],
  ['v003_runs', `CREATE TABLE IF NOT EXISTS runs (
    id VARCHAR(36) PRIMARY KEY,
    suite_id VARCHAR(36) NOT NULL,
    started DATETIME NOT NULL,
    status VARCHAR(32) NOT NULL,
    \`trigger\` VARCHAR(32) NOT NULL,
    INDEX idx_runs_suite (suite_id, started)
  )`],
  ['v004_results', `CREATE TABLE IF NOT EXISTS results (
    run_id VARCHAR(36) NOT NULL,
    case_id VARCHAR(36) NOT NULL,
    pass BOOLEAN NOT NULL,
    actual_json JSON,
    diff_json JSON,
    failure_class VARCHAR(32),
    PRIMARY KEY (run_id, case_id)
  )`],
  ['v005_baselines', `CREATE TABLE IF NOT EXISTS baselines (
    case_id VARCHAR(36) PRIMARY KEY,
    result_json JSON NOT NULL
  )`],
  // Per-case state for an in-flight run: lets the queue consumer poll without holding state in memory.
  ['v006_run_cases', `CREATE TABLE IF NOT EXISTS run_cases (
    run_id VARCHAR(36) NOT NULL,
    case_id VARCHAR(36) NOT NULL,
    issue_key VARCHAR(32),
    issue_id VARCHAR(32),
    state VARCHAR(16) NOT NULL,
    invoked_at VARCHAR(40),
    deadline_ms BIGINT NOT NULL,
    base_json JSON,
    invoke_json JSON,
    PRIMARY KEY (run_id, case_id)
  )`],
  ['v007_runs_finished', `ALTER TABLE runs ADD COLUMN finished DATETIME NULL, ADD COLUMN summary_json JSON NULL`],
  ['v008_suite_schedule', `ALTER TABLE suites ADD COLUMN schedule VARCHAR(16) NOT NULL DEFAULT 'off', ADD COLUMN run_as VARCHAR(128) NULL, ADD COLUMN last_scheduled DATETIME NULL, ADD COLUMN component VARCHAR(255) NULL`],
  // One open regression bug per case: later regressions comment on it instead of filing duplicates.
  ['v009_bugs', `CREATE TABLE IF NOT EXISTS bugs (
    case_id VARCHAR(36) PRIMARY KEY,
    issue_key VARCHAR(32) NOT NULL,
    run_id VARCHAR(36) NOT NULL,
    created DATETIME NOT NULL
  )`],
  // 'invoke' = Path A bulk invoke (needs a person to confirm write actions);
  // 'automation' = Path B: fixture gets label canary:run and an Automation "Use agent" rule acts unattended.
  ['v010_trigger_mode', `ALTER TABLE suites ADD COLUMN trigger_mode VARCHAR(16) NOT NULL DEFAULT 'invoke'`],
];
