import { describe, expect, it } from 'vitest';

import { validateConfig } from './validate.ts';

import type { IValidationError } from '../types.ts';

/** A minimal config that must validate clean — the base every fixture below deviates from. */
const validConfig = {
  scenarios: [{ name: 'dashboard', route: '/dashboard', steps: [] }],
};

const pathsOf = (errors: IValidationError[]): string[] => errors.map(({ path }) => path);

/** Validates a config whose single scenario carries exactly the given steps. */
const validateSteps = (steps: unknown[]): IValidationError[] =>
  validateConfig({ scenarios: [{ name: 'dashboard', route: '/dashboard', steps }] });

/** The message reported for the first (and, in these fixtures, only) step problem. */
const firstStepError = (steps: unknown[]): IValidationError | undefined => validateSteps(steps)[0];

describe('validateConfig — root and scenarios', () => {
  it('returns no errors for a valid config', () => {
    expect(validateConfig(validConfig)).toStrictEqual([]);
  });

  it('accepts every optional top-level field at its documented type', () => {
    const errors = validateConfig({
      ...validConfig,
      thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
      cooldown: { betweenScenariosMs: 1000, betweenComparisonRunsMs: 5000 },
      runs: 5,
      aggregate: 'trimmed',
      outDir: 'reports',
      root: '/app',
    });

    expect(errors).toStrictEqual([]);
  });

  it.each([
    ['null', null],
    ['a string', 'nope'],
    ['an array', []],
  ])('reports a root-level error when the config is %s', (_label, config) => {
    const errors = validateConfig(config);

    expect(errors).toStrictEqual([{ path: '', message: 'must be a non-null object' }]);
  });

  it('requires scenarios to be present and non-empty', () => {
    expect(pathsOf(validateConfig({}))).toStrictEqual(['scenarios']);
    expect(pathsOf(validateConfig({ scenarios: [] }))).toStrictEqual(['scenarios']);
    expect(pathsOf(validateConfig({ scenarios: 'dashboard' }))).toStrictEqual(['scenarios']);
  });

  it('requires name, route and steps on every scenario', () => {
    const errors = validateConfig({ scenarios: [{}] });

    expect(pathsOf(errors)).toStrictEqual([
      'scenarios[0].name',
      'scenarios[0].route',
      'scenarios[0].steps',
    ]);
  });

  it('reports a non-object scenario without descending into it', () => {
    const errors = validateConfig({ scenarios: ['dashboard'] });

    expect(errors).toStrictEqual([{ path: 'scenarios[0]', message: 'must be an object' }]);
  });

  it('flags a duplicate scenario name on the repeat, not the first sighting', () => {
    const errors = validateConfig({
      scenarios: [
        { name: 'dashboard', route: '/a', steps: [] },
        { name: 'dashboard', route: '/b', steps: [] },
      ],
    });

    expect(pathsOf(errors)).toStrictEqual(['scenarios[1].name']);
    expect(errors[0]?.message).toContain('duplicates another scenario');
  });

  it('rejects a negative or non-numeric delayAfterMs', () => {
    const withDelay = (delayAfterMs: unknown): IValidationError[] =>
      validateConfig({ scenarios: [{ name: 'a', route: '/a', steps: [], delayAfterMs }] });

    expect(pathsOf(withDelay(-1))).toStrictEqual(['scenarios[0].delayAfterMs']);
    expect(pathsOf(withDelay('500'))).toStrictEqual(['scenarios[0].delayAfterMs']);
    expect(withDelay(0)).toStrictEqual([]);
  });
});

