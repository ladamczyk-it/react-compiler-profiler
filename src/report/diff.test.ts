import { describe, expect, it } from 'vitest';

import { aggregateMetrics, diffScenarios } from './diff.ts';

import type {
  IBuildMeasurement,
  IMetrics,
  IResolvedConfig,
  IScenario,
  IScenarioMeasurement,
  IScenarioResult,
  TAggregate,
} from '../types.ts';

/** Builds an {@link IMetrics}, defaulting `loadTimeMs` so tests can stay terse. */
const metrics = (renderCount: number, paintTimeMs: number, loadTimeMs = 500): IMetrics => ({
  renderCount,
  paintTimeMs,
  loadTimeMs,
});

/** Builds an {@link IScenarioMeasurement} with successful runs and no error. */
const measurement = (
  name: string,
  runs: IMetrics[],
  components: string[] = []
): IScenarioMeasurement => ({
  name,
  runs,
  components,
});

/** Builds a failed {@link IScenarioMeasurement}, optionally with partial runs. */
const failedMeasurement = (
  name: string,
  error: string,
  runs: IMetrics[] = []
): IScenarioMeasurement => ({
  name,
  runs,
  components: [],
  error,
});

/** Builds an {@link IBuildMeasurement} for the given variant. */
const build = (
  variant: 'compilerOff' | 'compilerOn',
  scenarios: IScenarioMeasurement[]
): IBuildMeasurement => ({
  variant,
  baseUrl: 'http://127.0.0.1:0',
  scenarios,
});

/** Builds a minimal {@link IScenario} — steps are irrelevant to diffing. */
const scenario = (name: string): IScenario => ({ name, route: '/', steps: [] });

/** Builds an {@link IResolvedConfig} with sane defaults, overridable per test. */
const config = (
  scenarios: IScenario[],
  overrides: {
    renderCountDeltaPct?: number;
    paintTimeDeltaMs?: number;
    aggregate?: TAggregate;
  } = {}
): IResolvedConfig => ({
  scenarios,
  thresholds: {
    renderCountDeltaPct: overrides.renderCountDeltaPct ?? 10,
    paintTimeDeltaMs: overrides.paintTimeDeltaMs ?? 50,
  },
  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },
  runs: 3,
  aggregate: overrides.aggregate ?? 'mean',
  outDir: 'profiler-report',
  root: '.',
  bundler: 'vite',
});

describe('aggregateMetrics', () => {
  it('aggregates each metric independently with the given strategy', () => {
    const runs = [metrics(10, 100, 500), metrics(20, 200, 600), metrics(30, 300, 700)];

    expect(aggregateMetrics(runs, 'mean')).toEqual({
      renderCount: 20,
      paintTimeMs: 200,
      loadTimeMs: 600,
    });
  });

  it('does not let a mean-moving outlier move a median aggregation', () => {
    // Two typical runs and one wild outlier — median ignores the outlier entirely,
    // whereas a mean would be dragged far from the typical value.
    const runs = [metrics(10, 100), metrics(11, 110), metrics(900, 900)];
    const aggregated = aggregateMetrics(runs, 'median');

    expect(aggregated).toEqual({ renderCount: 11, paintTimeMs: 110, loadTimeMs: 500 });
  });
});

