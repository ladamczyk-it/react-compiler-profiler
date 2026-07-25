import { describe, expect, it } from 'vitest';

import { format } from './format.ts';

import type { ICoverage, IMetrics, IProfileResult, IScenarioResult } from './types.ts';

const FULL_COVERAGE: ICoverage = {
  totalComponents: 3,
  measuredComponents: 3,
  unmeasuredComponents: [],
};

const metrics = (renderCount: number, paintTimeMs: number): IMetrics => ({
  renderCount,
  paintTimeMs,
  loadTimeMs: 100,
});

/** Builds a scenario whose compiler-on side moved by the given deltas. */
const scenario = (
  name: string,
  renderCountPct: number,
  paintTimeMs: number,
  flagged: boolean
): IScenarioResult => ({
  name,
  compilerOff: metrics(100, 200),
  compilerOn: metrics(100 + renderCountPct, 200 + paintTimeMs),
  delta: { renderCount: renderCountPct, renderCountPct, paintTimeMs, loadTimeMs: 0 },
  flagged,
});

const makeResult = (
  scenarios: IScenarioResult[],
  coverage: ICoverage = FULL_COVERAGE,
  passed = true,
  warnings: string[] = []
): IProfileResult => ({
  passed,
  report: {
    meta: { runs: 3, aggregate: 'median', generatedAt: '2026-07-23T12:00:00.000Z' },
    scenarios,
    coverage,
  },
  outDir: 'reports',
  warnings,
});

describe('format — json output', () => {
  it('emits the report verbatim, without the surrounding result envelope', () => {
    const result = makeResult([scenario('dashboard', -28.5, -30, true)]);

    const parsed: unknown = JSON.parse(format(result, true));

    expect(parsed).toStrictEqual(result.report);
  });

  it('emits parseable json even when every scenario failed', () => {
    const result = makeResult(
      [{ name: 'broken', flagged: false, error: 'Timeout waiting for selector' }],
      FULL_COVERAGE,
      false
    );

    const parsed: unknown = JSON.parse(format(result, true));

    expect(parsed).toStrictEqual(result.report);
  });
});

describe('format — scenario lines', () => {
  it('marks a flagged improvement with a check mark', () => {
    const output = format(makeResult([scenario('dashboard', -28.5, -30, true)]));

    expect(output).toContain('✔ dashboard: renders -28.5%, paint -30ms');
  });

  it('marks a flagged regression with a cross', () => {
    const output = format(makeResult([scenario('settings', 12.34, 45.6, true)]));

    expect(output).toContain('✖ settings: renders +12.3%, paint +46ms');
  });

  it('treats a mixed flagged result as a regression', () => {
    const output = format(makeResult([scenario('mixed', -30, 20, true)]));

    expect(output).toContain('✖ mixed: renders -30.0%, paint +20ms');
  });

  it('marks an unflagged scenario as a non-event', () => {
    const output = format(makeResult([scenario('stable', -1.2, -2, false)]));

    expect(output).toContain('· stable: renders -1.2%, paint -2ms');
  });

  it('renders a failed scenario with its error message', () => {
    const result = makeResult(
      [{ name: 'broken', flagged: false, error: 'Timeout waiting for selector' }],
      FULL_COVERAGE,
      false
    );

    expect(format(result)).toContain('✖ broken — Timeout waiting for selector');
  });

  it('renders a scenario that has neither a delta nor an error as having no data', () => {
    const output = format(makeResult([{ name: 'partial', flagged: false }]));

    expect(output).toContain('· partial — no comparable data');
  });

  it('formats percentages to one decimal and milliseconds as whole numbers', () => {
    const output = format(makeResult([scenario('rounding', 0.05, 0.4, true)]));

    expect(output).toContain('renders +0.1%, paint +0ms');
  });
});

describe('format — coverage', () => {
  it('reports how many components the scenarios exercised', () => {
    const result = makeResult([], {
      totalComponents: 5,
      measuredComponents: 2,
      unmeasuredComponents: ['Alpha', 'Beta', 'Gamma'],
    });

    expect(format(result)).toContain('Coverage: 2/5 components measured.');
  });

  it('lists unmeasured components without a suffix when there are ten or fewer', () => {
    const unmeasuredComponents = Array.from({ length: 10 }, (_, index) => `C${index}`);
    const result = makeResult([], {
      totalComponents: 10,
      measuredComponents: 0,
      unmeasuredComponents,
    });

    const output = format(result);

    expect(output).toContain('unmeasured: C0, C1, C2, C3, C4, C5, C6, C7, C8, C9');
    expect(output).not.toContain('more');
  });

  it('caps the unmeasured list at ten names and counts the remainder', () => {
    const unmeasuredComponents = Array.from({ length: 13 }, (_, index) => `C${index}`);
    const result = makeResult([], {
      totalComponents: 13,
      measuredComponents: 0,
      unmeasuredComponents,
    });

    const output = format(result);

    expect(output).toContain('unmeasured: C0, C1, C2, C3, C4, C5, C6, C7, C8, C9, …and 3 more');
    expect(output).not.toContain('C10');
  });

  it('omits the unmeasured line entirely when every component was measured', () => {
    expect(format(makeResult([]))).not.toContain('unmeasured:');
  });
});

describe('format — summary', () => {
  it('counts the flagged scenarios', () => {
    const result = makeResult([
      scenario('a', -28.5, -30, true),
      scenario('b', -1, -1, false),
      scenario('c', -40, -50, true),
    ]);

    expect(format(result)).toContain('2 scenario(s) flagged.');
  });

  it('reports failures alongside the flag count so an all-errors run cannot read as a pass', () => {
    const result = makeResult(
      [
        { name: 'broken', flagged: false, error: 'Timeout' },
        { name: 'also-broken', flagged: false, error: 'Navigation failed' },
      ],
      FULL_COVERAGE,
      false
    );

    expect(format(result)).toContain('0 scenario(s) flagged, 2 failed.');
  });

  it('omits the failure count when nothing failed', () => {
    const output = format(makeResult([scenario('a', -28.5, -30, true)]));

    expect(output).toContain('1 scenario(s) flagged.');
    expect(output).not.toContain('failed');
  });
});

describe('format — variance warnings', () => {
  it('prints each warning, prefixed, when the result carries them', () => {
    const result = makeResult([scenario('a', -1, -1, false)], FULL_COVERAGE, true, [
      'High run-to-run variance in "a" (compiler-off): renderCount ±34%.',
    ]);

    expect(format(result)).toContain('⚠ High run-to-run variance in "a" (compiler-off)');
  });

  it('does not print anything when there are no warnings', () => {
    expect(format(makeResult([scenario('a', -1, -1, false)]))).not.toContain('⚠');
  });

  it('is advisory only — warnings never turn a pass into a fail', () => {
    const result = makeResult([scenario('a', -1, -1, false)], FULL_COVERAGE, true, ['noisy']);

    const output = format(result);

    // The scenario is unflagged and the run passed; the warning rides alongside.
    expect(output).toContain('0 scenario(s) flagged.');
    expect(output).toContain('⚠ noisy');
  });

  it('keeps warnings out of the machine-readable json — report.json is untouched', () => {
    const result = makeResult([scenario('a', -1, -1, false)], FULL_COVERAGE, true, ['noisy']);

    expect(format(result, true)).not.toContain('noisy');
  });
});
