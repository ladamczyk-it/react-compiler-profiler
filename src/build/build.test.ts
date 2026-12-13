import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_ROOT } from '../test-support/fixture.ts';
import { COMPILER_ENV_VAR } from '../vite.ts';

import { buildBoth, BUILD_DIR_NAMES, buildVariant } from './build.ts';
import { serve } from './serve.ts';

import type { IBuildOutputs, IResolvedConfig } from '../types.ts';

/** Vite builds are slow enough that the default 5s timeout is not survivable. */
const BUILD_TIMEOUT_MS = 180_000;

/** Builds a resolved config pointing at the fixture app, writing into `outDir`. */
const configFor = (
  outDir: string,
  root = FIXTURE_ROOT,
  bundler: IResolvedConfig['bundler'] = 'vite'
): IResolvedConfig => ({
  scenarios: [],
  thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },
  runs: 1,
  aggregate: 'median',
  outDir,
  root,
  bundler,
});

/** Concatenates every emitted JS chunk of a built directory. */
const readBundle = (buildDir: string): string => {
  const assets = join(buildDir, 'assets');

  return readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(assets, name), 'utf8'))
    .join('\n');
};

let outDir: string;
let outputs: IBuildOutputs;

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'profiler-build-'));
  outputs = await buildBoth(configFor(outDir));
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe('BUILD_DIR_NAMES', () => {
  it('maps each variant to its own directory name', () => {
    expect(BUILD_DIR_NAMES).toStrictEqual({
      compilerOff: 'compiler-off',
      compilerOn: 'compiler-on',
    });
  });
});

describe('buildBoth', () => {
  it('reports the directory each variant was built into', () => {
    expect(outputs.compilerOff).toStrictEqual({
      variant: 'compilerOff',
      outDir: join(outDir, 'builds', 'compiler-off'),
    });
    expect(outputs.compilerOn).toStrictEqual({
      variant: 'compilerOn',
      outDir: join(outDir, 'builds', 'compiler-on'),
    });
  });

  it('emits a real app into both directories', () => {
    expect(existsSync(join(outputs.compilerOff.outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(outputs.compilerOn.outDir, 'index.html'))).toBe(true);
  });

  it('keeps the two builds under the profiler outDir, not the app dist', () => {
    expect(existsSync(join(FIXTURE_ROOT, 'dist'))).toBe(false);
  });

  it('compiles only the compiler-on build', () => {
    expect(readBundle(outputs.compilerOn.outDir)).toContain('compiler-runtime');
    expect(readBundle(outputs.compilerOff.outDir)).not.toContain('compiler-runtime');
  });

  it('produces observably different output for the two passes', () => {
    expect(readBundle(outputs.compilerOn.outDir)).not.toBe(readBundle(outputs.compilerOff.outDir));
  });
});

describe('buildVariant — environment handling', () => {
  it(
    'restores a previously set toggle value',
    async () => {
      process.env[COMPILER_ENV_VAR] = 'sentinel';

      await buildVariant(configFor(outDir), 'compilerOn');

      expect(process.env[COMPILER_ENV_VAR]).toBe('sentinel');

      delete process.env[COMPILER_ENV_VAR];
    },
    BUILD_TIMEOUT_MS
  );

  it(
    'leaves the toggle unset when it was not set to begin with',
    async () => {
      delete process.env[COMPILER_ENV_VAR];

      await buildVariant(configFor(outDir), 'compilerOff');

      expect(process.env[COMPILER_ENV_VAR]).toBeUndefined();
    },
    BUILD_TIMEOUT_MS
  );
});

describe('buildVariant — failures', () => {
  it(
    'names the pass that failed',
    async () => {
      const brokenRoot = mkdtempSync(join(tmpdir(), 'profiler-broken-'));

      writeFileSync(join(brokenRoot, 'vite.config.js'), `throw new Error('config exploded');`);

      await expect(buildVariant(configFor(outDir, brokenRoot), 'compilerOn')).rejects.toThrow(
        /^compiler-on build failed:/
      );

      rmSync(brokenRoot, { recursive: true, force: true });
    },
    BUILD_TIMEOUT_MS
  );

  it(
    'preserves the original failure as the cause',
    async () => {
      const brokenRoot = mkdtempSync(join(tmpdir(), 'profiler-broken-'));

      writeFileSync(join(brokenRoot, 'vite.config.js'), `throw new Error('config exploded');`);

      const error = await buildVariant(configFor(outDir, brokenRoot), 'compilerOff').catch(
        (cause: unknown) => cause
      );

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).cause).toBeDefined();

      rmSync(brokenRoot, { recursive: true, force: true });
    },
    BUILD_TIMEOUT_MS
  );
});