describe('validateConfig — step actions', () => {
  it.each([
    ['goto', { action: 'goto', url: '/dashboard' }],
    ['click', { action: 'click', selector: '#go' }],
    ['fill', { action: 'fill', selector: '#q', value: 'foo' }],
    ['select', { action: 'select', selector: '#f', value: 'active' }],
    ['wait with a selector', { action: 'wait', selector: '#list' }],
    ['wait without a selector', { action: 'wait' }],
  ])('accepts a well-formed %s step', (_label, step) => {
    expect(validateSteps([step])).toStrictEqual([]);
  });

  it.each([
    ['missing', {}],
    ['unknown', { action: 'scroll' }],
  ])('rejects a step with an %s action and stops there', (_label, step) => {
    const error = firstStepError([step]);

    expect(error?.path).toBe('scenarios[0].steps[0].action');
    expect(error?.message).toBe('must be one of: goto, click, fill, select, wait');
  });

  it('requires url on a goto step', () => {
    expect(firstStepError([{ action: 'goto' }])).toStrictEqual({
      path: 'scenarios[0].steps[0].url',
      message: 'is required for action "goto"',
    });
  });

  it('requires selector on a click step', () => {
    expect(firstStepError([{ action: 'click', selector: '' }])).toStrictEqual({
      path: 'scenarios[0].steps[0].selector',
      message: 'is required for action "click"',
    });
  });

  it.each(['fill', 'select'])('requires both selector and value on a %s step', (action) => {
    expect(pathsOf(validateSteps([{ action }]))).toStrictEqual([
      'scenarios[0].steps[0].selector',
      'scenarios[0].steps[0].value',
    ]);
  });

  it('accepts an empty string as a fill value but not a non-string', () => {
    expect(validateSteps([{ action: 'fill', selector: '#q', value: '' }])).toStrictEqual([]);
    expect(pathsOf(validateSteps([{ action: 'fill', selector: '#q', value: 42 }]))).toStrictEqual([
      'scenarios[0].steps[0].value',
    ]);
  });

  it('rejects a present-but-empty selector on a wait step', () => {
    expect(firstStepError([{ action: 'wait', selector: '' }])).toStrictEqual({
      path: 'scenarios[0].steps[0].selector',
      message: 'must be a non-empty string when present',
    });
  });

  it('reports a non-object step without descending into it', () => {
    expect(firstStepError(['click'])).toStrictEqual({
      path: 'scenarios[0].steps[0]',
      message: 'must be an object',
    });
  });
});

describe('validateConfig — optional sections', () => {
  it.each([
    ['thresholds', 'renderCountDeltaPct'],
    ['thresholds', 'paintTimeDeltaMs'],
    ['cooldown', 'betweenScenariosMs'],
    ['cooldown', 'betweenComparisonRunsMs'],
  ])('rejects a negative %s.%s', (section, field) => {
    const errors = validateConfig({ ...validConfig, [section]: { [field]: -1 } });

    expect(pathsOf(errors)).toStrictEqual([`${section}.${field}`]);
  });

  it.each(['thresholds', 'cooldown'])('rejects a non-object %s', (section) => {
    expect(pathsOf(validateConfig({ ...validConfig, [section]: 5 }))).toStrictEqual([section]);
  });

  it.each(['thresholds', 'cooldown'])('treats an omitted %s as valid', (section) => {
    expect(validateConfig({ ...validConfig, [section]: undefined })).toStrictEqual([]);
  });

  it.each([0, -1, 2.5, '3'])('rejects runs of %p', (runs) => {
    expect(pathsOf(validateConfig({ ...validConfig, runs }))).toStrictEqual(['runs']);
  });

  it('rejects an unknown aggregate strategy', () => {
    const errors = validateConfig({ ...validConfig, aggregate: 'mode' });

    expect(errors).toStrictEqual([
      { path: 'aggregate', message: 'must be one of: mean, median, trimmed' },
    ]);
  });

  it.each(['outDir', 'root'])('rejects an empty %s', (field) => {
    expect(pathsOf(validateConfig({ ...validConfig, [field]: '' }))).toStrictEqual([field]);
  });

  it.each(['vite', 'docusaurus', 'react-router'])('accepts bundler "%s"', (bundler) => {
    expect(validateConfig({ ...validConfig, bundler })).toStrictEqual([]);
  });

  it('rejects an unknown bundler', () => {
    expect(validateConfig({ ...validConfig, bundler: 'webpack' })).toStrictEqual([
      { path: 'bundler', message: 'must be one of: vite, docusaurus, react-router' },
    ]);
  });
});

describe('validateConfig — error collection', () => {
  it('collects every error across the whole tree instead of bailing on the first', () => {
    const errors = validateConfig({
      scenarios: [
        { name: '', route: '/a', steps: [{ action: 'click' }] },
        { name: 'b', route: 42, steps: [{ action: 'fill', selector: '#q' }] },
      ],
      thresholds: { paintTimeDeltaMs: -1 },
      runs: 0,
      aggregate: 'mode',
    });

    expect(pathsOf(errors)).toStrictEqual([
      'scenarios[0].name',
      'scenarios[0].steps[0].selector',
      'scenarios[1].route',
      'scenarios[1].steps[0].value',
      'thresholds.paintTimeDeltaMs',
      'runs',
      'aggregate',
    ]);
  });
});