describe('diffScenarios — zero delta', () => {
  it('produces all-zero deltas and flagged: false for identical sides', () => {
    const cfg = config([scenario('home')]);
    const off = build('compilerOff', [measurement('home', [metrics(10, 100)])]);
    const on = build('compilerOn', [measurement('home', [metrics(10, 100)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result).toEqual({
      name: 'home',
      compilerOff: metrics(10, 100),
      compilerOn: metrics(10, 100),
      delta: { renderCount: 0, renderCountPct: 0, paintTimeMs: 0, loadTimeMs: 0 },
      flagged: false,
    });
  });
});

describe('diffScenarios — improvement', () => {
  it('gives negative deltas and flags when the threshold is crossed', () => {
    const cfg = config([scenario('cart')], { renderCountDeltaPct: 10, paintTimeDeltaMs: 50 });
    const off = build('compilerOff', [measurement('cart', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('cart', [metrics(50, 100)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta).toEqual({
      renderCount: -50,
      renderCountPct: -50,
      paintTimeMs: -100,
      loadTimeMs: 0,
    });
    expect(result?.flagged).toBe(true);
  });
});

describe('diffScenarios — regression', () => {
  it('gives positive deltas and flags when the threshold is crossed', () => {
    const cfg = config([scenario('cart')], { renderCountDeltaPct: 10, paintTimeDeltaMs: 50 });
    const off = build('compilerOff', [measurement('cart', [metrics(50, 100)])]);
    const on = build('compilerOn', [measurement('cart', [metrics(100, 200)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta).toEqual({
      renderCount: 50,
      renderCountPct: 100,
      paintTimeMs: 100,
      loadTimeMs: 0,
    });
    expect(result?.flagged).toBe(true);
  });
});

describe('diffScenarios — threshold boundary', () => {
  it('flags on render-count delta exactly at the threshold, alone', () => {
    // Baseline 100 renders, threshold 10% -> exactly 10 renders is the boundary.
    // Paint stays flat so only the render-count threshold can cause the flag.
    const cfg = config([scenario('s')], { renderCountDeltaPct: 10, paintTimeDeltaMs: 1000 });
    const off = build('compilerOff', [measurement('s', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('s', [metrics(110, 200)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.renderCountPct).toBe(10);
    expect(result?.flagged).toBe(true);
  });

  it('does not flag on render-count delta a hair under the threshold, alone', () => {
    const cfg = config([scenario('s')], { renderCountDeltaPct: 10, paintTimeDeltaMs: 1000 });
    const off = build('compilerOff', [measurement('s', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('s', [metrics(109.9, 200)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.renderCountPct).toBeCloseTo(9.9, 5);
    expect(result?.flagged).toBe(false);
  });

  it('flags on paint-time delta exactly at the threshold, alone', () => {
    // Render count stays flat so only the paint threshold can cause the flag.
    const cfg = config([scenario('s')], { renderCountDeltaPct: 1000, paintTimeDeltaMs: 50 });
    const off = build('compilerOff', [measurement('s', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('s', [metrics(100, 250)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.paintTimeMs).toBe(50);
    expect(result?.flagged).toBe(true);
  });

  it('does not flag on paint-time delta a hair under the threshold, alone', () => {
    const cfg = config([scenario('s')], { renderCountDeltaPct: 1000, paintTimeDeltaMs: 50 });
    const off = build('compilerOff', [measurement('s', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('s', [metrics(100, 249.9)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.paintTimeMs).toBeCloseTo(49.9, 5);
    expect(result?.flagged).toBe(false);
  });

  it('flags on a negative (improving) delta that reaches the threshold in magnitude', () => {
    const cfg = config([scenario('s')], { renderCountDeltaPct: 10, paintTimeDeltaMs: 1000 });
    const off = build('compilerOff', [measurement('s', [metrics(100, 200)])]);
    const on = build('compilerOn', [measurement('s', [metrics(90, 200)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.renderCountPct).toBe(-10);
    expect(result?.flagged).toBe(true);
  });
});

describe('diffScenarios — aggregation is honest', () => {
  it('uses the median, not the mean, so an outlier run does not move the result', () => {
    const cfg = config([scenario('s')], { aggregate: 'median' });
    const off = build('compilerOff', [
      measurement('s', [metrics(10, 100), metrics(11, 110), metrics(900, 900)]),
    ]);
    const on = build('compilerOn', [
      measurement('s', [metrics(10, 100), metrics(11, 110), metrics(12, 120)]),
    ]);

    const [result] = diffScenarios(off, on, cfg);

    // Median of [10, 11, 900] is 11; a mean would be ~307, wildly different.
    expect(result?.compilerOff).toEqual({ renderCount: 11, paintTimeMs: 110, loadTimeMs: 500 });
    expect(result?.compilerOn).toEqual({ renderCount: 11, paintTimeMs: 110, loadTimeMs: 500 });
    expect(result?.delta).toEqual({
      renderCount: 0,
      renderCountPct: 0,
      paintTimeMs: 0,
      loadTimeMs: 0,
    });
  });

  it('changes the reported numbers when the strategy changes, not just the metadata', () => {
    // Same multi-run input, only `aggregate` differs: mean is dragged by the
    // outlier while median ignores it, so the two strategies must report
    // different metrics and deltas — proof the flag reaches the numbers, not
    // only `report.meta`.
    const off = build('compilerOff', [
      measurement('s', [metrics(10, 100), metrics(11, 110), metrics(900, 900)]),
    ]);
    const on = build('compilerOn', [measurement('s', [metrics(10, 100)])]);

    const [byMean] = diffScenarios(off, on, config([scenario('s')], { aggregate: 'mean' }));
    const [byMedian] = diffScenarios(off, on, config([scenario('s')], { aggregate: 'median' }));

    // Mean of [10, 11, 900] is 307; median is 11.
    expect(byMean?.compilerOff?.renderCount).toBe(307);
    expect(byMedian?.compilerOff?.renderCount).toBe(11);
    expect(byMean?.delta?.renderCount).not.toBe(byMedian?.delta?.renderCount);
  });
});

describe('diffScenarios — failure cases', () => {
  it('reports an error naming the side and reason when one side carries an error', () => {
    const cfg = config([scenario('cart')]);
    const off = build('compilerOff', [measurement('cart', [metrics(10, 100)])]);
    // Phrased the way `runner.ts` actually phrases it, so the assertion below
    // catches this layer re-wrapping a message that already names the scenario.
    const on = build('compilerOn', [
      failedMeasurement('cart', 'Scenario "cart" failed: selector not found'),
    ]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.compilerOff).toBeUndefined();
    expect(result?.compilerOn).toBeUndefined();
    expect(result?.delta).toBeUndefined();
    expect(result?.flagged).toBe(false);
    expect(result?.error).toBe('compiler-on: Scenario "cart" failed: selector not found');
  });

  it('reports both sides when both carry an error', () => {
    const cfg = config([scenario('cart')]);
    const off = build('compilerOff', [failedMeasurement('cart', 'timeout')]);
    const on = build('compilerOn', [failedMeasurement('cart', 'crashed')]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.flagged).toBe(false);
    expect(result?.error).toContain('compiler-off');
    expect(result?.error).toContain('timeout');
    expect(result?.error).toContain('compiler-on');
    expect(result?.error).toContain('crashed');
  });

  it('treats a measurement with empty runs and no error as unusable', () => {
    const cfg = config([scenario('cart')]);
    const off = build('compilerOff', [measurement('cart', [metrics(10, 100)])]);
    const on = build('compilerOn', [measurement('cart', [])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.error).toContain('compiler-on');
    expect(result?.error).toContain('no runs');
  });

  it('treats a scenario absent from a build entirely as unusable, distinctly from empty runs', () => {
    const cfg = config([scenario('cart')]);
    const off = build('compilerOff', [measurement('cart', [metrics(10, 100)])]);
    const on = build('compilerOn', []); // 'cart' never measured on this build

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.error).toContain('compiler-on');
    expect(result?.error).toContain('never measured');
  });

  it('ignores partial runs on a side that also carries an error', () => {
    const cfg = config([scenario('cart')]);
    const off = build('compilerOff', [measurement('cart', [metrics(10, 100)])]);
    // This measurement has 2 completed runs but still broke partway through.
    const on = build('compilerOn', [
      failedMeasurement('cart', 'browser crashed', [metrics(999, 999), metrics(999, 999)]),
    ]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.compilerOn).toBeUndefined();
    expect(result?.delta).toBeUndefined();
    expect(result?.error).toContain('browser crashed');
  });
});

describe('diffScenarios — zero baseline', () => {
  it('gives 0 for 0 -> 0 renders', () => {
    const cfg = config([scenario('s')]);
    const off = build('compilerOff', [measurement('s', [metrics(0, 100)])]);
    const on = build('compilerOn', [measurement('s', [metrics(0, 100)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.renderCountPct).toBe(0);
  });

  it('gives +100 for 0 -> n renders, and the value is finite and JSON-safe', () => {
    const cfg = config([scenario('s')]);
    const off = build('compilerOff', [measurement('s', [metrics(0, 100)])]);
    const on = build('compilerOn', [measurement('s', [metrics(5, 100)])]);

    const [result] = diffScenarios(off, on, cfg);

    expect(result?.delta?.renderCountPct).toBe(100);
    expect(Number.isFinite(result?.delta?.renderCountPct)).toBe(true);

    const serialized = JSON.parse(JSON.stringify(result)) as IScenarioResult;

    expect(serialized.delta?.renderCountPct).toBe(100);
    expect(serialized.delta?.renderCountPct).not.toBeNull();
  });
});

describe('diffScenarios — ordering', () => {
  it('follows config.scenarios order, not the measurement arrays order', () => {
    const cfg = config([scenario('alpha'), scenario('beta'), scenario('gamma')]);
    // Measurements deliberately out of order relative to config.scenarios.
    const off = build('compilerOff', [
      measurement('gamma', [metrics(3, 30)]),
      measurement('alpha', [metrics(1, 10)]),
      measurement('beta', [metrics(2, 20)]),
    ]);
    const on = build('compilerOn', [
      measurement('beta', [metrics(2, 20)]),
      measurement('gamma', [metrics(3, 30)]),
      measurement('alpha', [metrics(1, 10)]),
    ]);

    const results = diffScenarios(off, on, cfg);

    expect(results.map((result) => result.name)).toEqual(['alpha', 'beta', 'gamma']);
  });
});
