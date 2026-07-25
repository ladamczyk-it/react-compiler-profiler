import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { profile } from './profile.ts';
import { HTML_FILE_NAME } from './report/html.ts';
import { REPORT_FILE_NAME } from './report/json.ts';
import { FIXTURE_ROOT } from './test-support/fixture.ts';

import type { IProfileResult, IReport } from './types.ts';

/** Two Vite builds, two servers and two browser sessions in one call. */
const PROFILE_TIMEOUT_MS = 240_000;

let outDir: string;
let originalCwd: string;
let result: IProfileResult;

/** The report as it was actually written to disk, not the one held in memory. */
const readWrittenReport = (): IReport =>
  JSON.parse(readFileSync(join(outDir, REPORT_FILE_NAME), 'utf8')) as IReport;

beforeAll(async () => {
  originalCwd = process.cwd();
  outDir = mkdtempSync(join(tmpdir(), 'profiler-e2e-'));

  // `loadConfig` discovers `profiler.config.*` from the cwd, so the whole flow is
  // driven exactly the way the CLI drives it — from the app's own directory.
  process.chdir(FIXTURE_ROOT);

  result = await profile({ runs: 1, out: outDir });
}, PROFILE_TIMEOUT_MS);

afterAll(() => {
  process.chdir(originalCwd);
  rmSync(outDir, { recursive: true, force: true });
});

describe('profile — end to end against the fixture app', () => {
  it('reports both scenarios from the discovered config, in config order', () => {
    expect(result.report.scenarios.map((scenario) => scenario.name)).toStrictEqual([
      'dashboard-tick',
      'settings',
    ]);
  });

  it('measures both builds for every scenario, with no failures', () => {
    for (const scenario of result.report.scenarios) {
      expect(scenario.error).toBeUndefined();
      expect(scenario.compilerOff?.renderCount).toBeGreaterThan(0);
      expect(scenario.compilerOn?.renderCount).toBeGreaterThan(0);
      expect(scenario.delta).toBeDefined();
    }
  });

  it('carries the CLI override and the config’s aggregate into meta', () => {
    expect(result.report.meta.runs).toBe(1);
    expect(result.report.meta.aggregate).toBe('median');
    expect(new Date(result.report.meta.generatedAt).getTime()).not.toBeNaN();
  });

  it('writes the same report to report.json under the requested outDir', () => {
    expect(result.outDir).toBe(outDir);
    expect(readWrittenReport()).toStrictEqual(result.report);
  });

  it('emits no variance warnings at runs: 1 — a lone run has no spread to estimate', () => {
    expect(result.warnings).toStrictEqual([]);
  });

  it('finds the compiled build doing strictly less rendering on the tick scenario', () => {
    const tick = result.report.scenarios.find((scenario) => scenario.name === 'dashboard-tick');

    // The whole premise of the tool: `ExpensiveList` re-renders on an unrelated
    // state change without the compiler, and should not with it. Render counts
    // are deterministic, so this is an exact comparison, not a timing one.
    expect(tick?.delta?.renderCount).toBeLessThan(0);
    expect(tick?.delta?.renderCountPct).toBeLessThan(0);
  });

  it('reports real coverage, not a stub', () => {
    // Between them the two scenarios render every component the fixture has, so
    // this asserts both halves: discovery found them, and the run measured them.
    expect(result.report.coverage).toStrictEqual({
      totalComponents: 4,
      measuredComponents: 4,
      unmeasuredComponents: [],
    });
  });

  it(
    'writes a report.html that opens from file:// with no console errors and no network',
    async () => {
      const browser = await chromium.launch();
      const consoleErrors: string[] = [];
      const externalRequests: string[] = [];

      try {
        const page = await browser.newPage();

        page.on('console', (message) => {
          if (message.type() === 'error') {
            consoleErrors.push(message.text());
          }
        });
        page.on('pageerror', (error) => consoleErrors.push(error.message));
        page.on('request', (request) => {
          // The document itself is a file:// request; anything else means the
          // "self-contained, no outbound requests" promise is broken.
          if (!request.url().startsWith('file://')) {
            externalRequests.push(request.url());
          }
        });

        await page.goto(pathToFileURL(join(outDir, HTML_FILE_NAME)).href);

        expect(consoleErrors).toStrictEqual([]);
        expect(externalRequests).toStrictEqual([]);
        // Proof the page actually rendered the report rather than a blank shell.
        expect(await page.textContent('body')).toContain('dashboard-tick');
      } finally {
        await browser.close();
      }
    },
    PROFILE_TIMEOUT_MS
  );

  it('agrees with itself on whether the run passed', () => {
    const flagged = result.report.scenarios.some((scenario) => scenario.flagged);
    const failed = result.report.scenarios.some((scenario) => scenario.error !== undefined);

    expect(result.passed).toBe(!flagged && !failed);
  });
});

describe('profile — a scenario that cannot run', () => {
  it(
    'still completes the run, records the failure, and does not pass',
    async () => {
      const workDir = mkdtempSync(join(tmpdir(), 'profiler-e2e-broken-'));
      // A config of its own, discovered from its own cwd, so it can point `root`
      // back at the fixture app while carrying a scenario that cannot succeed.
      const config = [
        `export default {`,
        `  root: ${JSON.stringify(FIXTURE_ROOT)},`,
        `  runs: 1,`,
        `  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },`,
        `  scenarios: [`,
        `    { name: 'reachable', route: '#/dashboard', steps: [] },`,
        `    { name: 'unreachable', route: '#/dashboard', steps: [`,
        `      { action: 'click', selector: '###not>>>a:::valid[[selector' },`,
        `    ] },`,
        `  ],`,
        `};`,
        ``,
      ].join('\n');

      writeFileSync(join(workDir, 'profiler.config.mjs'), config, 'utf8');
      process.chdir(workDir);

      try {
        const broken = await profile({ out: join(workDir, 'report') });
        const scenarios = Object.fromEntries(
          broken.report.scenarios.map((scenario) => [scenario.name, scenario])
        );

        expect(scenarios['unreachable']?.error).toContain('unreachable');
        expect(scenarios['unreachable']?.delta).toBeUndefined();
        expect(scenarios['reachable']?.error).toBeUndefined();
        expect(scenarios['reachable']?.delta).toBeDefined();
        expect(broken.passed).toBe(false);
      } finally {
        process.chdir(FIXTURE_ROOT);
        rmSync(workDir, { recursive: true, force: true });
      }
    },
    PROFILE_TIMEOUT_MS
  );
});
