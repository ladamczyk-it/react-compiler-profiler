import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildBoth } from '../build/build.ts';
import { serve } from '../build/serve.ts';
import { FIXTURE_ROOT } from '../test-support/fixture.ts';

import { capturePage, installRenderInstrumentation } from './metrics.ts';
import { runSteps } from './steps.ts';

import type { IResolvedConfig, IStaticServer, TBuildVariant, TStep } from '../types.ts';
import type { Browser, Page } from 'playwright';

/** Two Vite builds plus a browser launch; nowhere near the default 5s timeout. */
const SETUP_TIMEOUT_MS = 180_000;

const configFor = (outDir: string): IResolvedConfig => ({
  scenarios: [],
  thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },
  runs: 1,
  aggregate: 'median',
  outDir,
  root: FIXTURE_ROOT,
  bundler: 'vite',
});

let outDir: string;
let browser: Browser;
const servers = {} as Record<TBuildVariant, IStaticServer>;
const openPages: Page[] = [];

/** A fresh instrumented page, already on `route` of the given build. */
const openPage = async (variant: TBuildVariant, route = '/dashboard'): Promise<Page> => {
  const page = await browser.newPage();

  openPages.push(page);
  await installRenderInstrumentation(page);
  await page.goto(`${servers[variant].baseUrl}/#${route}`);
  await page.waitForSelector('[data-testid="nav-dashboard"]');

  return page;
};

/**
 * The fixture's own in-component counters — an oracle independent of the fiber
 * walk, so the two can be checked against each other.
 */
const fixtureTally = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(
    () => (globalThis as unknown as Record<string, Record<string, number>>)['__RENDER_LOG__'] ?? {}
  );

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'profiler-metrics-'));

  const outputs = await buildBoth(configFor(outDir));

  servers.compilerOff = await serve(outputs.compilerOff.outDir);
  servers.compilerOn = await serve(outputs.compilerOn.outDir);
  browser = await chromium.launch();
}, SETUP_TIMEOUT_MS);

afterAll(async () => {
  await Promise.all(openPages.map(async (page) => page.close()));
  await browser?.close();
  await Promise.all(Object.values(servers).map(async (server) => server.close()));
  rmSync(outDir, { recursive: true, force: true });
});

describe('capturePage — page-level metrics', () => {
  it('reports paint and load timings for a loaded document', async () => {
    const { metrics } = await capturePage(await openPage('compilerOff'));

    expect(metrics.paintTimeMs).toBeGreaterThan(0);
    expect(metrics.loadTimeMs).toBeGreaterThan(0);
  });

  it('counts the mount renders and attributes them per component', async () => {
    const { metrics, byComponent } = await capturePage(await openPage('compilerOff'));

    expect(metrics.renderCount).toBeGreaterThan(0);
    expect(Object.keys(byComponent).sort()).toStrictEqual(['App', 'Dashboard', 'ExpensiveList']);
  });

  it('agrees with the fixture’s own in-component counters', async () => {
    const page = await openPage('compilerOff');
    const { byComponent } = await capturePage(page);

    expect(byComponent).toStrictEqual(await fixtureTally(page));
  });

  it('throws a diagnosable error when the instrumentation was never installed', async () => {
    const page = await browser.newPage();

    openPages.push(page);
    await page.goto(`${servers.compilerOff.baseUrl}/#/dashboard`);

    await expect(capturePage(page)).rejects.toThrow(/never registered/);
  });

  it('waits for the first commit when React injected before committing', async () => {
    const page = await browser.newPage();

    openPages.push(page);
    await installRenderInstrumentation(page);
    const html = `<!doctype html><html><body>
      <div id="ssr-ready">SSR HTML</div>
      <script>
        const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
        const id = hook.inject({});
        setTimeout(() => {
          function DeferredApp() {}
          hook.onCommitFiberRoot(id, {
            current: { type: DeferredApp, child: null, sibling: null, alternate: null, flags: 1 },
          });
        }, 50);
      </script>
    </body></html>`;
    await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    const { metrics, byComponent } = await capturePage(page);

    expect(metrics.renderCount).toBe(1);
    expect(byComponent).toStrictEqual({ DeferredApp: 1 });
  });
});

describe('capturePage — counting across interactions', () => {
  it('accumulates renders caused by steps after the initial mount', async () => {
    const page = await openPage('compilerOff');
    const mount = await capturePage(page);

    await runSteps(page, [{ action: 'click', selector: '[data-testid="tick-button"]' }], '');
    await page.waitForFunction(() => true);

    const after = await capturePage(page);

    expect(after.metrics.renderCount).toBeGreaterThan(mount.metrics.renderCount);
    expect(after.byComponent).toStrictEqual(await fixtureTally(page));
  });

  it('resets the counters on navigation, so a goto starts a fresh document', async () => {
    const page = await openPage('compilerOff');

    await runSteps(page, [{ action: 'click', selector: '[data-testid="tick-button"]' }], '');

    const before = await capturePage(page);

    // A distinct path, not just a new hash: a hash change is a same-document
    // navigation, which would neither reload the app nor re-run the init script.
    await runSteps(
      page,
      [
        { action: 'goto', url: '/fresh' },
        { action: 'wait', selector: '[data-testid="nav-dashboard"]' },
      ],
      servers.compilerOff.baseUrl
    );

    const after = await capturePage(page);

    expect(after.metrics.renderCount).toBeLessThan(before.metrics.renderCount);
    expect(after.byComponent).toStrictEqual(await fixtureTally(page));
  });
});

describe('capturePage — compiler-on versus compiler-off', () => {
  /** The unrelated state bump the compiler should keep out of `ExpensiveList`. */
  const tick: TStep[] = [{ action: 'click', selector: '[data-testid="tick-button"]' }];

  it('measures fewer renders on the compiled build for an unrelated state change', async () => {
    const rendersFor = async (variant: TBuildVariant): Promise<number> => {
      const page = await openPage(variant);
      const mount = await capturePage(page);

      await runSteps(page, tick, '');
      await page.waitForSelector('[data-testid="tick-button"]:has-text("1")');

      return (await capturePage(page)).metrics.renderCount - mount.metrics.renderCount;
    };

    const off = await rendersFor('compilerOff');
    const on = await rendersFor('compilerOn');

    expect(off).toBeGreaterThan(on);
  });
});
