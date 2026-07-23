import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_ROOT } from '../test-support/fixture.ts';

import { collectCoverage, discoverComponents } from './coverage.ts';

import type { IBuildMeasurement, IScenarioMeasurement } from '../types.ts';

let appRoot: string;

/** Builds an {@link IBuildMeasurement} carrying only what coverage reads. */
const build = (
  variant: 'compilerOff' | 'compilerOn',
  scenarios: IScenarioMeasurement[]
): IBuildMeasurement => ({
  variant,
  baseUrl: 'http://127.0.0.1:0',
  scenarios,
});

/** Builds a measurement that rendered `components`. */
const measured = (name: string, components: string[]): IScenarioMeasurement => ({
  name,
  runs: [],
  components,
});

beforeAll(() => {
  appRoot = mkdtempSync(join(tmpdir(), 'profiler-coverage-'));

  mkdirSync(join(appRoot, 'src', 'components'), { recursive: true });
  mkdirSync(join(appRoot, 'node_modules', 'pkg'), { recursive: true });
  mkdirSync(join(appRoot, 'dist'), { recursive: true });
  mkdirSync(join(appRoot, '.react-compiler-profiler'), { recursive: true });

  writeFileSync(
    join(appRoot, 'src', 'App.jsx'),
    [
      `export const App = () => <main />;`,
      `export function Sidebar() { return <aside />; }`,
      `export default function Root() { return <App />; }`,
      // Not components: a screaming-case constant and a lower-case helper.
      `export const MAX_ROWS = 100;`,
      `export const formatLabel = (value) => String(value);`,
      // Declared and exported separately, one of them renamed on the way out.
      `const Hidden = () => null;`,
      `const Internal = () => null;`,
      `export { Hidden, Internal as PublicName };`,
    ].join('\n'),
    'utf8'
  );

  writeFileSync(
    join(appRoot, 'src', 'components', 'Widget.tsx'),
    `export const Widget = (): JSX.Element => <div />;\n`,
    'utf8'
  );

  // None of these may be discovered: a dependency, build output, profiler state,
  // and a plain `.js` file, which Vite would not treat as JSX anyway.
  writeFileSync(
    join(appRoot, 'node_modules', 'pkg', 'Vendor.jsx'),
    `export const Vendor = () => null;\n`,
    'utf8'
  );
  writeFileSync(
    join(appRoot, 'dist', 'Bundled.jsx'),
    `export const Bundled = () => null;\n`,
    'utf8'
  );
  writeFileSync(
    join(appRoot, '.react-compiler-profiler', 'Stale.jsx'),
    `export const Stale = () => null;\n`,
    'utf8'
  );
  writeFileSync(join(appRoot, 'src', 'plain.js'), `export const NotScanned = 1;\n`, 'utf8');
});

afterAll(() => {
  rmSync(appRoot, { recursive: true, force: true });
});

describe('discoverComponents', () => {
  it('finds exported component-looking names across nested source files', async () => {
    const components = await discoverComponents(appRoot);

    expect(components).toContain('App');
    expect(components).toContain('Sidebar');
    expect(components).toContain('Root');
    expect(components).toContain('Widget');
  });

  it('resolves an export clause, including a renamed export, to the published name', async () => {
    const components = await discoverComponents(appRoot);

    expect(components).toContain('Hidden');
    expect(components).toContain('PublicName');
    expect(components).not.toContain('Internal');
  });

  it('ignores exports that cannot be components', async () => {
    const components = await discoverComponents(appRoot);

    expect(components).not.toContain('MAX_ROWS');
    expect(components).not.toContain('formatLabel');
    expect(components).not.toContain('NotScanned');
  });

  it('never walks into dependencies, build output, or its own report directory', async () => {
    const components = await discoverComponents(appRoot);

    expect(components).not.toContain('Vendor');
    expect(components).not.toContain('Bundled');
    expect(components).not.toContain('Stale');
  });

  it('returns a sorted, duplicate-free list', async () => {
    const components = await discoverComponents(appRoot);

    expect(components).toStrictEqual([...new Set(components)].sort((a, b) => a.localeCompare(b)));
  });

  it('finds every component of the real fixture app', async () => {
    // The fixture is small enough to state exhaustively, which makes this a real
    // check on the heuristic rather than a smoke test.
    expect(await discoverComponents(FIXTURE_ROOT)).toStrictEqual([
      'App',
      'Dashboard',
      'ExpensiveList',
      'Settings',
    ]);
  });
});

describe('collectCoverage', () => {
  it('splits discovered components into measured and unmeasured', () => {
    const builds = [
      build('compilerOff', [measured('a', ['App', 'Dashboard'])]),
      build('compilerOn', [measured('a', ['App', 'Dashboard'])]),
    ];

    expect(collectCoverage(builds, ['App', 'Dashboard', 'Settings', 'Widget'])).toStrictEqual({
      totalComponents: 4,
      measuredComponents: 2,
      unmeasuredComponents: ['Settings', 'Widget'],
    });
  });

  it('unions components across scenarios and across both builds', () => {
    const builds = [
      build('compilerOff', [measured('a', ['App']), measured('b', ['Settings'])]),
      build('compilerOn', [measured('a', ['App']), measured('b', ['Dashboard'])]),
    ];

    expect(collectCoverage(builds, ['App', 'Dashboard', 'Settings']).measuredComponents).toBe(3);
  });

  it('counts a component that rendered but was never discovered', () => {
    // Discovery is an estimate, so a rendered component can be missing from it.
    // It still exists, and coverage must not report 2 of 1 components measured.
    const builds = [build('compilerOff', [measured('a', ['App', 'Dynamic'])])];

    expect(collectCoverage(builds, ['App'])).toStrictEqual({
      totalComponents: 2,
      measuredComponents: 2,
      unmeasuredComponents: [],
    });
  });

  it('reports everything unmeasured when no scenario rendered anything', () => {
    const builds = [build('compilerOff', [measured('a', [])])];

    expect(collectCoverage(builds, ['App', 'Settings'])).toStrictEqual({
      totalComponents: 2,
      measuredComponents: 0,
      unmeasuredComponents: ['App', 'Settings'],
    });
  });
});
