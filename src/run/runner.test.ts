import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

import { chromium } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildBoth } from '../build/build.ts';
import { serve } from '../build/serve.ts';
import { FIXTURE_ROOT } from '../test-support/fixture.ts';

import { runBuild } from './runner.ts';

import type { IResolvedConfig, IScenario, IStaticServer } from '../types.ts';
import type { ServerResponse } from 'node:http';
import type { Browser } from 'playwright';

/** Two Vite builds are slow enough that the default 5s timeout is not survivable. */
const SETUP_TIMEOUT_MS = 180_000;

/** Several page loads per test, run sequentially on purpose — allow room for that. */
const TEST_TIMEOUT_MS = 30_000;

/** A resolved config with no cooldown, pointed at the fixture app's output dir. */
const configFor = (outDir: string, scenarios: IScenario[], runs = 1): IResolvedConfig => ({
  scenarios,
  thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },
  runs,
  aggregate: 'median',
  outDir,
  root: FIXTURE_ROOT,
  bundler: 'vite',
});

/** Mounts the dashboard, then clicks the tick button — a scenario with a real render delta. */
const dashboardTick: IScenario = {
  name: 'dashboard-tick',
  route: '#/dashboard',
  steps: [{ action: 'click', selector: '[data-testid="tick-button"]' }],
};

/** Mounts the dashboard and does nothing else. */
const dashboardMount: IScenario = {
  name: 'dashboard-mount',
  route: '#/dashboard',
  steps: [],
};

/** Mounts settings and waits for its own content, proving the hash route actually loaded. */
const settingsOnly: IScenario = {
  name: 'settings-only',
  route: '#/settings',
  steps: [{ action: 'wait', selector: '[data-testid="theme-select"]' }],
};

/**
 * A step that fails immediately rather than after Playwright's 30s actionability
 * timeout: malformed selector syntax is rejected while parsing, before any
 * "wait for element" polling starts. This keeps the failure-isolation test fast
 * without changing anything about the production `runStep`/`click` path it exercises.
 */
const brokenScenario: IScenario = {
  name: 'broken-selector',
  route: '#/dashboard',
  steps: [{ action: 'click', selector: '###not>>>a:::valid[[selector' }],
};

/** A document with no application script, so React never boots on the page. */
const REACT_FREE_DOCUMENT =
  '<!doctype html><html lang="en"><body><div id="root"></div></body></html>';

/**
 * Fronts the real static server — every asset is passed through untouched — but
 * hands back a React-free page from the **second** document request onward.
 *
 * That is the one failure that lands in `capturePage` rather than in a step, so a
 * scenario succeeds on its first run and fails on its second. It is how the
 * short-`runs`-array case {@link IScenarioMeasurement} documents gets exercised;
 * against a wholly static fixture there is nothing that can fail only later.
 */
const serveDegradingOnSecondLoad = (upstream: string): Promise<IStaticServer> => {
  let documents = 0;

  const passThrough = async (path: string, res: ServerResponse): Promise<void> => {
    const response = await fetch(`${upstream}${path}`);
    const body = new Uint8Array(await response.arrayBuffer());

    res.writeHead(response.status, {
      'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
    });
    res.end(body);
  };

  return new Promise((resolvePromise, reject) => {
    const degrading = createServer((req, res) => {
      const path = req.url ?? '/';
      // Documents are the extension-less requests; `/assets/index-<hash>.js` is not one.
      const isDocument = extname(path) === '';

      if (isDocument) {
        documents += 1;
      }

      if (isDocument && documents > 1) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(REACT_FREE_DOCUMENT);

        return;
      }

      passThrough(path, res).catch(() => {
        res.writeHead(502);
        res.end();
      });
    });

    degrading.once('error', reject);

    degrading.listen({ port: 0, host: '127.0.0.1' }, () => {
      const address = degrading.address();

      if (address === null || typeof address === 'string') {
        reject(new Error('Could not read back the degrading server’s port.'));

        return;
      }

      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => {
          degrading.closeAllConnections();

          return new Promise((resolveClose) => {
            degrading.close(() => {
              resolveClose();
            });
          });
        },
      });
    });
  });
};

let outDir: string;
let baseUrl: string;
let server: IStaticServer;

/** Milliseconds `runBuild` took for `config` — the timing tests compare two of these. */
const timeRunBuild = async (config: IResolvedConfig): Promise<number> => {
  const startedAt = Date.now();

  await runBuild(baseUrl, 'compilerOff', config);

  return Date.now() - startedAt;
};

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'profiler-runner-'));

  const outputs = await buildBoth(configFor(outDir, []));

  server = await serve(outputs.compilerOff.outDir);
  ({ baseUrl } = server);
}, SETUP_TIMEOUT_MS);

afterAll(async () => {
  await server?.close();
  rmSync(outDir, { recursive: true, force: true });
});

describe('runBuild — shape and echoed fields', () => {
  it(
    'produces one measurement per scenario, in config order, with runs-many clean metrics each',
    async () => {
      const config = configFor(outDir, [dashboardTick, settingsOnly], 2);
      const result = await runBuild(baseUrl, 'compilerOff', config);

      expect(result.variant).toBe('compilerOff');
      expect(result.baseUrl).toBe(baseUrl);
      expect(result.scenarios).toHaveLength(2);
      expect(result.scenarios.map((scenario) => scenario.name)).toStrictEqual([
        'dashboard-tick',
        'settings-only',
      ]);

      for (const measurement of result.scenarios) {
        expect(measurement.error).toBeUndefined();
        expect(measurement.runs).toHaveLength(2);

        for (const metrics of measurement.runs) {
          expect(metrics.renderCount).toBeGreaterThan(0);
        }
      }
    },
    TEST_TIMEOUT_MS
  );
});

