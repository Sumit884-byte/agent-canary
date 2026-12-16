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
];
