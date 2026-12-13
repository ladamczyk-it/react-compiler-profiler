import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_AGGREGATE,
  DEFAULT_BUNDLER,
  DEFAULT_CONFIG_FILES,
  DEFAULT_COOLDOWN,
  DEFAULT_OUT_DIR,
  DEFAULT_RUNS,
  DEFAULT_THRESHOLDS,
  loadConfig,
  resolveConfig,
} from './config.ts';

import type { IProfilerConfig } from './types.ts';

/** A config with only the required field set, so defaults are what fill the rest in. */
const minimalConfig: IProfilerConfig = {
  scenarios: [{ name: 'dashboard', route: '/dashboard', steps: [] }],
};

let root: string;
let originalCwd: string;

beforeEach(() => {
  originalCwd = process.cwd();
  // realpath so the temp dir compares equal to the `process.cwd()` the code reads
  // back — on some platforms the OS temp dir is itself a symlink.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'profiler-config-')));
  // `searchStrategy: 'project'` walks up until it finds a package.json; without
  // one here the search would escape the fixture and hit the real repo's config.
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture-app' }));
});

afterEach(() => {
  process.chdir(originalCwd);
  rmSync(root, { recursive: true, force: true });
});

/** Writes `profiler.config.mjs` into the fixture root and makes it the cwd. */
const writeConfigFile = (source: string): void => {
  writeFileSync(join(root, 'profiler.config.mjs'), source);
  process.chdir(root);
};

describe('loadConfig', () => {
  it('discovers and returns the default export of a config at the project root', async () => {
    writeConfigFile(
      `export default { scenarios: [{ name: 'dashboard', route: '/dashboard', steps: [] }], runs: 7 };`
    );

    const config = await loadConfig();

    expect(config.runs).toBe(7);
    expect(config.scenarios).toHaveLength(1);
    expect(config.scenarios[0]?.name).toBe('dashboard');
  });

  it('throws naming every accepted filename when no config is found', async () => {
    process.chdir(root);

    await expect(loadConfig()).rejects.toThrow('No profiler config found');

    const error = await loadConfig().catch((cause: unknown) => cause);

    DEFAULT_CONFIG_FILES.forEach((filename) => {
      expect(String(error)).toContain(filename);
    });
  });

  it('accepts profiler.config.{ts,js,mjs,cjs} in that order', () => {
    expect(DEFAULT_CONFIG_FILES).toStrictEqual([
      'profiler.config.ts',
      'profiler.config.js',
      'profiler.config.mjs',
      'profiler.config.cjs',
    ]);
  });

  it('throws listing every validation problem, not just the first', async () => {
    writeConfigFile(
      `export default { scenarios: [{ name: '', route: '/a', steps: [{ action: 'click' }] }], runs: 0 };`
    );

    const error = await loadConfig().catch((cause: unknown) => cause);
    const message = String(error);

    expect(message).toContain('Invalid profiler config');
    expect(message).toContain('scenarios[0].name');
    expect(message).toContain('scenarios[0].steps[0].selector is required for action "click"');
    expect(message).toContain('runs must be a positive integer');
  });

  it('names the offending file in the validation error', async () => {
    writeConfigFile(`export default { scenarios: [] };`);

    await expect(loadConfig()).rejects.toThrow(join(root, 'profiler.config.mjs'));
  });
});

describe('resolveConfig — defaults', () => {
  it('fills every unset field from the documented defaults', () => {
    process.chdir(root);

    const resolved = resolveConfig(minimalConfig);

    expect(resolved.runs).toBe(DEFAULT_RUNS);
    expect(resolved.aggregate).toBe(DEFAULT_AGGREGATE);
    expect(resolved.thresholds).toStrictEqual(DEFAULT_THRESHOLDS);
    expect(resolved.cooldown).toStrictEqual(DEFAULT_COOLDOWN);
    expect(resolved.root).toBe(root);
    expect(resolved.outDir).toBe(join(root, DEFAULT_OUT_DIR));
    expect(resolved.bundler).toBe(DEFAULT_BUNDLER);
  });

  it.each(['docusaurus', 'react-router'] as const)(
    'preserves an explicit %s bundler setting',
    (bundler) => {
      expect(resolveConfig({ ...minimalConfig, bundler }).bundler).toBe(bundler);
    }
  );

  it('passes scenarios through untouched', () => {
    expect(resolveConfig(minimalConfig).scenarios).toBe(minimalConfig.scenarios);
  });
});

describe('resolveConfig — precedence', () => {
  it('prefers config values over defaults', () => {
    const resolved = resolveConfig({ ...minimalConfig, runs: 9, aggregate: 'mean' });

    expect(resolved.runs).toBe(9);
    expect(resolved.aggregate).toBe('mean');
  });

  it('prefers CLI options over config values', () => {
    const resolved = resolveConfig(
      { ...minimalConfig, runs: 9, aggregate: 'mean', outDir: 'from-config', root },
      { runs: 2, aggregate: 'trimmed', out: 'from-cli' }
    );

    expect(resolved.runs).toBe(2);
    expect(resolved.aggregate).toBe('trimmed');
    expect(resolved.outDir).toBe(join(root, 'from-cli'));
  });

  it('ignores the presentation-only json option', () => {
    const withJson = resolveConfig(minimalConfig, { json: true });

    expect(withJson).toStrictEqual(resolveConfig(minimalConfig));
  });

  it('falls back to config values when the CLI passes none', () => {
    const resolved = resolveConfig({ ...minimalConfig, runs: 9, outDir: 'reports', root }, {});

    expect(resolved.runs).toBe(9);
    expect(resolved.outDir).toBe(join(root, 'reports'));
  });
});

describe('resolveConfig — merging and paths', () => {
  it('merges a partial thresholds object field by field', () => {
    const resolved = resolveConfig({ ...minimalConfig, thresholds: { paintTimeDeltaMs: 200 } });

    expect(resolved.thresholds).toStrictEqual({
      renderCountDeltaPct: DEFAULT_THRESHOLDS.renderCountDeltaPct,
      paintTimeDeltaMs: 200,
    });
  });

  it('merges a partial cooldown object field by field', () => {
    const resolved = resolveConfig({ ...minimalConfig, cooldown: { betweenScenariosMs: 10 } });

    expect(resolved.cooldown).toStrictEqual({
      betweenScenariosMs: 10,
      betweenComparisonRunsMs: DEFAULT_COOLDOWN.betweenComparisonRunsMs,
    });
  });

  it('does not mutate the shared default objects', () => {
    resolveConfig({ ...minimalConfig, thresholds: { paintTimeDeltaMs: 999 } });

    expect(DEFAULT_THRESHOLDS.paintTimeDeltaMs).toBe(50);
  });

  it('resolves a relative root against the cwd', () => {
    process.chdir(root);

    expect(resolveConfig({ ...minimalConfig, root: './app' }).root).toBe(join(root, 'app'));
  });

  it('leaves an absolute root as-is', () => {
    expect(resolveConfig({ ...minimalConfig, root }).root).toBe(root);
  });

  it('resolves a relative outDir against root, not the cwd', () => {
    const resolved = resolveConfig({ ...minimalConfig, root, outDir: 'reports' });

    expect(resolved.outDir).toBe(join(root, 'reports'));
    expect(resolved.outDir).not.toBe(resolve(process.cwd(), 'reports'));
  });

  it('leaves an absolute outDir as-is', () => {
    const absoluteOut = join(root, 'elsewhere');

    expect(resolveConfig({ ...minimalConfig, root }, { out: absoluteOut }).outDir).toBe(
      absoluteOut
    );
  });
});