describe('runBuild — failure isolation', () => {
  it(
    'records an error naming the failing scenario, leaves the other scenario clean, and does not retry the failure',
    async () => {
      const config = configFor(outDir, [dashboardMount, brokenScenario], 3);
      const result = await runBuild(baseUrl, 'compilerOff', config);

      const good = result.scenarios.find((scenario) => scenario.name === 'dashboard-mount');
      const broken = result.scenarios.find((scenario) => scenario.name === 'broken-selector');

      expect(good).toBeDefined();
      expect(good?.error).toBeUndefined();
      expect(good?.runs).toHaveLength(3);

      expect(broken).toBeDefined();
      expect(broken?.error).toMatch(/broken-selector/);
      // Attempted once, on the first run, then skipped — not retried for runs 2 and 3.
      expect(broken?.runs).toHaveLength(0);
    },
    TEST_TIMEOUT_MS
  );
});

describe('runBuild — a scenario that breaks partway through', () => {
  it(
    'keeps the runs it already completed and stops attempting it',
    async () => {
      const degrading = await serveDegradingOnSecondLoad(baseUrl);

      try {
        const config = configFor(outDir, [dashboardMount], 3);
        const result = await runBuild(degrading.baseUrl, 'compilerOff', config);
        const [measurement] = result.scenarios;

        expect(measurement?.runs).toHaveLength(1);
        expect(measurement?.runs[0]?.renderCount).toBeGreaterThan(0);
        expect(measurement?.error).toMatch(/dashboard-mount/);
        expect(measurement?.error).toMatch(/never registered/);
      } finally {
        await degrading.close();
      }
    },
    TEST_TIMEOUT_MS
  );
});

describe('runBuild — configured pauses', () => {
  /** Two scenarios, one run: two cooldowns and two settle delays per call. */
  const pair = [dashboardMount, settingsOnly];

  /**
   * Both tests below are differential — a pause is only detectable against the
   * same work done without it, since page loads dominate the wall clock.
   *
   * Two pauses per call means `2 × PAUSE_MS` of expected difference, and the
   * assertion demands only 60% of that. Browser launch and page loads have been
   * observed to vary by ~300ms between two identical calls, so the floor sits
   * well clear of the noise rather than a hair above it.
   */
  const PAUSE_MS = 1000;
  const MIN_OBSERVED_MS = 1200;

  let baselineMs: number;

  beforeAll(async () => {
    baselineMs = await timeRunBuild(configFor(outDir, pair, 1));
  }, TEST_TIMEOUT_MS);

  it(
    'waits cooldown.betweenScenariosMs after each scenario',
    async () => {
      const config = configFor(outDir, pair, 1);

      config.cooldown.betweenScenariosMs = PAUSE_MS;

      expect((await timeRunBuild(config)) - baselineMs).toBeGreaterThanOrEqual(MIN_OBSERVED_MS);
    },
    TEST_TIMEOUT_MS
  );

  it(
    'waits a scenario’s delayAfterMs before capturing it',
    async () => {
      const config = configFor(
        outDir,
        pair.map((scenario) => ({ ...scenario, delayAfterMs: PAUSE_MS })),
        1
      );

      expect((await timeRunBuild(config)) - baselineMs).toBeGreaterThanOrEqual(MIN_OBSERVED_MS);
    },
    TEST_TIMEOUT_MS
  );
});

describe('runBuild — scenarios genuinely affect what is measured', () => {
  it(
    'runs scenarios in configured order and measures more renders where steps cause more renders',
    async () => {
      const config = configFor(outDir, [dashboardTick, dashboardMount], 1);
      const result = await runBuild(baseUrl, 'compilerOff', config);

      expect(result.scenarios.map((scenario) => scenario.name)).toStrictEqual([
        'dashboard-tick',
        'dashboard-mount',
      ]);

      const tickRenders = result.scenarios[0]?.runs[0]?.renderCount;
      const mountRenders = result.scenarios[1]?.runs[0]?.renderCount;

      expect(tickRenders).toBeDefined();
      expect(mountRenders).toBeDefined();
      expect(tickRenders as number).toBeGreaterThan(mountRenders as number);
    },
    TEST_TIMEOUT_MS
  );
});

describe('runBuild — browser teardown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    'closes the browser it launched once runBuild resolves',
    async () => {
      const launchSpy = vi.spyOn(chromium, 'launch');
      const config = configFor(outDir, [dashboardMount], 1);

      await runBuild(baseUrl, 'compilerOff', config);

      expect(launchSpy).toHaveBeenCalledTimes(1);

      const launchedBrowser = (await launchSpy.mock.results[0]?.value) as Browser | undefined;

      expect(launchedBrowser?.isConnected()).toBe(false);
    },
    TEST_TIMEOUT_MS
  );

  it('never obtains a browser to leak when the launch itself fails', async () => {
    const launchError = new Error('simulated launch failure');

    vi.spyOn(chromium, 'launch').mockRejectedValueOnce(launchError);

    const config = configFor(outDir, [dashboardMount], 1);

    // No browser was created on this path, so there is nothing for `runBuild`'s
    // `finally` to close — the rejection itself is the honest assertion here.
    await expect(runBuild(baseUrl, 'compilerOff', config)).rejects.toThrow(
      'simulated launch failure'
    );
  });
});
