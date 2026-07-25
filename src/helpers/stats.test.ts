import { describe, expect, it } from 'vitest';

import { aggregate, coefficientOfVariation, mean, median, trimmedMean } from './stats.ts';

describe('mean', () => {
  it('calculates the arithmetic mean of values', () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([10, 20])).toBe(15);
    expect(mean([5])).toBe(5);
    expect(mean([1, 1, 1])).toBe(1);
  });

  it('throws on empty array with a message naming the function', () => {
    expect(() => mean([])).toThrow('mean: cannot aggregate empty array');
  });

  it('handles negative numbers', () => {
    expect(mean([-1, 0, 1])).toBe(0);
    expect(mean([-10, 10])).toBe(0);
  });

  it('does not mutate the input array', () => {
    const input = [1, 2, 3];
    const original = [...input];
    mean(input);

    expect(input).toEqual(original);
  });

  it('handles duplicates', () => {
    expect(mean([5, 5, 5, 5])).toBe(5);
    expect(mean([1, 1, 2])).toBeCloseTo(1.333333, 5);
  });
});

describe('median', () => {
  it('calculates the median for odd-length arrays', () => {
    expect(median([1, 2, 3])).toBe(2);
    expect(median([3, 1, 2])).toBe(2); // Order doesn't matter
    expect(median([5])).toBe(5);
    expect(median([1, 3, 2, 5, 4])).toBe(3);
  });

  it('calculates the median for even-length arrays as mean of two middle values', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([1, 2])).toBe(1.5);
    expect(median([10, 20])).toBe(15);
    expect(median([1, 2, 3, 4, 5, 6])).toBe(3.5);
  });

  it('throws on empty array with a message naming the function', () => {
    expect(() => median([])).toThrow('median: cannot aggregate empty array');
  });

  it('does not mutate the input array', () => {
    const input = [3, 1, 2];
    const original = [...input];
    median(input);

    expect(input).toEqual(original);
  });

  it('handles negative numbers and duplicates', () => {
    expect(median([-1, 0, 1])).toBe(0);
    expect(median([1, 1, 1, 1])).toBe(1);
    expect(median([1, 1, 2, 2])).toBe(1.5);
  });
});

describe('trimmedMean', () => {
  it('drops single lowest and highest, then means the rest', () => {
    expect(trimmedMean([10, 11, 12])).toBe(11); // Middle value
    expect(trimmedMean([10, 11, 12, 500])).toBeCloseTo(11.5, 5); // Trimmed: [11, 12]
    expect(trimmedMean([1, 2, 3, 4, 5])).toBe(3); // Trimmed: [2, 3, 4]
  });

  it('genuinely discards an outlier', () => {
    // Without trimming, mean is 133.25; with trimming, it's much closer to the middle values
    const values = [10, 11, 12, 500];
    const untrimmed = mean(values);
    const trimmed = trimmedMean(values);

    // Trimmed mean should be far closer to the typical values (11.5) than to the outlier (500)
    expect(Math.abs(trimmed - 11.5)).toBeLessThan(Math.abs(untrimmed - 11.5));
    expect(trimmed).toBeCloseTo(11.5, 5);
  });

  it('falls back to plain mean for 1-value array', () => {
    expect(trimmedMean([10])).toBe(10);
    expect(trimmedMean([10])).toBe(mean([10]));
  });

  it('falls back to plain mean for 2-value array', () => {
    expect(trimmedMean([10, 20])).toBe(15);
    expect(trimmedMean([10, 20])).toBe(mean([10, 20]));
  });

  it('equals the median for 3-value arrays', () => {
    // With 3 values sorted [a, b, c], trimming gives [b], which equals the median
    expect(trimmedMean([10, 11, 12])).toBe(median([10, 11, 12]));
    expect(trimmedMean([1, 5, 3])).toBe(median([1, 5, 3]));
  });

  it('throws on empty array with a message naming the function', () => {
    expect(() => trimmedMean([])).toThrow('trimmedMean: cannot aggregate empty array');
  });

  it('does not mutate the input array', () => {
    const input = [1, 2, 3, 4, 5];
    const original = [...input];
    trimmedMean(input);

    expect(input).toEqual(original);
  });

  it('handles negative numbers and large outliers', () => {
    expect(trimmedMean([-100, 1, 2, 3, 100])).toBe(2); // Trimmed: [1, 2, 3]
    expect(trimmedMean([-5, -1, 0, 1, 5])).toBe(0); // Trimmed: [-1, 0, 1]
  });
});

describe('aggregate', () => {
  const values = [10, 11, 12, 500];

  it('routes to mean for "mean" strategy', () => {
    expect(aggregate(values, 'mean')).toBe(mean(values));
  });

  it('routes to median for "median" strategy', () => {
    expect(aggregate(values, 'median')).toBe(median(values));
  });

  it('routes to trimmedMean for "trimmed" strategy', () => {
    expect(aggregate(values, 'trimmed')).toBe(trimmedMean(values));
  });

  it('throws on empty array with appropriate function name for each strategy', () => {
    expect(() => aggregate([], 'mean')).toThrow('mean: cannot aggregate empty array');
    expect(() => aggregate([], 'median')).toThrow('median: cannot aggregate empty array');
    expect(() => aggregate([], 'trimmed')).toThrow('trimmedMean: cannot aggregate empty array');
  });
});

describe('coefficientOfVariation', () => {
  it('is the sample standard deviation over the mean', () => {
    // mean 15, sample stddev √50 ≈ 7.071 → CV ≈ 0.4714.
    expect(coefficientOfVariation([10, 20])).toBeCloseTo(0.4714, 4);
  });

  it('is 0 when every value is identical — no spread', () => {
    expect(coefficientOfVariation([100, 100, 100])).toBe(0);
  });

  it('is 0 for fewer than two values — nothing to estimate', () => {
    expect(coefficientOfVariation([])).toBe(0);
    expect(coefficientOfVariation([42])).toBe(0);
  });

  it('is 0 when the mean is 0, rather than dividing by it', () => {
    expect(coefficientOfVariation([0, 0])).toBe(0);
  });

  it('grows without bound as spread dwarfs the mean', () => {
    // A wild outlier among small values — comfortably past any sane threshold.
    expect(coefficientOfVariation([10, 11, 900])).toBeGreaterThan(1);
  });
});
