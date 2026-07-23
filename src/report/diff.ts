import { aggregate } from '../helpers/stats.ts';

import type {
  IBuildMeasurement,
  IDelta,
  IMetrics,
  IResolvedConfig,
  IScenarioMeasurement,
  IScenarioResult,
  TAggregate,
  TBuildVariant,
} from '../types.ts';

/** Human-readable label for a build variant, used in per-scenario error messages. */
const variantLabel = (variant: TBuildVariant): string =>
  variant === 'compilerOff' ? 'compiler-off' : 'compiler-on';

/** Finds the measurement matching `name` within a build's scenarios, by name. */
const findScenarioMeasurement = (
  build: IBuildMeasurement,
  name: string
): IScenarioMeasurement | undefined => build.scenarios.find((scenario) => scenario.name === name);

/** Collapses one scenario's repetitions into a single set of metrics. */
export const aggregateMetrics = (runs: IMetrics[], strategy: TAggregate): IMetrics => ({
  renderCount: aggregate(
    runs.map((run) => run.renderCount),
    strategy
  ),
  paintTimeMs: aggregate(
    runs.map((run) => run.paintTimeMs),
    strategy
  ),
  loadTimeMs: aggregate(
    runs.map((run) => run.loadTimeMs),
    strategy
  ),
});

/**
 * Whether one side of the comparison contributed usable, aggregatable metrics
 * (`ok`), or why it did not (`error`) — distinguishing "never measured", "carried
 * an error", and "measured but recorded no runs" so the failure message can say
 * which one happened.
 */
type TSideOutcome = { kind: 'ok'; metrics: IMetrics } | { kind: 'error'; reason: string };

/**
 * Resolves one build's contribution to a scenario: aggregated metrics when the
 * measurement exists, has no `error`, and has at least one run — a failure
 * reason otherwise. A measurement's `error` is authoritative even when it also
 * carries partial `runs`: those runs were collected under conditions that broke
 * partway through, so folding them into the comparison would be dishonest, and
 * the error is reported instead of aggregating them.
 */
const resolveSide = (
  build: IBuildMeasurement,
  name: string,
  aggregateStrategy: TAggregate
): TSideOutcome => {
  const measurement = findScenarioMeasurement(build, name);

  if (!measurement) {
    return { kind: 'error', reason: `Scenario "${name}" was never measured` };
  }

  if (measurement.error) {
    // Passed through verbatim: the message is the runner's to phrase, and it
    // already names the scenario. Re-wrapping it here would say so twice.
    return { kind: 'error', reason: measurement.error };
  }

  if (measurement.runs.length === 0) {
    return { kind: 'error', reason: `Scenario "${name}" recorded no runs` };
  }

  return { kind: 'ok', metrics: aggregateMetrics(measurement.runs, aggregateStrategy) };
};

/**
 * Percentage change of `renderCount` relative to the compiler-off baseline.
 * A zero baseline has no honest percentage — `Infinity`/`NaN` would serialize to
 * `null` and poison the JSON — so equal sides give `0` and any other change gives
 * `±100`, which still crosses any sane threshold. A real page cannot hit the
 * non-zero branch here (`capturePage` throws when React never rendered), so this
 * is a defensive corner, not a supported result.
 */
const renderCountPct = (off: number, delta: number): number => {
  if (off !== 0) {
    return (delta / off) * 100;
  }

  if (delta === 0) {
    return 0;
  }

  return delta > 0 ? 100 : -100;
};

/** Computes compiler-on minus compiler-off for every metric. Negative means improvement. */
const computeDelta = (off: IMetrics, on: IMetrics): IDelta => {
  const renderCount = on.renderCount - off.renderCount;
  const paintTimeMs = on.paintTimeMs - off.paintTimeMs;
  const loadTimeMs = on.loadTimeMs - off.loadTimeMs;

  return {
    renderCount,
    renderCountPct: renderCountPct(off.renderCount, renderCount),
    paintTimeMs,
    loadTimeMs,
  };
};

/**
 * Diffs both builds' measurements into one {@link IScenarioResult} per scenario,
 * in `config.scenarios` order — the authoritative list, looked up by name in each
 * build's measurements rather than relying on measurement order. A scenario
 * unusable on either side (never measured, carrying an error, or with no runs at
 * all) yields an error result naming which side(s) failed and why, with no
 * `compilerOff` / `compilerOn` / `delta`. Otherwise the delta is compiler-on minus
 * compiler-off, and `flagged` is true when either threshold is met or exceeded, in
 * either direction — a large improvement is a finding too.
 */
export const diffScenarios = (
  compilerOff: IBuildMeasurement,
  compilerOn: IBuildMeasurement,
  config: IResolvedConfig
): IScenarioResult[] =>
  config.scenarios.map((scenario) => {
    const offOutcome = resolveSide(compilerOff, scenario.name, config.aggregate);
    const onOutcome = resolveSide(compilerOn, scenario.name, config.aggregate);

    if (offOutcome.kind === 'error' || onOutcome.kind === 'error') {
      const failures: string[] = [];

      if (offOutcome.kind === 'error') {
        failures.push(`${variantLabel(compilerOff.variant)}: ${offOutcome.reason}`);
      }

      if (onOutcome.kind === 'error') {
        failures.push(`${variantLabel(compilerOn.variant)}: ${onOutcome.reason}`);
      }

      return { name: scenario.name, flagged: false, error: failures.join('; ') };
    }

    // Both sides narrowed to `kind: 'ok'` past this point.
    const off = offOutcome.metrics;
    const on = onOutcome.metrics;
    const delta = computeDelta(off, on);
    const flagged =
      Math.abs(delta.renderCountPct) >= config.thresholds.renderCountDeltaPct ||
      Math.abs(delta.paintTimeMs) >= config.thresholds.paintTimeDeltaMs;

    return { name: scenario.name, compilerOff: off, compilerOn: on, delta, flagged };
  });
