import type { TAggregate } from '../types.ts';

/**
 * Calculates the arithmetic mean of the given values.
 * Throws if the array is empty — an empty array indicates a caller error
 * (e.g., aggregating a scenario that never produced a run), and returning 0
 * or NaN would launder that into a real-looking metric.
 */
export const mean = (values: readonly number[]): number => {
  if (values.length === 0) {
    throw new Error('mean: cannot aggregate empty array');
  }

  const sum = values.reduce((acc, val) => acc + val, 0);

  return sum / values.length;
};

/**
 * Calculates the median of the given values. Sorts a copy (never mutates the
 * input) and returns the middle value (or the mean of the two middle values
 * for even counts). Throws if the array is empty.
 */
export const median = (values: readonly number[]): number => {
  if (values.length === 0) {
    throw new Error('median: cannot aggregate empty array');
  }

  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  // Sliced rather than indexed: one middle value for an odd count, two for an
  // even one, and `mean` collapses either — which also keeps this free of the
  // undefined-check noise `noUncheckedIndexedAccess` forces on element access.
  const middle =
    sorted.length % 2 === 1 ? sorted.slice(mid, mid + 1) : sorted.slice(mid - 1, mid + 1);

  return mean(middle);
};

/**
 * Calculates the mean of values after dropping the single lowest and single
 * highest value. Falls back to the plain mean for inputs with fewer than
 * 3 values, since trimming would leave nothing; this is the common case when
 * the default `runs` is 3, and with exactly 3 values the result necessarily
 * equals the median. Throws if the array is empty. Never mutates the input.
 */
export const trimmedMean = (values: readonly number[]): number => {
  if (values.length === 0) {
    throw new Error('trimmedMean: cannot aggregate empty array');
  }

  // For 1 or 2 values, trimming would leave nothing, so fall back to plain mean
  if (values.length < 3) {
    return mean(values);
  }

  // Sort a copy to find min and max
  const sorted = Array.from(values).sort((a, b) => a - b);

  // Drop the first (min) and last (max) values
  const trimmed = sorted.slice(1, -1);

  return mean(trimmed);
};

/**
 * Coefficient of variation — the sample standard deviation (Bessel-corrected,
 * `n − 1`) over the mean, as a unitless ratio where `0.2` means 20%. Being
 * scale-free is the point: render counts and millisecond timings can be judged
 * noisy against one threshold. Returns `0` when there is nothing to estimate —
 * fewer than two values (a lone sample has no spread), or a mean of `0` (all-zero
 * runs have no spread, and any spread around a zero mean has no honest ratio).
 * Never mutates the input.
 */
export const coefficientOfVariation = (values: readonly number[]): number => {
  if (values.length < 2) {
    return 0;
  }

  const avg = mean(values);

  if (avg === 0) {
    return 0;
  }

  const variance = values.reduce((acc, val) => acc + (val - avg) ** 2, 0) / (values.length - 1);

  return Math.sqrt(variance) / Math.abs(avg);
};

/**
 * Dispatches to the appropriate aggregation strategy based on the given
 * `strategy`. Throws if the array is empty. Adding a new member to `TAggregate`
 * will cause a compile error here (the `never` check) rather than silently
 * falling through at runtime.
 */
export const aggregate = (values: readonly number[], strategy: TAggregate): number => {
  switch (strategy) {
    case 'mean':
      return mean(values);

    case 'median':
      return median(values);

    case 'trimmed':
      return trimmedMean(values);

    default: {
      // Exhaustiveness check: if TAggregate gains a new member, this will fail
      // to compile rather than silently doing nothing at runtime.
      const exhaustive: never = strategy;

      throw new Error(`Unknown aggregation strategy: ${JSON.stringify(exhaustive)}`);
    }
  }
};
