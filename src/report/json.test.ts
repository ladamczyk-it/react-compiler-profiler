import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildReport, writeReport, REPORT_FILE_NAME } from './json.ts';

import type { ICoverage, IReport, IResolvedConfig, IScenarioResult } from '../types.ts';

let tempDir: string;

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'profiler-report-'));
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

/**
 * Common test fixture: a minimal IResolvedConfig for tests.
 */
const createTestConfig = (overrides?: Partial<IResolvedConfig>): IResolvedConfig => ({
  scenarios: [],
  thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
  cooldown: { betweenScenariosMs: 1000, betweenComparisonRunsMs: 5000 },
  runs: 3,
  aggregate: 'median',
  outDir: tempDir,
  root: '/app',
  bundler: 'vite',
  ...overrides,
});

/** A report with nothing in it — for the cases that only care about the path back. */
const emptyReport = (): IReport => {
  const coverage: ICoverage = {
    totalComponents: 0,
    measuredComponents: 0,
    unmeasuredComponents: [],
  };

  return buildReport([], coverage, createTestConfig());
};

describe('buildReport', () => {
  it('produces the documented shape with runs and aggregate from config', () => {
    const scenarios: IScenarioResult[] = [
      {
        name: 'scenario-1',
        compilerOff: { renderCount: 10, paintTimeMs: 50, loadTimeMs: 100 },
        compilerOn: { renderCount: 8, paintTimeMs: 45, loadTimeMs: 95 },
        delta: {
          renderCount: -2,
          renderCountPct: -20,
          paintTimeMs: -5,
          loadTimeMs: -5,
        },
        flagged: false,
      },
    ];

    const coverage: ICoverage = {
      totalComponents: 5,
      measuredComponents: 4,
      unmeasuredComponents: ['Button'],
    };

    const config = createTestConfig({ runs: 3, aggregate: 'median' });
    const report = buildReport(scenarios, coverage, config);

    expect(report).toHaveProperty('meta');
    expect(report.meta.runs).toBe(3);
    expect(report.meta.aggregate).toBe('median');
    expect(report.meta.generatedAt).toBeDefined();
    expect(report.scenarios).toBe(scenarios);
    expect(report.coverage).toBe(coverage);
  });

  it('generates a generatedAt timestamp that parses as valid ISO-8601', () => {
    const scenarios: IScenarioResult[] = [];
    const coverage: ICoverage = {
      totalComponents: 0,
      measuredComponents: 0,
      unmeasuredComponents: [],
    };
    const config = createTestConfig({ runs: 1, aggregate: 'mean' });

    const report = buildReport(scenarios, coverage, config);
    const generatedDate = new Date(report.meta.generatedAt);

    expect(generatedDate.getTime()).not.toBeNaN();
    expect(report.meta.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('writeReport', () => {
  it('writes the report as UTF-8 JSON with 2-space indentation and trailing newline', async () => {
    const scenarios: IScenarioResult[] = [
      {
        name: 'test-scenario',
        flagged: false,
      },
    ];

    const coverage: ICoverage = {
      totalComponents: 1,
      measuredComponents: 1,
      unmeasuredComponents: [],
    };

    const config = createTestConfig({ runs: 1, aggregate: 'median' });
    const report = buildReport(scenarios, coverage, config);
    const outDir = join(tempDir, 'write-test-1');
    const reportPath = await writeReport(report, outDir);

    const content = readFileSync(reportPath, 'utf-8');

    expect(content.endsWith('\n')).toBe(true);
    expect(() => {
      JSON.parse(content) as unknown;
    }).not.toThrow();

    const parsed: IReport = JSON.parse(content);

    expect(parsed.meta.runs).toBe(1);
    expect(parsed.scenarios).toEqual(scenarios);
  });

  it('round-trips: written report can be read back and parsed', async () => {
    const scenarios: IScenarioResult[] = [
      {
        name: 'scenario-a',
        compilerOff: { renderCount: 20, paintTimeMs: 100, loadTimeMs: 200 },
        compilerOn: { renderCount: 15, paintTimeMs: 90, loadTimeMs: 195 },
        delta: {
          renderCount: -5,
          renderCountPct: -25,
          paintTimeMs: -10,
          loadTimeMs: -5,
        },
        flagged: true,
      },
    ];

    const coverage: ICoverage = {
      totalComponents: 10,
      measuredComponents: 8,
      unmeasuredComponents: ['Comp1', 'Comp2'],
    };

    const config = createTestConfig({
      runs: 5,
      aggregate: 'trimmed',
      thresholds: { renderCountDeltaPct: 20, paintTimeDeltaMs: 50 },
    });

    const report = buildReport(scenarios, coverage, config);
    const outDir = join(tempDir, 'roundtrip-test');
    const reportPath = await writeReport(report, outDir);

    const content = readFileSync(reportPath, 'utf-8');
    const parsed: IReport = JSON.parse(content);

    expect(parsed).toEqual(report);
  });

  it('serializes a failed scenario with no delta, compilerOff, or compilerOn keys', async () => {
    const scenarios: IScenarioResult[] = [
      {
        name: 'failed-scenario',
        flagged: false,
        error: 'Scenario "failed-scenario" failed: selector not found',
      },
    ];

    const coverage: ICoverage = {
      totalComponents: 5,
      measuredComponents: 2,
      unmeasuredComponents: ['A', 'B', 'C'],
    };

    const config = createTestConfig();
    const report = buildReport(scenarios, coverage, config);
    const outDir = join(tempDir, 'failed-scenario-test');
    const reportPath = await writeReport(report, outDir);

    const content = readFileSync(reportPath, 'utf-8');
    const parsed: IReport = JSON.parse(content);

    const [scenario] = parsed.scenarios;

    if (!scenario) {
      throw new Error('Expected at least one scenario');
    }

    expect(scenario).toHaveProperty('name', 'failed-scenario');
    expect(scenario).toHaveProperty('flagged', false);
    expect(scenario).toHaveProperty('error');
    expect(scenario).not.toHaveProperty('delta');
    expect(scenario).not.toHaveProperty('compilerOff');
    expect(scenario).not.toHaveProperty('compilerOn');
  });

  it('creates a directory that does not exist yet', async () => {
    const scenarios: IScenarioResult[] = [];
    const coverage: ICoverage = {
      totalComponents: 0,
      measuredComponents: 0,
      unmeasuredComponents: [],
    };

    const config = createTestConfig({ runs: 1, aggregate: 'median' });
    const report = buildReport(scenarios, coverage, config);
    const newDir = join(tempDir, 'new-dir-1', 'nested', 'deep');
    const reportPath = await writeReport(report, newDir);

    expect(reportPath).toContain('new-dir-1/nested/deep/report.json');
  });

  it('overwrites an existing report.json', async () => {
    const scenarios1: IScenarioResult[] = [
      {
        name: 'first',
        flagged: false,
      },
    ];

    const coverage: ICoverage = {
      totalComponents: 1,
      measuredComponents: 1,
      unmeasuredComponents: [],
    };

    const config = createTestConfig();
    const report1 = buildReport(scenarios1, coverage, config);
    const outDir = join(tempDir, 'overwrite-test');
    const path1 = await writeReport(report1, outDir);

    const content1 = readFileSync(path1, 'utf-8');
    const parsed1: IReport = JSON.parse(content1);

    expect(parsed1.scenarios[0]?.name).toBe('first');

    const scenarios2: IScenarioResult[] = [
      {
        name: 'second',
        flagged: true,
      },
    ];

    const report2 = buildReport(scenarios2, coverage, config);
    const path2 = await writeReport(report2, outDir);

    expect(path2).toBe(path1);

    const content2 = readFileSync(path2, 'utf-8');
    const parsed2: IReport = JSON.parse(content2);

    expect(parsed2.scenarios[0]?.name).toBe('second');
  });

  it('returns an absolute path ending with report.json when outDir is already absolute', async () => {
    const reportPath = await writeReport(emptyReport(), join(tempDir, 'absolute-out-dir'));

    expect(isAbsolute(reportPath)).toBe(true);
    expect(reportPath.endsWith(REPORT_FILE_NAME)).toBe(true);
    expect(reportPath).toContain('absolute-out-dir');
  });

  it('returns an absolute path ending with report.json when outDir is relative', async () => {
    const originalCwd = process.cwd();

    // A relative `outDir` resolves against the cwd, so the cwd has to be somewhere
    // disposable — left alone, this case writes a stray directory into the repo.
    process.chdir(tempDir);

    try {
      const reportPath = await writeReport(emptyReport(), './relative-out-dir');

      expect(isAbsolute(reportPath)).toBe(true);
      expect(reportPath.endsWith(join('relative-out-dir', REPORT_FILE_NAME))).toBe(true);
    } finally {
      process.chdir(originalCwd);
    }
  });
});