describe('buildBoth — docusaurus', () => {
  it('spawns @docusaurus/core CLI with REACT_COMPILER_ENABLED and --out-dir per variant', async () => {
    const siteRoot = mkdtempSync(join(tmpdir(), 'profiler-docusaurus-build-'));
    const binDir = join(siteRoot, 'node_modules', '@docusaurus', 'core', 'bin');

    mkdirSync(binDir, { recursive: true });
    writeFileSync(
      join(siteRoot, 'node_modules', '@docusaurus', 'core', 'package.json'),
      JSON.stringify({ name: '@docusaurus/core', version: '3.10.2' })
    );
    // Stub CLI that records argv + env and writes an index.html into --out-dir.
    writeFileSync(
      join(binDir, 'docusaurus.mjs'),
      [
        `import { mkdirSync, writeFileSync } from 'node:fs';`,
        `import { join } from 'node:path';`,
        `const outIdx = process.argv.indexOf('--out-dir');`,
        `const outDir = process.argv[outIdx + 1];`,
        `mkdirSync(outDir, { recursive: true });`,
        `writeFileSync(join(outDir, 'index.html'), JSON.stringify({`,
        `  argv: process.argv.slice(2),`,
        `  enabled: process.env.REACT_COMPILER_ENABLED,`,
        `  noCache: process.env.DOCUSAURUS_NO_PERSISTENT_CACHE,`,
        `}));`,
      ].join('\n')
    );

    const docusaurusOut = mkdtempSync(join(tmpdir(), 'profiler-docusaurus-out-'));

    try {
      const result = await buildBoth(configFor(docusaurusOut, siteRoot, 'docusaurus'));
      const offPayload = JSON.parse(
        readFileSync(join(result.compilerOff.outDir, 'index.html'), 'utf8')
      ) as { argv: string[]; enabled: string; noCache: string };
      const onPayload = JSON.parse(
        readFileSync(join(result.compilerOn.outDir, 'index.html'), 'utf8')
      ) as { argv: string[]; enabled: string; noCache: string };

      expect(offPayload).toStrictEqual({
        argv: ['build', siteRoot, '--out-dir', result.compilerOff.outDir],
        enabled: 'false',
        noCache: 'true',
      });
      expect(onPayload).toStrictEqual({
        argv: ['build', siteRoot, '--out-dir', result.compilerOn.outDir],
        enabled: 'true',
        noCache: 'true',
      });
    } finally {
      rmSync(siteRoot, { recursive: true, force: true });
      rmSync(docusaurusOut, { recursive: true, force: true });
    }
  });
});

describe('buildBoth — react-router', () => {
  it('runs createBuilder with client and ssr outDirs redirected under each variant outDir', async () => {
    const appRoot = mkdtempSync(join(tmpdir(), 'profiler-rr-build-'));
    const vitePkgDir = join(appRoot, 'node_modules', 'vite');

    mkdirSync(vitePkgDir, { recursive: true });
    writeFileSync(
      join(vitePkgDir, 'package.json'),
      JSON.stringify({ name: 'vite', type: 'module', main: 'index.js' })
    );
    // Stub Vite module whose createBuilder invokes our configEnvironment plugin hook and writes markers.
    writeFileSync(
      join(vitePkgDir, 'index.js'),
      [
        `import { mkdirSync, writeFileSync } from 'node:fs';`,
        `import { join } from 'node:path';`,
        `export const createBuilder = async (inlineConfig) => {`,
        `  const plugin = inlineConfig.plugins[0];`,
        `  const clientOut = plugin.configEnvironment('client').build.outDir;`,
        `  const serverOut = plugin.configEnvironment('ssr').build.outDir;`,
        `  let closed = false;`,
        `  return {`,
        `    config: { __reactRouterBuildContext: { close: async () => { closed = true; } } },`,
        `    async buildApp() {`,
        `      mkdirSync(clientOut, { recursive: true });`,
        `      mkdirSync(serverOut, { recursive: true });`,
        `      writeFileSync(join(clientOut, 'marker.json'), JSON.stringify({ enabled: process.env.REACT_COMPILER_ENABLED, emptyRoot: inlineConfig.build.emptyOutDir }));`,
        `      writeFileSync(join(serverOut, 'index.js'), 'export default {};');`,
        `    },`,
        `    get closed() { return closed; },`,
        `  };`,
        `};`,
      ].join('\n')
    );

    const rrOut = mkdtempSync(join(tmpdir(), 'profiler-rr-out-'));

    try {
      const result = await buildBoth(configFor(rrOut, appRoot, 'react-router'));
      const offMarker = JSON.parse(
        readFileSync(join(result.compilerOff.outDir, 'client', 'marker.json'), 'utf8')
      ) as { enabled: string; emptyRoot: boolean };
      const onMarker = JSON.parse(
        readFileSync(join(result.compilerOn.outDir, 'client', 'marker.json'), 'utf8')
      ) as { enabled: string; emptyRoot: boolean };

      expect(offMarker).toStrictEqual({ enabled: 'false', emptyRoot: false });
      expect(onMarker).toStrictEqual({ enabled: 'true', emptyRoot: false });
      expect(existsSync(join(result.compilerOff.outDir, 'server', 'index.js'))).toBe(true);
      expect(existsSync(join(result.compilerOn.outDir, 'server', 'index.js'))).toBe(true);
    } finally {
      rmSync(appRoot, { recursive: true, force: true });
      rmSync(rrOut, { recursive: true, force: true });
    }
  });
});

describe('a built directory served end to end', () => {
  it('answers with the built index.html', async () => {
    const server = await serve(outputs.compilerOn.outDir);

    try {
      const response = await fetch(server.baseUrl);
      const html = await response.text();

      expect(response.status).toBe(200);
      expect(html).toContain('<div id="root">');
      expect(html).toContain('<script type="module"');
    } finally {
      await server.close();
    }
  });

  it('serves the hashed entry bundle the HTML points at', async () => {
    const server = await serve(outputs.compilerOn.outDir);

    try {
      const html = await (await fetch(server.baseUrl)).text();
      const src = /src="([^"]+\.js)"/.exec(html)?.[1];

      expect(src).toBeDefined();

      const asset = await fetch(`${server.baseUrl}${src ?? ''}`);

      expect(asset.status).toBe(200);
      expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    } finally {
      await server.close();
    }
  });
});
