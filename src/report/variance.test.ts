import { describe, expect, it } from 'vitest';

import { collectVarianceWarnings, HIGH_VARIANCE_THRESHOLD } from './variance.ts';

import type { IBuildMeasurement, IMetrics, IScenarioMeasurement, TBuildVariant } from '../types.ts';

/** Builds an {@link IMetrics}, defaulting `loadTimeMs` so tests can stay terse. */
const metrics = (renderCount: number, paintTimeMs: number, loadTimeMs = 500): IMetrics => ({
  renderCount,
  paintTimeMs,
  loadTimeMs,
});

/** Builds a successful {@link IScenarioMeasurement}. */
const measurement = (name: string, runs: IMetrics[]): IScenarioMeasurement => ({
  name,
  runs,
  components: [],
});

/** Builds an {@link IBuildMeasurement} for the given variant. */
const build = (variant: TBuildVariant, scenarios: IScenarioMeasurement[]): IBuildMeasurement => ({
  variant,
  baseUrl: 'http://127.0.0.1:0',
  scenarios,
});

describe('collectVarianceWarnings', () => {
  it('warns, naming the scenario and build, when a metric is too noisy', () => {
    const off = build('compilerOff', [measurement('tick', [metrics(10, 100), metrics(900, 100)])]);

    const [warning, ...rest] = collectVarianceWarnings([off]);

    expect(rest).toHaveLength(0);
    expect(warning).toContain('"tick"');
    expect(warning).toContain('compiler-off');
    expect(warning).toContain('renderCount');
    expect(warning).toContain('unreliable');
  });

  it('names every noisy metric for a scenario in one warning', () => {
    const off = build('compilerOff', [measurement('tick', [metrics(10, 10), metrics(900, 900)])]);

    const [warning] = collectVarianceWarnings([off]);

    expect(warning).toContain('renderCount');
    expect(warning).toContain('paintTimeMs');
  });

  it('stays silent when the runs agree', () => {
    const off = build('compilerOff', [
      measurement('tick', [metrics(10, 100), metrics(10, 101), metrics(11, 100)]),
    ]);

    expect(collectVarianceWarnings([off])).toEqual([]);
  });

  it('ignores loadTimeMs — it feeds no threshold, so its noise cannot mislead', () => {
    // renderCount and paintTimeMs are rock-steady; only loadTimeMs swings wildly.
    const off = build('compilerOff', [
      measurement('tick', [metrics(10, 100, 100), metrics(10, 100, 9000)]),
    ]);

    expect(collectVarianceWarnings([off])).toEqual([]);
  });

  it('cannot warn on a single run — there is no spread to estimate', () => {
    const off = build('compilerOff', [measurement('tick', [metrics(10, 100)])]);

    expect(collectVarianceWarnings([off])).toEqual([]);
  });

  it('skips a scenario carrying an error — its partial runs are not a stable sample', () => {
    const off = build('compilerOff', [
      { name: 'tick', runs: [metrics(10, 100), metrics(900, 100)], components: [], error: 'boom' },
    ]);

    expect(collectVarianceWarnings([off])).toEqual([]);
  });

  it('reports both builds when both are noisy, in the order given', () => {
    const off = build('compilerOff', [measurement('tick', [metrics(10, 100), metrics(900, 100)])]);
    const on = build('compilerOn', [measurement('tick', [metrics(10, 100), metrics(900, 100)])]);

    const warnings = collectVarianceWarnings([off, on]);

    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('compiler-off');
    expect(warnings[1]).toContain('compiler-on');
  });

  it('honours a custom threshold', () => {
    const off = build('compilerOff', [measurement('tick', [metrics(100, 100), metrics(110, 100)])]);

    // CV of [100, 110] ≈ 0.067: below the default 0.2, above a strict 0.05.
    expect(collectVarianceWarnings([off])).toEqual([]);
    expect(collectVarianceWarnings([off], 0.05)).toHaveLength(1);
  });

  it('exposes the default threshold as 20%', () => {
    expect(HIGH_VARIANCE_THRESHOLD).toBeCloseTo(0.2, 10);
  });
});
