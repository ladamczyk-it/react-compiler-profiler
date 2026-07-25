import { coefficientOfVariation } from '../helpers/stats.ts';

import type { IBuildMeasurement, IMetrics, TBuildVariant } from '../types.ts';

/**
 * Coefficient-of-variation threshold above which a scenario's runs are noisy
 * enough that its verdict should not be trusted. `0.2` = 20%. **Advisory only** —
 * nothing derived from it touches `passed` or the exit code.
 */
export const HIGH_VARIANCE_THRESHOLD = 0.2;

/** Human-readable label for a build variant, matching `diff.ts`'s wording. */
const variantLabel = (variant: TBuildVariant): string =>
  variant === 'compilerOff' ? 'compiler-off' : 'compiler-on';

/**
 * The metrics whose run-to-run spread makes or breaks a verdict — the same two
 * the flagging thresholds act on. `loadTimeMs` is deliberately excluded: it never
 * feeds a threshold, so its noise cannot mislead a verdict.
 */
const WATCHED_METRICS: {
  key: keyof Pick<IMetrics, 'renderCount' | 'paintTimeMs'>;
  label: string;
}[] = [
  { key: 'renderCount', label: 'renderCount' },
  { key: 'paintTimeMs', label: 'paintTimeMs' },
];

/**
 * Advisory warnings about scenarios whose measurements are too noisy to trust —
 * one line per `(scenario, build)` where a watched metric's coefficient of
 * variation exceeds `threshold`, naming the scenario, the build, and each noisy
 * metric with its rounded CV. Builds are walked in the order given, scenarios in
 * measurement order, so the output is deterministic.
 *
 * A scenario is skipped when it has fewer than two runs (no spread to estimate)
 * or carries an `error` (its partial runs are not a stable sample). This never
 * consults `passed` and never contributes to it — a noisy machine is a fact about
 * the run, not a finding about the compiler.
 */
export const collectVarianceWarnings = (
  builds: readonly IBuildMeasurement[],
  threshold = HIGH_VARIANCE_THRESHOLD
): string[] => {
  const warnings: string[] = [];

  for (const build of builds) {
    for (const scenario of build.scenarios) {
      if (scenario.runs.length < 2 || scenario.error !== undefined) {
        continue;
      }

      const noisy = WATCHED_METRICS.map(({ key, label }) => ({
        label,
        cv: coefficientOfVariation(scenario.runs.map((run) => run[key])),
      })).filter(({ cv }) => cv > threshold);

      if (noisy.length === 0) {
        continue;
      }

      const detail = noisy.map(({ label, cv }) => `${label} ±${Math.round(cv * 100)}%`).join(', ');

      warnings.push(
        `High run-to-run variance in "${scenario.name}" (${variantLabel(build.variant)}): ` +
          `${detail}. Treat this scenario's verdict as unreliable; re-run with more ` +
          `--runs on an otherwise idle machine.`
      );
    }
  }

  return warnings;
};
